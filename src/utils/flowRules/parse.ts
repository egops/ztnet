import { GUI_MARKER } from "./generate";
import { decodeServices } from "./services";
import {
	emptyGraphicalModel,
	type AccessRule,
	type CapabilityDef,
	type Endpoint,
	type GraphicalRulesModel,
	type Group,
	type ParseResult,
} from "./types";

/** Keywords that mean the source cannot be edited graphically */
const UNSUPPORTED_KEYWORDS = [
	"macro",
	"tee",
	"watch",
	"redirect",
	"vlan",
	"vlanpcp",
	"vlandei",
	"random",
	"break",
	"priority",
	"tand",
	"tor",
	"txor",
	"tdiff",
	"flag",
	"include",
	"macsrc",
	"macdest",
	"ipsrc",
	"ipdest",
	"iptos",
	"framesize",
	"chr",
];

const stripCommentsAndBlank = (source: string): string =>
	source
		.split("\n")
		.map((line) => {
			const hash = line.indexOf("#");
			if (hash === -1) return line;
			// Keep our metadata comments for a later pass; strip others for keyword scan
			const trimmed = line.trim();
			if (
				trimmed.startsWith("# ztnet-gui:") ||
				trimmed.startsWith("# @rule") ||
				trimmed.startsWith("# @return") ||
				trimmed.startsWith("# @unmatched")
			) {
				return line;
			}
			return line.slice(0, hash);
		})
		.join("\n");

const normalizeWhitespace = (source: string): string =>
	source
		.split("\n")
		.map((l) => l.trimEnd())
		.join("\n")
		.replace(/\r\n/g, "\n");

/**
 * Detect the stock ZTNET / ZeroTier default template:
 * L2 ethertype drop + optional commented ipauth drop + final accept;
 */
export const isDefaultFlowTemplate = (source: string): boolean => {
	const withoutComments = source
		.split("\n")
		.map((line) => {
			const hash = line.indexOf("#");
			return hash === -1 ? line : line.slice(0, hash);
		})
		.join("\n")
		.replace(/\s+/g, " ")
		.trim()
		.toLowerCase();

	const defaultPattern =
		/^drop\s+not ethertype ipv4\s+and not ethertype arp\s+and not ethertype ipv6\s*;\s*accept\s*;$/;
	return defaultPattern.test(withoutComments);
};

const hasUnsupportedConstructs = (source: string): string | null => {
	// Scan code lines only (not our metadata comments)
	const code = source
		.split("\n")
		.filter((line) => {
			const t = line.trim();
			return (
				t.length > 0 &&
				!t.startsWith("# ztnet-gui:") &&
				!t.startsWith("# @rule") &&
				!t.startsWith("# @return") &&
				!t.startsWith("# @unmatched") &&
				!t.startsWith("#")
			);
		})
		.join("\n")
		.toLowerCase();

	for (const keyword of UNSUPPORTED_KEYWORDS) {
		const re = new RegExp(`(?:^|\\s)${keyword}(?:\\s|;|$)`, "m");
		if (re.test(code)) {
			return keyword;
		}
	}

	// Tag flags are unsupported in the GUI (bitwise). "flag " inside tag blocks.
	if (/\bflag\s+\d+/.test(code)) {
		return "flag";
	}

	return null;
};

const parseEndpoint = (raw: string): Endpoint | null => {
	if (raw === "all") return { type: "all" };
	if (raw.startsWith("tag:")) {
		const parts = raw.split(":");
		if (parts.length < 3) return null;
		const tagName = parts[1];
		const valueName = parts.slice(2).join(":");
		if (!tagName || !valueName) return null;
		return { type: "tag", tagName, valueName };
	}
	if (raw.startsWith("device:")) {
		const address = raw.slice("device:".length).toLowerCase();
		if (!/^[0-9a-f]{10}$/.test(address)) return null;
		return { type: "device", address };
	}
	return null;
};

type RuleMeta = {
	id: string;
	action: "accept" | "drop";
	source: Endpoint;
	target: Endpoint;
	services: AccessRule["services"];
	label?: string;
};

