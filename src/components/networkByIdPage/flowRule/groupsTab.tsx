import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import {
	rulesUsingGroup,
	rulesUsingGroupValue,
	type CapabilityDef,
	type GraphicalRulesModel,
	type Group,
	type GroupValue,
} from "~/utils/flowRules";

type MemberOption = {
	id: string;
	tags?: [number, number][] | number[][];
	capabilities?: number[];
};

type Props = {
	model: GraphicalRulesModel;
	members: MemberOption[];
	editable: boolean;
	onChange: (model: GraphicalRulesModel) => void;
};

type Selection =
	| { kind: "group"; name: string }
	| { kind: "capability"; name: string }
	| null;

const nextGroupId = (groups: Group[]) => {
	const used = new Set(groups.map((g) => g.id));
	let id = 1;
	while (used.has(id)) id++;
	return id;
};

const nextCapId = (caps: CapabilityDef[]) => {
	const used = new Set(caps.map((c) => c.id));
	let id = 1;
	while (used.has(id)) id++;
	return id;
};

const nextEnumValue = (values: GroupValue[]) => {
	const used = new Set(values.map((v) => v.value));
	let id = 1;
	while (used.has(id)) id++;
	return id;
};

const memberTagValue = (member: MemberOption, tagId: number): number | undefined => {
	const tags = member.tags;
	if (!Array.isArray(tags)) return undefined;
	for (const entry of tags) {
		if (Array.isArray(entry) && entry[0] === tagId) {
			return entry[1] as number;
		}
	}
	return undefined;
};

