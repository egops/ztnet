import { useTranslations } from "next-intl";
import type { Endpoint } from "~/utils/flowRules";

export const EndpointLabel = ({ endpoint }: { endpoint: Endpoint }) => {
	const t = useTranslations("networkById.flowRules");

	if (endpoint.type === "all") {
		return <span className="badge badge-ghost badge-sm">{t("endpoint.all")}</span>;
	}
	if (endpoint.type === "tag") {
		return (
			<span className="badge badge-ghost badge-sm">
				{endpoint.tagName} = {endpoint.valueName}
			</span>
		);
	}
	return <span className="badge badge-ghost badge-sm font-mono">{endpoint.address}</span>;
};