const parseRuleMeta = (line: string): RuleMeta | null => {
	const body = line.replace(/^#\s*@rule\s+/, "").trim();
	const fields: Record<string, string> = {};
	for (const part of body.split(/\s+/)) {
		const eq = part.indexOf("=");
		if (eq === -1) continue;
		fields[part.slice(0, eq)] = part.slice(eq + 1);
	}
	if (!fields.id || !fields.action || !fields.source || !fields.target) {
		return null;
	}
	if (fields.action !== "accept" && fields.action !== "drop") return null;
	const source = parseEndpoint(fields.source);
	const target = parseEndpoint(fields.target);
	if (!source || !target) return null;
	return {
		id: fields.id,
		action: fields.action,
		source,
		target,
		services: decodeServices(fields.services || "all"),
		label: fields.label ? decodeURIComponent(fields.label) : undefined,
	};
};

const extractBlocks = (
	source: string,
): { kind: string; name?: string; body: string; raw: string }[] => {
	const lines = source.split("\n");
	const blocks: { kind: string; name?: string; body: string; raw: string }[] = [];
	let i = 0;
	while (i < lines.length) {
		const trimmed = lines[i]?.trim() ?? "";
		if (!trimmed || trimmed.startsWith("#")) {
			i++;
			continue;
		}
		const openMatch = trimmed.match(
			/^(tag|cap|drop|accept|tee|watch|redirect|break|priority|macro)\b(.*)$/i,
		);
		if (!openMatch) {
			i++;
			continue;
		}
		const kind = openMatch[1].toLowerCase();
		const rest = openMatch[2].trim();
		// Single-line `accept;` / `drop;`
		if ((kind === "accept" || kind === "drop") && rest.startsWith(";")) {
			blocks.push({ kind, body: "", raw: trimmed });
			i++;
			continue;
		}
		if ((kind === "accept" || kind === "drop") && rest.endsWith(";")) {
			blocks.push({
				kind,
				body: rest.slice(0, -1).trim(),
				raw: trimmed,
			});
			i++;
			continue;
		}

		const name =
			kind === "tag" || kind === "cap" || kind === "macro"
				? rest.split(/\s+/)[0]
				: undefined;

		const collected = [trimmed];
		i++;
		while (i < lines.length) {
			const line = lines[i] ?? "";
			collected.push(line);
			if (line.trim() === ";" || line.trim().endsWith(";")) {
				i++;
				break;
			}
			i++;
		}
		const raw = collected.join("\n");
		const bodyLines = collected.slice(1);
		if (bodyLines[bodyLines.length - 1]?.trim() === ";") {
			bodyLines.pop();
		}
		blocks.push({
			kind,
			name,
			body: bodyLines.join("\n"),
			raw,
		});
	}
	return blocks;
};

const parseTagBlock = (name: string, body: string): Group | null => {
	const group: Group = { name, id: -1, values: [] };
	for (const line of body.split("\n")) {
		const t = line.trim();
		if (!t || t.startsWith("#")) continue;
		const idMatch = t.match(/^id\s+(\d+)$/i);
		if (idMatch) {
			group.id = Number(idMatch[1]);
			continue;
		}
		const enumMatch = t.match(/^enum\s+(\d+)\s+(\S+)$/i);
		if (enumMatch) {
			group.values.push({ value: Number(enumMatch[1]), name: enumMatch[2] });
			continue;
		}
		if (/^default\b/i.test(t)) {
			// default is allowed but ignored in the GUI model
			continue;
		}
		if (/^flag\b/i.test(t)) {
			return null;
		}
		if (/^accept|^drop|^tseq|^treq/i.test(t)) {
			return null;
		}
		// Unknown directive inside tag
		if (t && !t.startsWith(";")) {
			return null;
		}
	}
	if (group.id < 0) return null;
	return group;
};

const parseCapBlock = (name: string, body: string): CapabilityDef | null => {
	let id = -1;
	const meaningful = body
		.split("\n")
		.map((l) => l.trim())
		.filter((l) => l && !l.startsWith("#"));

	for (const t of meaningful) {
		const idMatch = t.match(/^id\s+(\d+)$/i);
		if (idMatch) {
			id = Number(idMatch[1]);
			continue;
		}
		if (/^default$/i.test(t) || /^default\s*;?$/i.test(t)) continue;
		if (/^accept\s*;?$/i.test(t)) continue;
		// Any other rule body → not a simple exception capability
		return null;
	}
	if (id < 0) return null;
	return { name, id };
};

const isStandardL2Drop = (body: string): boolean => {
	const n = body.replace(/\s+/g, " ").trim().toLowerCase();
	return (
		n === "not ethertype ipv4 and not ethertype arp and not ethertype ipv6" ||
		n === "not ethertype ipv4 and not ethertype arp and not ethertype ipv6 ;"
	);
};

/**
 * Parse flow-rules source into a graphical model, or explain why not.
 */
export const parseFlowRules = (source: string): ParseResult => {
	const normalized = normalizeWhitespace(source || "");

	if (!normalized.trim() || isDefaultFlowTemplate(normalized)) {
		return {
			ok: true,
			model: emptyGraphicalModel(),
			fromDefaultTemplate: true,
		};
	}

	const hasMarker = normalized.includes(GUI_MARKER);
	const unsupported = hasUnsupportedConstructs(normalized);
	if (unsupported) {
		return {
			ok: false,
			reason: `unsupported:${unsupported}`,
		};
	}

	// Without our marker, only the default template is accepted as graphical.
	if (!hasMarker) {
		return {
			ok: false,
			reason: "not-graphical",
		};
	}

	const model: GraphicalRulesModel = emptyGraphicalModel();
	model.unmatchedAction = "drop";

	const metaLines = normalized
		.split("\n")
		.map((l) => l.trim())
		.filter(
			(l) =>
				l.startsWith("# @rule") ||
				l.startsWith("# @unmatched") ||
				l.startsWith("# @return"),
		);

	const rules: AccessRule[] = [];
	for (const line of metaLines) {
		if (line.startsWith("# @unmatched")) {
			const action = line.replace(/^#\s*@unmatched\s+/, "").trim();
			if (action === "accept" || action === "drop") {
				model.unmatchedAction = action;
			}
			continue;
		}
		if (line.startsWith("# @rule")) {
			const meta = parseRuleMeta(line);
			if (!meta) {
				return { ok: false, reason: "invalid-rule-meta" };
			}
			rules.push({
				id: meta.id,
				action: meta.action,
				source: meta.source,
				target: meta.target,
				services: meta.services,
				label: meta.label,
			});
		}
	}
	model.rules = rules;

	const forBlocks = stripCommentsAndBlank(normalized);
	const blocks = extractBlocks(forBlocks);

	let sawL2 = false;
	let unmatchedFromBlock: "accept" | "drop" | null = null;

	for (const block of blocks) {
		if (block.kind === "tag") {
			if (!block.name) return { ok: false, reason: "tag-missing-name" };
			const group = parseTagBlock(block.name, block.body);
			if (!group) return { ok: false, reason: "unsupported-tag" };
			model.groups.push(group);
			continue;
		}
		if (block.kind === "cap") {
			if (!block.name) return { ok: false, reason: "cap-missing-name" };
			const cap = parseCapBlock(block.name, block.body);
			if (!cap) return { ok: false, reason: "unsupported-cap" };
			model.capabilities.push(cap);
			continue;
		}
		if (block.kind === "drop" || block.kind === "accept") {
			const body = block.body.trim();
			if (!body) {
				// Bare accept; / drop; → unmatched default (last one wins conceptually)
				unmatchedFromBlock = block.kind;
				continue;
			}
			if (block.kind === "drop" && isStandardL2Drop(body)) {
				sawL2 = true;
				continue;
			}
			// Other accept/drop bodies are the generated access / return rules.
			// Metadata already captured the access rules; ignore bodies.
			continue;
		}
		return { ok: false, reason: `unsupported-block:${block.kind}` };
	}

	model.layer2Filter = sawL2;
	if (unmatchedFromBlock) {
		model.unmatchedAction = unmatchedFromBlock;
	}

	return { ok: true, model };
};

/** Whether the current source can be shown in the graphical editor */
export const canUseGraphicalMode = (source: string): boolean => parseFlowRules(source).ok;

export const parseFailureReason = (result: ParseResult): string | null => {
	if ("reason" in result) return result.reason;
	return null;
};