export const GroupsTab = ({ model, members, editable, onChange }: Props) => {
	const t = useTranslations("networkById.flowRules");
	const b = useTranslations("commonButtons");
	const [selection, setSelection] = useState<Selection>(
		model.groups[0] ? { kind: "group", name: model.groups[0].name } : null,
	);
	const [draftGroup, setDraftGroup] = useState<Group | null>(null);
	const [draftCap, setDraftCap] = useState<CapabilityDef | null>(null);

	const selectedGroup = useMemo(() => {
		if (selection?.kind !== "group") return null;
		return model.groups.find((g) => g.name === selection.name) ?? null;
	}, [model.groups, selection]);

	const selectedCap = useMemo(() => {
		if (selection?.kind !== "capability") return null;
		return model.capabilities.find((c) => c.name === selection.name) ?? null;
	}, [model.capabilities, selection]);

	const beginEditGroup = (group: Group) => {
		setDraftGroup(structuredClone(group));
		setDraftCap(null);
		setSelection({ kind: "group", name: group.name });
	};

	const beginEditCap = (cap: CapabilityDef) => {
		setDraftCap({ ...cap });
		setDraftGroup(null);
		setSelection({ kind: "capability", name: cap.name });
	};

	const saveGroup = () => {
		if (!draftGroup || !draftGroup.name.trim()) return;
		const name = draftGroup.name.trim();
		const originalName = selection?.kind === "group" ? selection.name : draftGroup.name;
		const idx = model.groups.findIndex((g) => g.name === originalName);
		const previous = idx >= 0 ? model.groups[idx] : null;
		const nextGroups = [...model.groups];
		const saved = { ...draftGroup, name };
		if (idx >= 0) nextGroups[idx] = saved;
		else nextGroups.push(saved);

		// Map old enum names → new names by numeric value, then rewrite rule endpoints.
		const valueRenames = new Map<string, string>();
		if (previous) {
			for (const oldValue of previous.values) {
				const nextValue = saved.values.find((v) => v.value === oldValue.value);
				if (nextValue && nextValue.name !== oldValue.name) {
					valueRenames.set(oldValue.name, nextValue.name);
				}
			}
		}

		const nextRules = model.rules.map((rule) => {
			const fix = (endpoint: typeof rule.source) => {
				if (endpoint.type !== "tag") return endpoint;
				if (endpoint.tagName !== originalName && endpoint.tagName !== name) {
					return endpoint;
				}
				const valueName = valueRenames.get(endpoint.valueName) ?? endpoint.valueName;
				return { ...endpoint, tagName: name, valueName };
			};
			return {
				...rule,
				source: fix(rule.source),
				target: fix(rule.target),
			};
		});

		onChange({ ...model, groups: nextGroups, rules: nextRules });
		setSelection({ kind: "group", name });
		setDraftGroup(null);
	};

	const saveCap = () => {
		if (!draftCap || !draftCap.name.trim()) return;
		const name = draftCap.name.trim();
		const originalName =
			selection?.kind === "capability" ? selection.name : draftCap.name;
		const idx = model.capabilities.findIndex((c) => c.name === originalName);
		const next = [...model.capabilities];
		const saved = { ...draftCap, name };
		if (idx >= 0) next[idx] = saved;
		else next.push(saved);
		onChange({ ...model, capabilities: next });
		setSelection({ kind: "capability", name });
		setDraftCap(null);
	};

	const deleteGroup = (name: string) => {
		const used = rulesUsingGroup(model, name);
		if (used.length) return;
		onChange({
			...model,
			groups: model.groups.filter((g) => g.name !== name),
		});
		setSelection(null);
		setDraftGroup(null);
	};

	const deleteCap = (name: string) => {
		onChange({
			...model,
			capabilities: model.capabilities.filter((c) => c.name !== name),
		});
		setSelection(null);
		setDraftCap(null);
	};

	const editingGroup = draftGroup ?? selectedGroup;
	const editingCap = draftCap ?? selectedCap;

	return (
		<div className="grid gap-4 lg:grid-cols-[260px_1fr]">
			<aside className="rounded-lg border border-base-300 bg-base-100 p-3">
				<div className="mb-2 flex items-center justify-between">
					<h3 className="font-semibold">{t("groups.title")}</h3>
					{editable ? (
						<button
							type="button"
							className="btn btn-ghost btn-xs text-primary"
							onClick={() => {
								const group: Group = {
									name: t("groups.newGroupName"),
									id: nextGroupId(model.groups),
									values: [{ name: t("groups.newValueName"), value: 1 }],
								};
								onChange({ ...model, groups: [...model.groups, group] });
								beginEditGroup(group);
							}}
						>
							+ {t("groups.new")}
						</button>
					) : null}
				</div>
				<div className="space-y-1">
					{model.groups.map((group) => {
						const used = rulesUsingGroup(model, group.name).length;
						const active = selection?.kind === "group" && selection.name === group.name;
						return (
							<button
								type="button"
								key={group.name}
								className={`w-full rounded-lg px-3 py-2 text-left ${
									active ? "bg-primary/10" : "hover:bg-base-200"
								}`}
								onClick={() => {
									setSelection({ kind: "group", name: group.name });
									setDraftGroup(null);
									setDraftCap(null);
								}}
							>
								<div className="font-medium">{group.name}</div>
								<div className="text-xs text-base-content/60">
									{t("groups.sidebarMeta", {
										values: group.values.length,
										rules: used,
									})}
								</div>
							</button>
						);
					})}
				</div>

				<div className="mb-2 mt-4 flex items-center justify-between">
					<h3 className="font-semibold">{t("capabilities.title")}</h3>
					{editable ? (
						<button
							type="button"
							className="btn btn-ghost btn-xs text-primary"
							onClick={() => {
								const cap: CapabilityDef = {
									name: t("capabilities.newName"),
									id: nextCapId(model.capabilities),
								};
								onChange({
									...model,
									capabilities: [...model.capabilities, cap],
								});
								beginEditCap(cap);
							}}
						>
							+ {t("groups.new")}
						</button>
					) : null}
				</div>
				<div className="space-y-1">
					{model.capabilities.map((cap) => {
						const granted = members.filter((m) =>
							Array.isArray(m.capabilities) ? m.capabilities.includes(cap.id) : false,
						).length;
						const active =
							selection?.kind === "capability" && selection.name === cap.name;
						return (
							<button
								type="button"
								key={cap.name}
								className={`w-full rounded-lg px-3 py-2 text-left ${
									active ? "bg-primary/10" : "hover:bg-base-200"
								}`}
								onClick={() => {
									setSelection({ kind: "capability", name: cap.name });
									setDraftGroup(null);
									setDraftCap(null);
								}}
							>
								<div className="font-medium">{cap.name}</div>
								<div className="text-xs text-base-content/60">
									{t("capabilities.grantedCount", { count: granted })}
								</div>
							</button>
						);
					})}
				</div>
			</aside>

			<section className="rounded-lg border border-base-300 bg-base-100 p-4">
				{editingGroup ? (
					<>
						<div className="mb-4 flex items-center justify-between">
							<h3 className="font-semibold">
								{t("groups.editTitle", { name: editingGroup.name })}
							</h3>
							{editable ? (
								<button
									type="button"
									className="btn btn-ghost btn-xs text-error"
									disabled={rulesUsingGroup(model, editingGroup.name).length > 0}
									onClick={() => deleteGroup(editingGroup.name)}
								>
									{b("delete")}
								</button>
							) : null}
						</div>
						<div className="mb-4 grid gap-3 md:grid-cols-2">
							<label className="form-control">
								<span className="label-text">{t("groups.name")}</span>
								<input
									className="input input-bordered input-sm"
									disabled={!editable}
									value={(draftGroup ?? editingGroup).name}
									onChange={(e) =>
										setDraftGroup({
											...(draftGroup ?? editingGroup),
											name: e.target.value,
										})
									}
									onFocus={() => {
										if (!draftGroup) setDraftGroup({ ...editingGroup });
									}}
								/>
							</label>
							<label className="form-control">
								<span className="label-text">{t("groups.id")}</span>
								<input
									type="number"
									className="input input-bordered input-sm"
									disabled={!editable}
									value={(draftGroup ?? editingGroup).id}
									onChange={(e) =>
										setDraftGroup({
											...(draftGroup ?? editingGroup),
											id: Number(e.target.value) || 0,
										})
									}
									onFocus={() => {
										if (!draftGroup) setDraftGroup({ ...editingGroup });
									}}
								/>
							</label>
						</div>

						<div className="mb-2 flex items-center justify-between">
							<h4 className="font-medium">{t("groups.values")}</h4>
							{editable ? (
								<button
									type="button"
									className="btn btn-ghost btn-xs text-primary"
									onClick={() => {
										const base = draftGroup ?? editingGroup;
										const next: Group = {
											...base,
											values: [
												...base.values,
												{
													name: t("groups.newValueName"),
													value: nextEnumValue(base.values),
												},
											],
										};
										setDraftGroup(next);
									}}
								>
									+ {t("groups.addValue")}
								</button>
							) : null}
						</div>

						<div className="overflow-x-auto">
							<table className="table table-sm">
								<thead>
									<tr>
										<th>{t("groups.displayName")}</th>
										<th>{t("groups.numericValue")}</th>
										<th>{t("groups.memberCount")}</th>
										<th>{t("groups.usedByRules")}</th>
										<th />
									</tr>
								</thead>
								<tbody>
									{(draftGroup ?? editingGroup).values.map((value, index) => {
										const used = rulesUsingGroupValue(
											model,
											editingGroup.name,
											value.name,
										);
										const count = members.filter(
											(m) => memberTagValue(m, editingGroup.id) === value.value,
										).length;
										return (
											<tr key={`${value.value}-${index}`}>
												<td>
													<input
														className="input input-bordered input-xs"
														disabled={!editable}
														value={value.name}
														onChange={(e) => {
															const base = draftGroup ?? editingGroup;
															const values = base.values.map((v, i) =>
																i === index ? { ...v, name: e.target.value } : v,
															);
															setDraftGroup({ ...base, values });
														}}
														onFocus={() => {
															if (!draftGroup) setDraftGroup({ ...editingGroup });
														}}
													/>
												</td>
												<td>
													<input
														type="number"
														className="input input-bordered input-xs w-20"
														disabled={!editable}
														value={value.value}
														onChange={(e) => {
															const base = draftGroup ?? editingGroup;
															const values = base.values.map((v, i) =>
																i === index
																	? {
																			...v,
																			value: Number(e.target.value) || 0,
																		}
																	: v,
															);
															setDraftGroup({ ...base, values });
														}}
														onFocus={() => {
															if (!draftGroup) setDraftGroup({ ...editingGroup });
														}}
													/>
												</td>
												<td>{count}</td>
												<td>
													{used.length === 0 ? (
														<span className="text-base-content/50">
															{t("policy.none")}
														</span>
													) : (
														<div className="flex flex-wrap gap-1">
															{used.map((r) => (
																<span key={r.id} className="badge badge-ghost badge-sm">
																	{r.label || r.id}
																</span>
															))}
														</div>
													)}
												</td>
												<td>
													{editable ? (
														<button
															type="button"
															className="btn btn-ghost btn-xs text-error"
															disabled={used.length > 0}
															title={
																used.length > 0
																	? t("groups.cannotDeleteValue")
																	: undefined
															}
															onClick={() => {
																const base = draftGroup ?? editingGroup;
																setDraftGroup({
																	...base,
																	values: base.values.filter((_, i) => i !== index),
																});
															}}
														>
															{b("delete")}
														</button>
													) : null}
												</td>
											</tr>
										);
									})}
								</tbody>
							</table>
						</div>

						<p className="mt-3 text-xs text-base-content/60">
							{t("groups.cannotDeleteValue")}
						</p>

						{editable && draftGroup ? (
							<div className="mt-4 flex justify-end gap-2">
								<button
									type="button"
									className="btn btn-sm btn-ghost"
									onClick={() => setDraftGroup(null)}
								>
									{b("cancel")}
								</button>
								<button
									type="button"
									className="btn btn-sm btn-primary"
									onClick={saveGroup}
								>
									{t("groups.saveGroup")}
								</button>
							</div>
						) : null}
					</>
				) : null}

				{editingCap && !editingGroup ? (
					<>
						<div className="mb-4 flex items-center justify-between">
							<h3 className="font-semibold">
								{t("capabilities.editTitle", { name: editingCap.name })}
							</h3>
							{editable ? (
								<button
									type="button"
									className="btn btn-ghost btn-xs text-error"
									onClick={() => deleteCap(editingCap.name)}
								>
									{b("delete")}
								</button>
							) : null}
						</div>
						<p className="mb-4 text-sm text-base-content/70">
							{t("capabilities.description")}
						</p>
						<div className="grid gap-3 md:grid-cols-2">
							<label className="form-control">
								<span className="label-text">{t("groups.name")}</span>
								<input
									className="input input-bordered input-sm"
									disabled={!editable}
									value={(draftCap ?? editingCap).name}
									onChange={(e) =>
										setDraftCap({
											...(draftCap ?? editingCap),
											name: e.target.value,
										})
									}
									onFocus={() => {
										if (!draftCap) setDraftCap({ ...editingCap });
									}}
								/>
							</label>
							<label className="form-control">
								<span className="label-text">{t("groups.id")}</span>
								<input
									type="number"
									className="input input-bordered input-sm"
									disabled={!editable}
									value={(draftCap ?? editingCap).id}
									onChange={(e) =>
										setDraftCap({
											...(draftCap ?? editingCap),
											id: Number(e.target.value) || 0,
										})
									}
									onFocus={() => {
										if (!draftCap) setDraftCap({ ...editingCap });
									}}
								/>
							</label>
						</div>
						{editable && draftCap ? (
							<div className="mt-4 flex justify-end gap-2">
								<button
									type="button"
									className="btn btn-sm btn-ghost"
									onClick={() => setDraftCap(null)}
								>
									{b("cancel")}
								</button>
								<button
									type="button"
									className="btn btn-sm btn-primary"
									onClick={saveCap}
								>
									{b("save")}
								</button>
							</div>
						) : null}
					</>
				) : null}

				{!editingGroup && !editingCap ? (
					<p className="text-sm text-base-content/60">{t("groups.emptyHint")}</p>
				) : null}
			</section>
		</div>
	);
};
