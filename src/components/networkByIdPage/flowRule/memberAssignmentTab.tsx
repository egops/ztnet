import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import type { CapabilityDef, Group } from "~/utils/flowRules";

export type MemberRow = {
	id: string;
	name: string | null;
	tags?: [number, number][] | number[][];
	capabilities?: number[];
};

export type MemberAssignmentDraft = {
	tags: Record<number, number | null>;
	capabilities: Record<number, boolean>;
};

type Props = {
	groups: Group[];
	capabilities: CapabilityDef[];
	members: MemberRow[];
	editable: boolean;
	drafts: Record<string, MemberAssignmentDraft>;
	onDraftChange: (memberId: string, draft: MemberAssignmentDraft) => void;
	onSave: () => void;
	onCancel: () => void;
	saving?: boolean;
};

type Filter = "all" | "ungrouped" | "exceptions";

const readTagValue = (member: MemberRow, tagId: number): number | null => {
	const tags = member.tags;
	if (!Array.isArray(tags)) return null;
	for (const entry of tags) {
		if (Array.isArray(entry) && entry[0] === tagId) {
			return typeof entry[1] === "number" ? entry[1] : null;
		}
	}
	return null;
};

const hasCapability = (member: MemberRow, capId: number): boolean =>
	Array.isArray(member.capabilities) && member.capabilities.includes(capId);

const buildDraftFromMember = (
	member: MemberRow,
	groups: Group[],
	capabilities: CapabilityDef[],
): MemberAssignmentDraft => {
	const tags: Record<number, number | null> = {};
	for (const group of groups) {
		tags[group.id] = readTagValue(member, group.id);
	}
	const caps: Record<number, boolean> = {};
	for (const cap of capabilities) {
		caps[cap.id] = hasCapability(member, cap.id);
	}
	return { tags, capabilities: caps };
};

export const memberDraftEqualsSaved = (
	member: MemberRow,
	draft: MemberAssignmentDraft,
	groups: Group[],
	capabilities: CapabilityDef[],
): boolean => {
	const saved = buildDraftFromMember(member, groups, capabilities);
	for (const group of groups) {
		if ((draft.tags[group.id] ?? null) !== (saved.tags[group.id] ?? null)) {
			return false;
		}
	}
	for (const cap of capabilities) {
		if (!!draft.capabilities[cap.id] !== !!saved.capabilities[cap.id]) {
			return false;
		}
	}
	return true;
};

