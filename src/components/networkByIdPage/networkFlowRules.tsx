import { NetworkFlowRulesEditor } from "./flowRule/networkFlowRulesEditor";

interface IProps {
	organizationId?: string;
}

/**
 * Flow Rules editor used by both personal and organization network pages.
 * Graphical mode is the default when rules can be represented; otherwise text.
 */
export const NetworkFlowRules = ({ organizationId }: IProps) => (
	<NetworkFlowRulesEditor organizationId={organizationId} />
);
