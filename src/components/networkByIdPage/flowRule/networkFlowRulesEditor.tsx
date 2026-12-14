import { useEffect, useMemo, useState } from "react";
import CodeMirror from "@uiw/react-codemirror";
import { okaidia } from "@uiw/codemirror-theme-okaidia";
import { classname } from "@uiw/codemirror-extensions-classname";
import { python } from "@codemirror/lang-python";
import { EditorView } from "@codemirror/view";
import { useTranslations } from "next-intl";
import { useRouter } from "next/router";
import { toast } from "react-hot-toast";
import { api } from "~/utils/api";
import RuleCompiler from "~/utils/rule-compiler";
import {
	emptyGraphicalModel,
	generateFlowRules,
	parseFailureReason,
	parseFlowRules,
	type GraphicalRulesModel,
} from "~/utils/flowRules";
import type { CustomBackendError } from "~/types/errorHandling";
import {
	NetworkConfigFieldset,
	useCanChangeNetworkConfig,
} from "../networkConfigFieldset";
import { AccessRulesTab } from "./accessRulesTab";
import { GroupsTab } from "./groupsTab";
import {
	MemberAssignmentTab,
	buildDraftFromMember,
	memberDraftEqualsSaved,
	type MemberAssignmentDraft,
	type MemberRow,
} from "./memberAssignmentTab";

type Mode = "graphical" | "text";
type Tab = "access" | "groups" | "members";

const initialErrorState = { error: null as string | null, line: null as number | null };

type Props = {
	organizationId?: string;
};

const tryCompile = (source: string) => {
	const rules: unknown[] = [];
	const caps: Record<string, unknown> = {};
	const tags: Record<string, unknown> = {};
	const err = RuleCompiler(source, rules, caps, tags) as null | [number, number, string];
	return { err, rules, caps, tags };
};

