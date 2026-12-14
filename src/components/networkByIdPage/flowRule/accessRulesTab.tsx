import { useState } from "react";
import { useTranslations } from "next-intl";
import {
	SERVICE_PRESETS,
	describeService,
	type AccessRule,
	type Endpoint,
	type GraphicalRulesModel,
	type Service,
	type ServiceKind,
} from "~/utils/flowRules";
import { EndpointLabel } from "./endpointLabel";

type MemberOption = { id: string; name: string | null };

type Props = {
	model: GraphicalRulesModel;
	members: MemberOption[];
	editable: boolean;
	onChange: (model: GraphicalRulesModel) => void;
};

const newRuleId = () =>
	`r${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

const defaultEndpoint = (): Endpoint => ({ type: "all" });

const emptyRule = (): AccessRule => ({
	id: newRuleId(),
	action: "accept",
	source: defaultEndpoint(),
	target: defaultEndpoint(),
	services: [{ kind: "https", protocol: "tcp", port: 443 }],
});

const EndpointEditor = ({
	value,
	onChange,
	groups,
	members,
}: {
	value: Endpoint;
	onChange: (endpoint: Endpoint) => void;
	groups: GraphicalRulesModel["groups"];
	members: MemberOption[];
}) => {
	const t = useTranslations("networkById.flowRules");
	const type = value.type;
	const tagOptions = groups.flatMap((g) =>
		g.values.map((v) => ({
			key: `${g.name}:${v.name}`,
			tagName: g.name,
			valueName: v.name,
			label: `${g.name} = ${v.name}`,
		})),
	);

	return (
		<div className="flex flex-col gap-2">
			<select
				className="select select-bordered select-sm"
				value={type}
				onChange={(e) => {
					const next = e.target.value as Endpoint["type"];
					if (next === "all") onChange({ type: "all" });
					else if (next === "tag") {
						const first = tagOptions[0];
						onChange(
							first
								? { type: "tag", tagName: first.tagName, valueName: first.valueName }
								: { type: "all" },
						);
					} else {
						onChange({
							type: "device",
							address: members[0]?.id ?? "0000000000",
						});
					}
				}}
			>
				<option value="all">{t("endpoint.all")}</option>
				<option value="tag" disabled={tagOptions.length === 0}>
					{t("endpoint.groupValue")}
				</option>
				<option value="device">{t("endpoint.device")}</option>
			</select>
			{type === "tag" ? (
				<select
					className="select select-bordered select-sm"
					value={value.type === "tag" ? `${value.tagName}:${value.valueName}` : ""}
					onChange={(e) => {
						const opt = tagOptions.find((o) => o.key === e.target.value);
						if (opt) {
							onChange({
								type: "tag",
								tagName: opt.tagName,
								valueName: opt.valueName,
							});
						}
					}}
				>
					{tagOptions.map((o) => (
						<option key={o.key} value={o.key}>
							{o.label}
						</option>
					))}
				</select>
			) : null}
			{type === "device" ? (
				<select
					className="select select-bordered select-sm font-mono"
					value={value.type === "device" ? value.address : ""}
					onChange={(e) => onChange({ type: "device", address: e.target.value })}
				>
					{members.map((m) => (
						<option key={m.id} value={m.id}>
							{m.name || m.id} ({m.id})
						</option>
					))}
				</select>
			) : null}
		</div>
	);
};

const ServiceEditor = ({
	services,
	onChange,
}: {
	services: Service[];
	onChange: (services: Service[]) => void;
}) => {
	const t = useTranslations("networkById.flowRules");
	const togglePreset = (kind: ServiceKind) => {
		if (kind === "all") {
			onChange([{ kind: "all" }]);
			return;
		}
		const withoutAll = services.filter((s) => s.kind !== "all");
		const exists = withoutAll.some((s) => s.kind === kind);
		if (exists) {
			const next = withoutAll.filter((s) => s.kind !== kind);
			onChange(next.length ? next : [{ kind: "all" }]);
			return;
		}
		const preset = SERVICE_PRESETS.find((p) => p.kind === kind);
		onChange([
			...withoutAll,
			{
				kind,
				protocol: preset?.protocol === "icmp" ? undefined : preset?.protocol,
				port: preset?.port,
			},
		]);
	};

	const hasAll = services.some((s) => s.kind === "all");

	return (
		<div className="flex flex-wrap gap-2">
			<label className="label cursor-pointer gap-2 py-0">
				<input
					type="checkbox"
					className="checkbox checkbox-sm"
					checked={hasAll}
					onChange={() => togglePreset("all")}
				/>
				<span className="label-text text-sm">{t("services.all")}</span>
			</label>
			{SERVICE_PRESETS.map((preset) => (
				<label key={preset.kind} className="label cursor-pointer gap-2 py-0">
					<input
						type="checkbox"
						className="checkbox checkbox-sm"
						checked={!hasAll && services.some((s) => s.kind === preset.kind)}
						disabled={hasAll}
						onChange={() => togglePreset(preset.kind)}
					/>
					<span className="label-text text-sm">{t(`services.${preset.labelKey}`)}</span>
				</label>
			))}
		</div>
	);
};

const RuleForm = ({
	rule,
	groups,
	members,
	onSave,
	onCancel,
}: {
	rule: AccessRule;
	groups: GraphicalRulesModel["groups"];
	members: MemberOption[];
	onSave: (rule: AccessRule) => void;
	onCancel: () => void;
}) => {
	const t = useTranslations("networkById.flowRules");
	const b = useTranslations("commonButtons");
	const [draft, setDraft] = useState(rule);

	return (
		<div className="rounded-lg border border-base-300 bg-base-100 p-4 space-y-3">
			<div className="grid gap-3 md:grid-cols-2">
				<label className="form-control">
					<span className="label-text">{t("columns.source")}</span>
					<EndpointEditor
						value={draft.source}
						groups={groups}
						members={members}
						onChange={(source) => setDraft({ ...draft, source })}
					/>
				</label>
				<label className="form-control">
					<span className="label-text">{t("columns.target")}</span>
					<EndpointEditor
						value={draft.target}
						groups={groups}
						members={members}
						onChange={(target) => setDraft({ ...draft, target })}
					/>
				</label>
			</div>
			<label className="form-control max-w-xs">
				<span className="label-text">{t("columns.action")}</span>
				<select
					className="select select-bordered select-sm"
					value={draft.action}
					onChange={(e) =>
						setDraft({
							...draft,
							action: e.target.value as AccessRule["action"],
						})
					}
				>
					<option value="accept">{t("action.allow")}</option>
					<option value="drop">{t("action.deny")}</option>
				</select>
			</label>
			<div>
				<span className="label-text mb-2 block">{t("columns.service")}</span>
				<ServiceEditor
					services={draft.services}
					onChange={(services) => setDraft({ ...draft, services })}
				/>
			</div>
			<label className="form-control">
				<span className="label-text">{t("ruleLabel")}</span>
				<input
					className="input input-bordered input-sm"
					value={draft.label ?? ""}
					onChange={(e) => setDraft({ ...draft, label: e.target.value || undefined })}
					placeholder={t("ruleLabelPlaceholder")}
				/>
			</label>
			<div className="flex justify-end gap-2">
				<button type="button" className="btn btn-sm btn-ghost" onClick={onCancel}>
					{b("cancel")}
				</button>
				<button
					type="button"
					className="btn btn-sm btn-primary"
					onClick={() => onSave(draft)}
				>
					{b("save")}
				</button>
			</div>
		</div>
	);
};

export const AccessRulesTab = ({ model, members, editable, onChange }: Props) => {
	const t = useTranslations("networkById.flowRules");
	const [editingId, setEditingId] = useState<string | null>(null);
	const [adding, setAdding] = useState(false);

	const updateRule = (rule: AccessRule) => {
		onChange({
			...model,
			rules: model.rules.map((r) => (r.id === rule.id ? rule : r)),
		});
		setEditingId(null);
	};

	const addRule = (rule: AccessRule) => {
		onChange({ ...model, rules: [...model.rules, rule] });
		setAdding(false);
	};

	const removeRule = (id: string) => {
		onChange({ ...model, rules: model.rules.filter((r) => r.id !== id) });
	};

	const summaryParts = model.rules.map((rule) => {
		const action = rule.action === "accept" ? t("action.allow") : t("action.deny");
		const services = rule.services.map(describeService).join(", ");
		return `${action}: ${services}`;
	});

	return (
		<div className="grid gap-4 lg:grid-cols-[280px_1fr]">
			<aside className="rounded-lg border border-base-300 bg-base-100 p-4">
				<h3 className="mb-3 font-semibold">{t("policy.title")}</h3>
				<div className="space-y-2 text-sm">
					<div className="flex justify-between gap-2 border-b border-base-300 py-2">
						<span className="text-base-content/60">{t("policy.layer2")}</span>
						<span
							className={`badge badge-sm ${model.layer2Filter ? "badge-success" : "badge-ghost"}`}
						>
							{model.layer2Filter ? t("policy.layer2On") : t("policy.layer2Off")}
						</span>
					</div>
					<div className="flex justify-between gap-2 border-b border-base-300 py-2">
						<span className="text-base-content/60">{t("policy.unmatched")}</span>
						<span
							className={`badge badge-sm ${
								model.unmatchedAction === "drop" ? "badge-error" : "badge-success"
							}`}
						>
							{model.unmatchedAction === "drop" ? t("action.deny") : t("action.allow")}
						</span>
					</div>
					<div className="flex justify-between gap-2 border-b border-base-300 py-2">
						<span className="text-base-content/60">{t("policy.rules")}</span>
						<span>{t("policy.countRules", { count: model.rules.length })}</span>
					</div>
					<div className="flex justify-between gap-2 border-b border-base-300 py-2">
						<span className="text-base-content/60">{t("policy.groups")}</span>
						<span>{t("policy.countGroups", { count: model.groups.length })}</span>
					</div>
					<div className="flex justify-between gap-2 py-2">
						<span className="text-base-content/60">{t("policy.capabilities")}</span>
						<span>
							{model.capabilities.length
								? model.capabilities.map((c) => c.name).join(", ")
								: t("policy.none")}
						</span>
					</div>
				</div>
				<p className="mt-3 text-xs text-base-content/60">{t("policy.statelessNote")}</p>
				{editable ? (
					<label className="form-control mt-4">
						<span className="label-text text-xs">{t("policy.unmatched")}</span>
						<select
							className="select select-bordered select-sm"
							value={model.unmatchedAction}
							onChange={(e) =>
								onChange({
									...model,
									unmatchedAction: e.target.value as "accept" | "drop",
								})
							}
						>
							<option value="drop">{t("action.deny")}</option>
							<option value="accept">{t("action.allow")}</option>
						</select>
					</label>
				) : null}
			</aside>

			<section className="rounded-lg border border-base-300 bg-base-100 p-4">
				<div className="mb-3 flex items-center justify-between">
					<h3 className="font-semibold">{t("tabs.accessRules")}</h3>
					{editable ? (
						<button
							type="button"
							className="btn btn-ghost btn-sm text-primary"
							onClick={() => {
								setAdding(true);
								setEditingId(null);
							}}
						>
							+ {t("addRule")}
						</button>
					) : null}
				</div>

				<div className="overflow-x-auto">
					<table className="table table-sm">
						<thead>
							<tr>
								<th>{t("columns.source")}</th>
								<th>{t("columns.action")}</th>
								<th>{t("columns.target")}</th>
								<th>{t("columns.service")}</th>
								<th />
							</tr>
						</thead>
						<tbody>
							{model.rules.map((rule) => (
								<tr key={rule.id}>
									<td>
										<EndpointLabel endpoint={rule.source} />
									</td>
									<td>
										<span
											className={`badge badge-sm ${
												rule.action === "accept" ? "badge-success" : "badge-error"
											}`}
										>
											{rule.action === "accept" ? t("action.allow") : t("action.deny")}
										</span>
									</td>
									<td>
										<EndpointLabel endpoint={rule.target} />
									</td>
									<td>
										<div className="flex flex-wrap gap-1">
											{rule.services.map((s) => (
												<span
													key={`${rule.id}-${describeService(s)}`}
													className="badge badge-ghost badge-sm"
												>
													{describeService(s)}
												</span>
											))}
										</div>
									</td>
									<td className="text-right">
										{editable ? (
											<>
												<button
													type="button"
													className="btn btn-ghost btn-xs"
													onClick={() => {
														setEditingId(rule.id);
														setAdding(false);
													}}
												>
													{t("edit")}
												</button>
												<button
													type="button"
													className="btn btn-ghost btn-xs text-error"
													onClick={() => removeRule(rule.id)}
												>
													{t("remove")}
												</button>
											</>
										) : null}
									</td>
								</tr>
							))}
							{model.rules.length === 0 ? (
								<tr>
									<td colSpan={5} className="text-center text-base-content/60">
										{t("noRules")}
									</td>
								</tr>
							) : null}
						</tbody>
					</table>
				</div>

				{adding ? (
					<div className="mt-3">
						<RuleForm
							rule={emptyRule()}
							groups={model.groups}
							members={members}
							onSave={addRule}
							onCancel={() => setAdding(false)}
						/>
					</div>
				) : null}

				{editingId
					? (() => {
							const rule = model.rules.find((r) => r.id === editingId);
							if (!rule) return null;
							return (
								<div className="mt-3" key={editingId}>
									<RuleForm
										rule={rule}
										groups={model.groups}
										members={members}
										onSave={updateRule}
										onCancel={() => setEditingId(null)}
									/>
								</div>
							);
						})()
					: null}

				<div className="mt-4 rounded-lg border border-base-300 bg-base-200/50 p-3 text-sm text-base-content/80">
					{summaryParts.length
						? t("summary.withRules", { rules: summaryParts.join("; ") })
						: t("summary.empty")}
				</div>
			</section>
		</div>
	);
};