export const MemberAssignmentTab = ({
	groups,
	capabilities,
	members,
	editable,
	drafts,
	onDraftChange,
	onSave,
	onCancel,
	saving,
}: Props) => {
	const t = useTranslations("networkById.flowRules");
	const b = useTranslations("commonButtons");
	const [search, setSearch] = useState("");
	const [filter, setFilter] = useState<Filter>("all");
	const [selected, setSelected] = useState<Set<string>>(new Set());

	const rows = useMemo(() => {
		const q = search.trim().toLowerCase();
		return members.filter((m) => {
			if (q) {
				const name = (m.name || "").toLowerCase();
				if (!name.includes(q) && !m.id.toLowerCase().includes(q)) {
					return false;
				}
			}
			const draft = drafts[m.id] ?? buildDraftFromMember(m, groups, capabilities);
			if (filter === "ungrouped") {
				return groups.every((g) => draft.tags[g.id] == null);
			}
			if (filter === "exceptions") {
				return capabilities.some((c) => draft.capabilities[c.id]);
			}
			return true;
		});
	}, [members, search, filter, drafts, groups, capabilities]);

	const dirtyCount = members.filter((m) => {
		const draft = drafts[m.id];
		if (!draft) return false;
		return !memberDraftEqualsSaved(m, draft, groups, capabilities);
	}).length;

	const ensureDraft = (member: MemberRow): MemberAssignmentDraft =>
		drafts[member.id] ?? buildDraftFromMember(member, groups, capabilities);

	const toggleSelected = (id: string) => {
		setSelected((prev) => {
			const next = new Set(prev);
			if (next.has(id)) next.delete(id);
			else next.add(id);
			return next;
		});
	};

	const bulkSetTag = (groupId: number, value: number | null) => {
		for (const id of selected) {
			const member = members.find((m) => m.id === id);
			if (!member) continue;
			const draft = ensureDraft(member);
			onDraftChange(id, {
				...draft,
				tags: { ...draft.tags, [groupId]: value },
			});
		}
	};

	return (
		<div className="rounded-lg border border-base-300 bg-base-100 p-4">
			<p className="mb-3 text-sm text-base-content/70">{t("members.description")}</p>

			<div className="mb-3 flex flex-wrap items-center gap-2">
				<input
					className="input input-bordered input-sm min-w-[220px] flex-1"
					placeholder={t("members.search")}
					value={search}
					onChange={(e) => setSearch(e.target.value)}
				/>
				<div className="join">
					{(
						[
							["all", t("members.filterAll")],
							["ungrouped", t("members.filterUngrouped")],
							["exceptions", t("members.filterExceptions")],
						] as const
					).map(([key, label]) => (
						<button
							key={key}
							type="button"
							className={`btn btn-sm join-item ${filter === key ? "btn-active" : ""}`}
							onClick={() => setFilter(key)}
						>
							{label}
						</button>
					))}
				</div>
			</div>

			{selected.size > 0 && groups.length > 0 && editable ? (
				<div className="mb-3 flex flex-wrap items-center gap-2 rounded-lg bg-base-200 p-2 text-sm">
					<span>{t("members.bulkSelected", { count: selected.size })}</span>
					{groups.map((group) => (
						<select
							key={group.id}
							className="select select-bordered select-xs"
							defaultValue=""
							onChange={(e) => {
								const raw = e.target.value;
								bulkSetTag(group.id, raw === "" ? null : Number(raw));
								e.target.value = "";
							}}
						>
							<option value="" disabled>
								{group.name}
							</option>
							<option value="">{t("members.unset")}</option>
							{group.values.map((v) => (
								<option key={v.value} value={v.value}>
									{v.name}
								</option>
							))}
						</select>
					))}
				</div>
			) : null}

			<div className="overflow-x-auto">
				<table className="table table-sm">
					<thead>
						<tr>
							<th>
								<input
									type="checkbox"
									className="checkbox checkbox-xs"
									checked={rows.length > 0 && rows.every((r) => selected.has(r.id))}
									onChange={(e) => {
										if (e.target.checked) {
											setSelected(new Set(rows.map((r) => r.id)));
										} else {
											setSelected(new Set());
										}
									}}
								/>
							</th>
							<th>{t("members.member")}</th>
							<th>{t("members.address")}</th>
							{groups.map((g) => (
								<th key={g.id}>{g.name}</th>
							))}
							{capabilities.map((c) => (
								<th key={c.id}>{c.name}</th>
							))}
						</tr>
					</thead>
					<tbody>
						{rows.map((member) => {
							const draft = ensureDraft(member);
							const dirty =
								!!drafts[member.id] &&
								!memberDraftEqualsSaved(member, drafts[member.id], groups, capabilities);
							return (
								<tr key={member.id} className={dirty ? "bg-warning/10" : undefined}>
									<td>
										<input
											type="checkbox"
											className="checkbox checkbox-xs"
											checked={selected.has(member.id)}
											onChange={() => toggleSelected(member.id)}
										/>
									</td>
									<td>{member.name || member.id}</td>
									<td className="font-mono text-xs">{member.id}</td>
									{groups.map((group) => (
										<td key={group.id}>
											<select
												className="select select-bordered select-xs"
												disabled={!editable}
												value={draft.tags[group.id] ?? ""}
												onChange={(e) => {
													const raw = e.target.value;
													onDraftChange(member.id, {
														...draft,
														tags: {
															...draft.tags,
															[group.id]: raw === "" ? null : Number(raw),
														},
													});
												}}
											>
												<option value="">{t("members.unset")}</option>
												{group.values.map((v) => (
													<option key={v.value} value={v.value}>
														{v.name}
													</option>
												))}
											</select>
										</td>
									))}
									{capabilities.map((cap) => (
										<td key={cap.id}>
											<input
												type="checkbox"
												className="toggle toggle-sm toggle-primary"
												disabled={!editable}
												checked={!!draft.capabilities[cap.id]}
												onChange={(e) =>
													onDraftChange(member.id, {
														...draft,
														capabilities: {
															...draft.capabilities,
															[cap.id]: e.target.checked,
														},
													})
												}
											/>
										</td>
									))}
								</tr>
							);
						})}
						{rows.length === 0 ? (
							<tr>
								<td
									colSpan={3 + groups.length + capabilities.length}
									className="text-center text-base-content/60"
								>
									{t("members.empty")}
								</td>
							</tr>
						) : null}
					</tbody>
				</table>
			</div>

			<div className="mt-4 flex flex-wrap items-center justify-between gap-2">
				<p className="text-xs text-base-content/60">
					{t("members.footerNote")}
					{dirtyCount > 0 ? ` ${t("members.unsaved", { count: dirtyCount })}` : ""}
				</p>
				{editable ? (
					<div className="flex gap-2">
						<button
							type="button"
							className="btn btn-sm btn-ghost"
							onClick={onCancel}
							disabled={saving || dirtyCount === 0}
						>
							{b("cancel")}
						</button>
						<button
							type="button"
							className="btn btn-sm btn-primary"
							onClick={onSave}
							disabled={saving || dirtyCount === 0}
						>
							{saving ? t("saving") : t("members.saveAssignment")}
						</button>
					</div>
				) : null}
			</div>
		</div>
	);
};

export { buildDraftFromMember };