export const NetworkFlowRulesEditor = ({ organizationId }: Props) => {
	const t = useTranslations("networkById.flowRules");
	const b = useTranslations("commonButtons");
	const { query } = useRouter();
	const nwid = query.id as string;
	const utils = api.useUtils();
	const canChangeNetworkConfig = useCanChangeNetworkConfig();

	const { data: defaultFlowRoute, mutate: fetchFlowRoute } =
		api.network.getFlowRule.useMutation();

	const { data: membersData } = api.network.getNetworkMembers.useQuery(
		{ nwid, page: 0, pageSize: 100000, sortBy: "name", sortDir: "asc" },
		{ enabled: !!nwid },
	);

	const members = (membersData?.members ?? []) as MemberRow[];

	const [flowRoute, setFlowRoute] = useState<string>("");
	const [mode, setMode] = useState<Mode>("graphical");
	const [tab, setTab] = useState<Tab>("access");
	const [model, setModel] = useState<GraphicalRulesModel>(emptyGraphicalModel());
	const [graphicalAvailable, setGraphicalAvailable] = useState(true);
	const [parseReason, setParseReason] = useState<string | null>(null);
	const [ruleError, setRuleError] = useState(initialErrorState);
	const [memberDrafts, setMemberDrafts] = useState<Record<string, MemberAssignmentDraft>>(
		{},
	);
	const [savingMembers, setSavingMembers] = useState(false);
	const [previewOpen, setPreviewOpen] = useState(true);

	useEffect(() => {
		if (defaultFlowRoute == null) return;
		setFlowRoute(defaultFlowRoute);
		const parsed = parseFlowRules(defaultFlowRoute);
		if (parsed.ok) {
			setModel(parsed.model);
			setGraphicalAvailable(true);
			setParseReason(null);
			setMode("graphical");
		} else {
			setGraphicalAvailable(false);
			setParseReason(parseFailureReason(parsed));
			setMode("text");
		}
	}, [defaultFlowRoute]);

	useEffect(() => {
		if (!nwid) return;
		fetchFlowRoute({ nwid, reset: false });
	}, [nwid, fetchFlowRoute]);

	const { mutate: updateFlowRoute, isPending: savingRules } =
		api.network.setFlowRule.useMutation({
			onSuccess: async () => {
				fetchFlowRoute({ nwid, reset: false });
				await utils.network.getNetworkById.invalidate({ nwid, central: false });
				toast.success(t("toast.saved"));
				setRuleError(initialErrorState);
			},
			onError: ({ message }) => {
				try {
					const err = JSON.parse(message) as CustomBackendError;
					setRuleError({ error: err.error, line: err.line });
					toast.error(err.error);
					setMode("text");
				} catch {
					toast.error(message);
				}
			},
		});

	const { mutateAsync: updateMemberTags } = api.networkMember.Tags.useMutation();
	const { mutateAsync: updateMember } = api.networkMember.Update.useMutation();

	const generatedSource = useMemo(() => generateFlowRules(model), [model]);

	const activeSource = mode === "graphical" ? generatedSource : flowRoute;

	const compileStatus = useMemo(() => tryCompile(activeSource), [activeSource]);

	const switchToGraphical = () => {
		const source = mode === "text" ? flowRoute : generatedSource;
		const parsed = parseFlowRules(source);
		if (!parsed.ok) {
			toast.error(t("toast.cannotGraphical"));
			setGraphicalAvailable(false);
			setParseReason(parseFailureReason(parsed));
			return;
		}
		setModel(parsed.model);
		setGraphicalAvailable(true);
		setParseReason(null);
		setMode("graphical");
	};

	const switchToText = () => {
		if (mode === "graphical") {
			setFlowRoute(generatedSource);
		}
		setMode("text");
	};

	const handleModelChange = (next: GraphicalRulesModel) => {
		setModel(next);
	};

	const handleSaveRules = () => {
		const source = mode === "graphical" ? generatedSource : flowRoute || "#";
		const { err } = tryCompile(source);
		if (err) {
			toast.error(
				t("toast.compileFailed", {
					line: err[0],
					message: err[2],
				}),
			);
			setRuleError({
				error: err[2],
				line: err[0],
			});
			setMode("text");
			return;
		}
		updateFlowRoute({
			nwid,
			organizationId,
			updateParams: { flowRoute: source },
		});
	};

	const handleReset = () => {
		fetchFlowRoute({ nwid, reset: true });
		setRuleError(initialErrorState);
		setMemberDrafts({});
	};

	const handleSaveMembers = async () => {
		setSavingMembers(true);
		try {
			const dirtyMembers = members.filter((m) => {
				const draft = memberDrafts[m.id];
				if (!draft) return false;
				return !memberDraftEqualsSaved(m, draft, model.groups, model.capabilities);
			});

			for (const member of dirtyMembers) {
				const draft = memberDrafts[member.id];
				if (!draft) continue;

				const tags: [number, number][] = [];
				for (const group of model.groups) {
					const value = draft.tags[group.id];
					if (value != null) tags.push([group.id, value]);
				}
				await updateMemberTags({
					nwid,
					memberId: member.id,
					organizationId,
					updateParams: { tags },
				});

				const capabilities = model.capabilities
					.filter((c) => draft.capabilities[c.id])
					.map((c) => c.id);
				await updateMember({
					nwid,
					memberId: member.id,
					organizationId,
					updateParams: { capabilities },
				});
			}

			setMemberDrafts({});
			await utils.network.getNetworkMembers.invalidate({ nwid });
			toast.success(t("toast.membersSaved"));
		} catch (error) {
			toast.error(error instanceof Error ? error.message : t("toast.membersSaveFailed"));
		} finally {
			setSavingMembers(false);
		}
	};

	const classnameExt = classname({
		add: (lineNumber) => {
			if (lineNumber === ruleError.line) return "first-line";
		},
	});
	const errorColorTheme = EditorView.baseTheme({
		"&dark .first-line": { backgroundColor: "#AB2204" },
		"&light .first-line": { backgroundColor: "#AB2204" },
	});

	return (
		<div className="collapse-arrow collapse w-full border border-base-300 bg-base-200">
			<input type="checkbox" />
			<div className="collapse-title">{t("title")}</div>
			<div className="collapse-content" style={{ width: "100%" }}>
				<NetworkConfigFieldset>
					<div className="mb-4 flex flex-wrap items-end justify-between gap-3">
						<p className="max-w-2xl text-sm text-base-content/70">{t("subtitle")}</p>
						<div className="join">
							<button
								type="button"
								className={`btn btn-sm join-item ${mode === "graphical" ? "btn-active" : ""}`}
								disabled={!graphicalAvailable && mode === "text"}
								onClick={switchToGraphical}
							>
								{t("mode.graphical")}
							</button>
							<button
								type="button"
								className={`btn btn-sm join-item ${mode === "text" ? "btn-active" : ""}`}
								onClick={switchToText}
							>
								{t("mode.text")}
							</button>
						</div>
					</div>

					{!graphicalAvailable && mode === "text" ? (
						<div className="alert alert-warning mb-4 text-sm">
							<span>{t("textOnlyNotice")}</span>
						</div>
					) : null}

					{mode === "graphical" ? (
						<>
							<div role="tablist" className="tabs tabs-bordered mb-4">
								{(
									[
										["access", t("tabs.accessRules")],
										["groups", t("tabs.groups")],
										["members", t("tabs.members")],
									] as const
								).map(([key, label]) => (
									<button
										key={key}
										type="button"
										role="tab"
										className={`tab ${tab === key ? "tab-active" : ""}`}
										onClick={() => setTab(key)}
									>
										{label}
									</button>
								))}
							</div>

							{tab === "access" ? (
								<AccessRulesTab
									model={model}
									members={members.map((m) => ({ id: m.id, name: m.name }))}
									editable={canChangeNetworkConfig}
									onChange={handleModelChange}
								/>
							) : null}
							{tab === "groups" ? (
								<GroupsTab
									model={model}
									members={members}
									editable={canChangeNetworkConfig}
									onChange={handleModelChange}
								/>
							) : null}
							{tab === "members" ? (
								<MemberAssignmentTab
									groups={model.groups}
									capabilities={model.capabilities}
									members={members}
									editable={canChangeNetworkConfig}
									drafts={memberDrafts}
									onDraftChange={(memberId, draft) =>
										setMemberDrafts((prev) => ({ ...prev, [memberId]: draft }))
									}
									onSave={handleSaveMembers}
									onCancel={() => setMemberDrafts({})}
									saving={savingMembers}
								/>
							) : null}

							<div className="mt-4 rounded-lg border border-base-300 bg-base-100 p-4">
								<div className="mb-2 flex flex-wrap items-center justify-between gap-2">
									<button
										type="button"
										className="btn btn-ghost btn-xs"
										onClick={() => setPreviewOpen((v) => !v)}
									>
										{t("preview.title")}
									</button>
									<span
										className={`badge badge-sm ${
											compileStatus.err ? "badge-error" : "badge-success"
										}`}
									>
										{compileStatus.err
											? t("preview.compileFailed")
											: t("preview.compileOk")}
									</span>
								</div>
								<p className="mb-2 text-xs text-base-content/60">
									{t("preview.description")}
								</p>
								{previewOpen ? (
									<pre className="max-h-72 overflow-auto rounded-lg bg-neutral p-3 text-xs text-neutral-content">
										{generatedSource}
									</pre>
								) : null}
							</div>
						</>
					) : (
						<>
							{parseReason ? (
								<p className="mb-2 text-xs text-base-content/60">
									{t("parseReason", { reason: parseReason })}
								</p>
							) : null}
							<CodeMirror
								tabIndex={0}
								value={flowRoute}
								editable={canChangeNetworkConfig}
								onChange={(value) => {
									setFlowRoute(value);
									setRuleError(initialErrorState);
									const parsed = parseFlowRules(value);
									setGraphicalAvailable(parsed.ok);
									setParseReason(parseFailureReason(parsed));
								}}
								maxHeight="1500px"
								width="100%"
								theme={okaidia}
								extensions={[python(), errorColorTheme, classnameExt]}
								basicSetup={{
									lineNumbers: true,
									highlightActiveLineGutter: false,
									highlightActiveLine: false,
								}}
							/>
						</>
					)}

					<div className="mt-3 flex flex-wrap gap-2">
						<button
							type="button"
							className="btn btn-outline btn-sm"
							onClick={handleReset}
							disabled={!canChangeNetworkConfig || savingRules}
						>
							{t("restoreDefault")}
						</button>
						<button
							type="button"
							className="btn btn-primary btn-sm"
							onClick={handleSaveRules}
							disabled={!canChangeNetworkConfig || savingRules}
						>
							{savingRules ? t("saving") : b("save")}
						</button>
					</div>
				</NetworkConfigFieldset>
			</div>
		</div>
	);
};

// Keep the helper export available for tests / reuse
export { buildDraftFromMember };
