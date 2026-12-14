import { encodeServices } from "./services";
import type {
	AccessRule,
	CapabilityDef,
	Endpoint,
	GraphicalRulesModel,
	Group,
	Service,
} from "./types";

export const GUI_MARKER = "# ztnet-gui:v1";

const indent = (lines: string[]) => lines.map((l) => (l ? `  ${l}` : l));

const encodeEndpoint = (endpoint: Endpoint): string => {
	if (endpoint.type === "all") return "all";
	if (endpoint.type === "tag") {
		return `tag:${endpoint.tagName}:${endpoint.valueName}`;
	}
	return `device:${endpoint.address.toLowerCase()}`;
};

const matchLinesForEndpoint = (
	endpoint: Endpoint,
	side: "source" | "target",
): string[] => {
	if (endpoint.type === "all") return [];
	if (endpoint.type === "tag") {
		const keyword = side === "source" ? "tseq" : "treq";
		return [`${keyword} ${endpoint.tagName} ${endpoint.valueName}`];
	}
	const keyword = side === "source" ? "ztsrc" : "ztdest";
	return [`${keyword} ${endpoint.address.toLowerCase()}`];
};

const swapEndpointSides = (
	source: Endpoint,
	target: Endpoint,
): { source: Endpoint; target: Endpoint } => ({
	source: target,
	target: source,
});

/** Match clauses for one direction of a service */
const serviceMatchLines = (
	service: Service,
	direction: "forward" | "return",
): string[] => {
	if (service.kind === "all") return [];

	if (service.kind === "ping") {
		// `icmp` is a reserved word in the rule language; use icmp4.
		return ["ethertype ipv4", "and ipprotocol icmp4"];
	}

	const protocol =
		service.kind === "custom"
			? (service.protocol ?? "tcp")
			: service.kind === "dns"
				? "udp"
				: "tcp";

	const port =
		service.port ??
		({
			https: 443,
			http: 80,
			ssh: 22,
			dns: 53,
		}[service.kind as string] as number | undefined);

	const lines = ["ethertype ipv4", `and ipprotocol ${protocol}`];
	if (port != null && port > 0) {
		const portKey = direction === "forward" ? "dport" : "sport";
		lines.push(`and ${portKey} ${port}`);
	}
	return lines;
};

const joinAnd = (parts: string[]): string[] => {
	const out: string[] = [];
	for (let i = 0; i < parts.length; i++) {
		const part = parts[i];
		if (!part) continue;
		if (out.length === 0) {
			out.push(part);
		} else if (part.startsWith("and ")) {
			out.push(part);
		} else {
			out.push(`and ${part}`);
		}
	}
	return out;
};

const renderActionBlock = (action: "accept" | "drop", matches: string[]): string => {
	if (matches.length === 0) {
		return `${action};`;
	}
	return [`${action}`, ...indent(matches), ";"].join("\n");
};

const renderGroup = (group: Group): string => {
	const lines = [`tag ${group.name}`, `  id ${group.id}`];
	for (const value of group.values) {
		lines.push(`  enum ${value.value} ${value.name}`);
	}
	lines.push(";");
	return lines.join("\n");
};

const renderCapability = (cap: CapabilityDef): string =>
	[`cap ${cap.name}`, `  id ${cap.id}`, "  accept;", ";"].join("\n");

const renderRuleBlocks = (rule: AccessRule): string[] => {
	const meta = [
		`# @rule id=${rule.id}`,
		`action=${rule.action}`,
		`source=${encodeEndpoint(rule.source)}`,
		`target=${encodeEndpoint(rule.target)}`,
		`services=${encodeServices(rule.services)}`,
	];
	if (rule.label) {
		meta.push(`label=${encodeURIComponent(rule.label)}`);
	}

	const blocks: string[] = [meta.join(" ")];

	for (const service of rule.services) {
		const forwardMatches = joinAnd([
			...matchLinesForEndpoint(rule.source, "source"),
			...matchLinesForEndpoint(rule.target, "target"),
			...serviceMatchLines(service, "forward"),
		]);
		blocks.push(renderActionBlock(rule.action, forwardMatches));

		// Stateless engine: emit explicit return-path rules for allows with direction.
		const needsReturn =
			rule.action === "accept" &&
			!(rule.source.type === "all" && rule.target.type === "all") &&
			service.kind !== "all";

		const needsPortReturn =
			rule.action === "accept" &&
			service.kind !== "all" &&
			service.kind !== "ping" &&
			rule.source.type === "all" &&
			rule.target.type === "all";

		if (needsReturn || needsPortReturn) {
			const swapped = swapEndpointSides(rule.source, rule.target);
			const returnMatches = joinAnd([
				...matchLinesForEndpoint(swapped.source, "source"),
				...matchLinesForEndpoint(swapped.target, "target"),
				...serviceMatchLines(service, "return"),
			]);
			blocks.push(`# @return ${rule.id}`);
			blocks.push(renderActionBlock("accept", returnMatches));
		} else if (
			rule.action === "accept" &&
			service.kind === "ping" &&
			rule.source.type === "all" &&
			rule.target.type === "all"
		) {
			// ICMP all↔all is symmetric; one block is enough.
		} else if (
			rule.action === "accept" &&
			service.kind !== "all" &&
			service.kind !== "ping" &&
			!(rule.source.type === "all" && rule.target.type === "all")
		) {
			// already handled in needsReturn
		}
	}

	return blocks;
};

/**
 * Generate ZeroTier flow-rules source from the graphical model.
 * The existing RuleCompiler must accept the result.
 */
export const generateFlowRules = (model: GraphicalRulesModel): string => {
	const sections: string[] = [
		GUI_MARKER,
		"#",
		"# Generated by ZTNET graphical Flow Rules editor.",
		"# Edit in graphical mode, or switch to text for advanced constructs.",
		"#",
	];

	if (model.layer2Filter) {
		sections.push(
			"#",
			"# Allow only IPv4, IPv4 ARP, and IPv6 Ethernet frames.",
			"#",
			[
				"drop",
				"  not ethertype ipv4",
				"  and not ethertype arp",
				"  and not ethertype ipv6",
				";",
			].join("\n"),
		);
	}

	if (model.groups.length > 0) {
		sections.push("#", "# Groups (tags)", "#");
		for (const group of model.groups) {
			sections.push(renderGroup(group));
		}
	}

	if (model.capabilities.length > 0) {
		sections.push("#", "# Exception permissions (capabilities)", "#");
		for (const cap of model.capabilities) {
			sections.push(renderCapability(cap));
		}
	}

	if (model.rules.length > 0) {
		sections.push("#", "# Access rules (return-path rules are auto-generated)", "#");
		for (const rule of model.rules) {
			sections.push(...renderRuleBlocks(rule));
		}
	}

	sections.push(
		"#",
		`# @unmatched ${model.unmatchedAction}`,
		"#",
		`${model.unmatchedAction};`,
	);

	return `${sections.join("\n")}\n`;
};
