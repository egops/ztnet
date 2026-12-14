import { describeService } from "./services";
import type { AccessRule, Endpoint, GraphicalRulesModel } from "./types";

const endpointLabel = (endpoint: Endpoint): string => {
	if (endpoint.type === "all") return "all";
	if (endpoint.type === "tag") return `${endpoint.tagName}=${endpoint.valueName}`;
	return endpoint.address;
};

const rulePhrase = (rule: AccessRule): string => {
	const action = rule.action === "accept" ? "allow" : "deny";
	const services = rule.services.map(describeService).join(", ");
	return `${action} ${endpointLabel(rule.source)} → ${endpointLabel(rule.target)} (${services})`;
};

/**
 * Build a short plain-language description of the graphical policy.
 * Callers localize the template around this structured summary.
 */
export const summarizeModel = (
	model: GraphicalRulesModel,
): {
	rulePhrases: string[];
	unmatched: "accept" | "drop";
	layer2Filter: boolean;
	groupCount: number;
	capabilityNames: string[];
} => ({
	rulePhrases: model.rules.map(rulePhrase),
	unmatched: model.unmatchedAction,
	layer2Filter: model.layer2Filter,
	groupCount: model.groups.length,
	capabilityNames: model.capabilities.map((c) => c.name),
});

/** Which access-rule labels reference a given group value */
export const rulesUsingGroupValue = (
	model: GraphicalRulesModel,
	tagName: string,
	valueName: string,
): AccessRule[] =>
	model.rules.filter((rule) => {
		const hit = (endpoint: Endpoint) =>
			endpoint.type === "tag" &&
			endpoint.tagName === tagName &&
			endpoint.valueName === valueName;
		return hit(rule.source) || hit(rule.target);
	});

export const rulesUsingGroup = (
	model: GraphicalRulesModel,
	tagName: string,
): AccessRule[] =>
	model.rules.filter((rule) => {
		const hit = (endpoint: Endpoint) =>
			endpoint.type === "tag" && endpoint.tagName === tagName;
		return hit(rule.source) || hit(rule.target);
	});
