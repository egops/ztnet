/**
 * Structured model for the graphical Flow Rules editor.
 * Source text remains the source of truth; this model is derived and regenerated.
 */

export type Endpoint =
	| { type: "all" }
	| { type: "tag"; tagName: string; valueName: string }
	| { type: "device"; address: string };

export type ServiceKind = "all" | "ping" | "https" | "http" | "ssh" | "dns" | "custom";

export type Service = {
	kind: ServiceKind;
	/** For custom: tcp | udp */
	protocol?: "tcp" | "udp";
	/** For custom or when overriding a preset port */
	port?: number;
	/** Optional display label */
	label?: string;
};

export type AccessRule = {
	id: string;
	action: "accept" | "drop";
	source: Endpoint;
	target: Endpoint;
	services: Service[];
	/** Optional human label shown in the rules table */
	label?: string;
};

export type GroupValue = {
	name: string;
	value: number;
};

export type Group = {
	name: string;
	id: number;
	values: GroupValue[];
};

export type CapabilityDef = {
	name: string;
	id: number;
};

export type GraphicalRulesModel = {
	version: 1;
	/** Drop frames that are not IPv4 / ARP / IPv6 */
	layer2Filter: boolean;
	unmatchedAction: "accept" | "drop";
	groups: Group[];
	capabilities: CapabilityDef[];
	rules: AccessRule[];
};

export type ParseSuccess = {
	ok: true;
	model: GraphicalRulesModel;
	/** true when source was the stock default template (no ztnet-gui marker) */
	fromDefaultTemplate?: boolean;
};

export type ParseFailure = {
	ok: false;
	reason: string;
};

export type ParseResult = ParseSuccess | ParseFailure;

export const emptyGraphicalModel = (): GraphicalRulesModel => ({
	version: 1,
	layer2Filter: true,
	unmatchedAction: "accept",
	groups: [],
	capabilities: [],
	rules: [],
});
