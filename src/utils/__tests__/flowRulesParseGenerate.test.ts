import RuleCompiler from "~/utils/rule-compiler";
import {
	emptyGraphicalModel,
	generateFlowRules,
	isDefaultFlowTemplate,
	parseFailureReason,
	parseFlowRules,
	type GraphicalRulesModel,
} from "~/utils/flowRules";

const DEFAULT_TEMPLATE = `#
# This is a default rule set that allows IPv4 and IPv6 traffic but otherwise
# behaves like a standard Ethernet switch.
#
drop
  not ethertype ipv4
  and not ethertype arp
  and not ethertype ipv6
;
accept;`;

const compileOk = (source: string) => {
	const rules: unknown[] = [];
	const caps: Record<string, unknown> = {};
	const tags: Record<string, unknown> = {};
	const err = RuleCompiler(source, rules, caps, tags);
	return { err, rules, caps, tags };
};

describe("flow rules graphical parse/generate", () => {
	it("treats the default template as an empty graphical model", () => {
		expect(isDefaultFlowTemplate(DEFAULT_TEMPLATE)).toBe(true);
		const parsed = parseFlowRules(DEFAULT_TEMPLATE);
		expect(parsed.ok).toBe(true);
		if (!parsed.ok) return;
		expect(parsed.model.rules).toEqual([]);
		expect(parsed.model.groups).toEqual([]);
		expect(parsed.model.unmatchedAction).toBe("accept");
		expect(parsed.fromDefaultTemplate).toBe(true);
	});

	it("round-trips a full graphical policy that the compiler accepts", () => {
		const model: GraphicalRulesModel = {
			version: 1,
			layer2Filter: true,
			unmatchedAction: "drop",
			groups: [
				{
					name: "department",
					id: 1,
					values: [
						{ name: "rd", value: 1 },
						{ name: "ops", value: 2 },
						{ name: "visitor", value: 3 },
					],
				},
				{
					name: "role",
					id: 2,
					values: [
						{ name: "server", value: 1 },
						{ name: "intranet", value: 2 },
						{ name: "client", value: 3 },
					],
				},
			],
			capabilities: [{ name: "administrator", id: 1 }],
			rules: [
				{
					id: "r1",
					action: "accept",
					source: { type: "all" },
					target: { type: "all" },
					services: [{ kind: "ping" }, { kind: "https", protocol: "tcp", port: 443 }],
				},
				{
					id: "r2",
					action: "accept",
					source: { type: "tag", tagName: "department", valueName: "ops" },
					target: { type: "tag", tagName: "role", valueName: "server" },
					services: [{ kind: "ssh", protocol: "tcp", port: 22 }],
					label: "ops-ssh",
				},
				{
					id: "r3",
					action: "drop",
					source: { type: "tag", tagName: "department", valueName: "visitor" },
					target: { type: "tag", tagName: "role", valueName: "intranet" },
					services: [{ kind: "all" }],
				},
			],
		};

		const source = generateFlowRules(model);
		const { err, caps, tags } = compileOk(source);
		expect(err).toBeNull();
		expect(Object.keys(tags)).toEqual(["department", "role"]);
		expect(Object.keys(caps)).toEqual(["administrator"]);

		const parsed = parseFlowRules(source);
		expect(parsed.ok).toBe(true);
		if (!parsed.ok) return;
		expect(parsed.model.unmatchedAction).toBe("drop");
		expect(parsed.model.groups).toHaveLength(2);
		expect(parsed.model.capabilities).toEqual([{ name: "administrator", id: 1 }]);
		expect(parsed.model.rules).toHaveLength(3);
		expect(parsed.model.rules[1]?.source).toEqual({
			type: "tag",
			tagName: "department",
			valueName: "ops",
		});
		expect(parsed.model.rules[1]?.services[0]?.kind).toBe("ssh");
	});

	it("stays in text mode for macros and other advanced constructs", () => {
		const source = `
macro allowhttps
  accept
    ipprotocol tcp
    and dport 443
  ;
;
include allowhttps
accept;
`;
		const parsed = parseFlowRules(source);
		expect(parsed.ok).toBe(false);
		expect(parseFailureReason(parsed)).toMatch(/unsupported|not-graphical|macro/);
	});

	it("stays in text mode for hand-written rules without the gui marker", () => {
		const source = `
drop
  not ethertype ipv4
  and not ethertype arp
  and not ethertype ipv6
;
accept
  ipprotocol tcp
  and dport 443
;
drop;
`;
		const parsed = parseFlowRules(source);
		expect(parsed.ok).toBe(false);
		expect(parseFailureReason(parsed)).toBe("not-graphical");
	});

	it("rejects capabilities that are not a simple accept override", () => {
		const source = `# ztnet-gui:v1
cap admin
  id 1
  accept
    dport 22
  ;
;
drop;
`;
		const parsed = parseFlowRules(source);
		expect(parsed.ok).toBe(false);
	});

	it("generates return-path rules for directional allows", () => {
		const model = emptyGraphicalModel();
		model.unmatchedAction = "drop";
		model.groups = [
			{
				name: "role",
				id: 1,
				values: [
					{ name: "client", value: 1 },
					{ name: "server", value: 2 },
				],
			},
		];
		model.rules = [
			{
				id: "ssh1",
				action: "accept",
				source: { type: "tag", tagName: "role", valueName: "client" },
				target: { type: "tag", tagName: "role", valueName: "server" },
				services: [{ kind: "ssh", protocol: "tcp", port: 22 }],
			},
		];
		const source = generateFlowRules(model);
		expect(source).toContain("# @return ssh1");
		expect(source).toContain("tseq role client");
		expect(source).toContain("treq role server");
		expect(source).toContain("dport 22");
		expect(source).toContain("sport 22");
		expect(compileOk(source).err).toBeNull();
	});

	it("supports device endpoints", () => {
		const model = emptyGraphicalModel();
		model.unmatchedAction = "drop";
		model.rules = [
			{
				id: "dev1",
				action: "accept",
				source: { type: "device", address: "aabbccddee" },
				target: { type: "device", address: "1122334455" },
				services: [{ kind: "https", protocol: "tcp", port: 443 }],
			},
		];
		const source = generateFlowRules(model);
		expect(source).toContain("ztsrc aabbccddee");
		expect(source).toContain("ztdest 1122334455");
		expect(compileOk(source).err).toBeNull();
		const parsed = parseFlowRules(source);
		expect(parsed.ok).toBe(true);
		if (!parsed.ok) return;
		expect(parsed.model.rules[0]?.source).toEqual({
			type: "device",
			address: "aabbccddee",
		});
	});
});
