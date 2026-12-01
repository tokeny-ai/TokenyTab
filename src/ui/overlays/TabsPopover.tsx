import { useEffect, useState } from "react";
import { closeTabs, discardIdleTabs, findDuplicateTabs, GROUP_COLORS, groupTabs, listTabs, type TabInfo } from "../../shared/browser";
import { getAll } from "../../shared/db";
import { planTabClusters, saveCurrentWindow, type TabClusterPlan } from "../../shared/features/workspace";
import { Status } from "../cards/CardFrame";
import { useAsyncAction, useBi, useStoreQuery } from "../hooks";
import { useShell } from "../shell/context";
import { Icon } from "../shell/Icon";
import "./panels.css";

/** Background tabs untouched this long are offered for 休眠 (discard). */
const IDLE_MINUTES = 30;

/** Chrome tab-group colours as shown in the tab strip. */
const GROUP_HEX: Record<string, string> = {
	grey: "#5f6368",
	blue: "#1a73e8",
	red: "#d93025",
	yellow: "#f9ab00",
	green: "#188038",
	pink: "#d01884",
	purple: "#a142f4",
	cyan: "#007b83",
	orange: "#fa903e",
};

interface TabStats {
	total: number;
	windows: number;
	web: TabInfo[];
	idle: number;
}

const NO_STATS: TabStats = { total: 0, windows: 0, web: [], idle: 0 };

async function loadStats(): Promise<TabStats> {
	const cutoff = Date.now() - IDLE_MINUTES * 60_000;
	const [all, windows, web, background] = await Promise.all([
		chrome.tabs.query({}),
		chrome.windows.getAll({ windowTypes: ["normal"] }),
		listTabs(),
		chrome.tabs.query({ active: false, discarded: false, audible: false }),
	]);
	// Same filter as discardIdleTabs.
	const idle = background.filter((t) => t.id !== undefined && !t.pinned && (t.lastAccessed ?? Date.now()) <= cutoff).length;
	return { total: all.length, windows: windows.length, web, idle };
}

/** Open tabs and windows, kept current while the popover is open. */
function useTabStats(): [TabStats, () => void] {
	const [stats, setStats] = useState(NO_STATS);
	const refresh = () => void loadStats().then(setStats);
	useEffect(() => {
		const onUpdated = (_id: number, change: chrome.tabs.OnUpdatedInfo) => {
			if (change.url || change.title || change.discarded !== undefined || change.groupId !== undefined) refresh();
		};
		refresh();
		chrome.tabs.onCreated.addListener(refresh);
		chrome.tabs.onRemoved.addListener(refresh);
		chrome.tabs.onUpdated.addListener(onUpdated);
		return () => {
			chrome.tabs.onCreated.removeListener(refresh);
			chrome.tabs.onRemoved.removeListener(refresh);
			chrome.tabs.onUpdated.removeListener(onUpdated);
		};
	}, []);
	return [stats, refresh];
}

/** 整理标签页: AI grouping suggestion plus quick actions on the real open tabs. */
export function TabsPopover() {
	const { go, toast } = useShell();
	const t = useBi();
	const [stats, refresh] = useTabStats();
	const workspaces = useStoreQuery(["workspaces"], async () => (await getAll("workspaces")).length, 0);
	const ai = useAsyncAction();
	const apply = useAsyncAction();
	const [plan, setPlan] = useState<TabClusterPlan>();
	const [preview, setPreview] = useState(false);
	const byId = new Map(stats.web.map((tab) => [tab.id, tab]));
	const duplicates = findDuplicateTabs(stats.web).flatMap((d) => d.extra);

	const analyse = () =>
		ai.run(async (signal) => {
			const result = await planTabClusters(signal);
			if (result.tabs.length === 0) throw new Error(t("没有可整理的网页标签", "No web tabs to organize"));
			setPlan(result.plan);
			setPreview(false);
		});

	const organise = () =>
		apply.run(async () => {
			if (!plan) return;
			const grouped = await groupTabs(plan.groups);
			const closing = plan.close.map((c) => c.tabId).filter((id) => byId.has(id));
			await closeTabs(closing);
			setPlan(undefined);
			refresh();
			toast(t(`已整理 ${grouped} 个标签${closing.length ? `，关闭 ${closing.length} 个` : ""}`, `Grouped ${grouped} tabs${closing.length ? `, closed ${closing.length}` : ""}`));
		});

	const saveWorkspace = () =>
		apply.run(async () => {
			const ws = await saveCurrentWindow();
			toast(t(`已保存工作区「${ws.name}」`, `Saved workspace "${ws.name}"`));
		});

	const closeDuplicates = () =>
		apply.run(async () => {
			await closeTabs(duplicates.map((tab) => tab.id));
			refresh();
			toast(t(`已关闭 ${duplicates.length} 个重复标签`, `Closed ${duplicates.length} duplicate tabs`));
		});

	const sleepIdle = () =>
		apply.run(async () => {
			const n = await discardIdleTabs(IDLE_MINUTES);
			refresh();
			toast(n ? t(`已休眠 ${n} 个标签，点击时会重新加载`, `Suspended ${n} idle tabs`) : t("没有可休眠的标签", "No idle tabs to suspend"));
		});

	const tabLinks = (ids: number[]) => (
		<div className="grp-tabs">
			{ids.map((id) => {
				const tab = byId.get(id);
				return (
					tab && (
						<a
							key={id}
							href={tab.url}
							title={tab.url}
							onClick={(e) => {
								e.preventDefault();
								void chrome.tabs.update(id, { active: true }).then(() => chrome.windows.update(tab.windowId, { focused: true }));
							}}
						>
							{tab.title || tab.url}
						</a>
					)
				);
			})}
		</div>
	);

	return (
		<>
			<div className="pop-catch" onClick={() => go("home")} />
			<div className="popover v-tabs">
				<div className="pop-head">
					<span className="pop-ico">
						<Icon name="layers" />
					</span>
					<b>{t(`${stats.total} 个标签`, `${stats.total} tabs`)}</b>
					<span className="meta">· {t(`${stats.windows} 个窗口`, `${stats.windows} windows`)}</span>
					<span className="grow" />
					<button type="button" className="ib sm" title={t("关闭", "Close")} onClick={() => go("home")}>
						<Icon name="x" size="s" />
					</button>
				</div>

				{plan ? (
					<>
						<p className="pop-lead">
							{plan.groups.length || plan.close.length
								? t(
										`AI 建议按任务分成 ${plan.groups.length} 组${plan.close.length ? `，关闭 ${plan.close.length} 个重复或读完的标签` : ""}`,
										`AI suggests ${plan.groups.length} groups${plan.close.length ? ` and closing ${plan.close.length} redundant tabs` : ""}`,
									)
								: t("AI 认为当前标签已经很整齐，无需整理", "Your tabs already look neatly organized")}
						</p>
						{plan.groups.map((g, i) => (
							<div key={`${g.name}-${i}`} className="grp" title={g.reason}>
								<i style={{ background: GROUP_HEX[g.color ?? ""] ?? GROUP_HEX[GROUP_COLORS[i % GROUP_COLORS.length]] }} />
								<span className="grow">{g.name}</span>
								<span className="meta">{g.tabIds.length}</span>
								{preview && tabLinks(g.tabIds)}
							</div>
						))}
						{plan.close.length > 0 && (
							<div className="grp close" title={plan.close.map((c) => c.reason).join("; ")}>
								<i />
								<span className="grow">{t("建议关闭", "Suggested to close")}</span>
								<span className="meta">{plan.close.length}</span>
								{preview && tabLinks(plan.close.map((c) => c.tabId))}
							</div>
						)}
						<div className="pop-actions">
							<button
								type="button"
								className="btn primary sm grow"
								disabled={apply.busy || (plan.groups.length === 0 && plan.close.length === 0)}
								onClick={organise}
							>
								{t("一键整理", "Apply Plan")}
							</button>
							<button type="button" className="btn sm" onClick={() => setPreview(!preview)}>
								{preview ? t("收起", "Hide") : t("预览", "Preview")}
							</button>
							<button type="button" className="btn sm" disabled={apply.busy} onClick={saveWorkspace}>
								{t("存为工作区", "Save Workspace")}
							</button>
							<button type="button" className="ib sm" title={t("重新分析", "Re-analyze")} disabled={ai.busy} onClick={analyse}>
								<Icon name="refresh" size="s" />
							</button>
						</div>
					</>
				) : (
					<>
						<p className="pop-lead">
							{t(
								`让 AI 按任务把 ${stats.web.length} 个网页标签分组，并找出重复或已读完可以关闭的标签。`,
								`Let AI group ${stats.web.length} open web tabs by topic and spot duplicates to close.`,
							)}
						</p>
						<div className="pop-actions">
							<button type="button" className="btn primary sm grow" disabled={ai.busy || stats.web.length === 0} onClick={analyse}>
								<Icon name="wand" size="s" />
								{ai.busy ? t("AI 分析中…", "Analyzing…") : t("AI 整理建议", "AI Group Tabs")}
							</button>
							<button type="button" className="btn sm" disabled={apply.busy} onClick={saveWorkspace}>
								{t("存为工作区", "Save Workspace")}
							</button>
						</div>
					</>
				)}
				<Status action={ai} label={t("AI 正在分析标签…", "Analyzing open tabs…")} />
				<Status action={apply} label={t("处理中…", "Working…")} />

				<div className="qa-sec">
					<button type="button" className="qa" disabled={duplicates.length === 0 || apply.busy} onClick={closeDuplicates}>
						<span className="qa-ico">
							<Icon name="x" size="s" />
						</span>
						{t("关闭重复标签", "Close duplicate tabs")}
						<span className="meta">{t(`${duplicates.length} 个`, `${duplicates.length}`)}</span>
					</button>
					<button type="button" className="qa" disabled={stats.idle === 0 || apply.busy} onClick={sleepIdle}>
						<span className="qa-ico">
							<Icon name="clock" size="s" />
						</span>
						{t(`休眠 ${IDLE_MINUTES} 分钟未用的标签`, `Sleep tabs idle > ${IDLE_MINUTES}m`)}
						<span className="meta">{t(`${stats.idle} 个`, `${stats.idle}`)}</span>
					</button>
					<button type="button" className="qa" onClick={() => go("workspaces")}>
						<span className="qa-ico">
							<Icon name="briefcase" size="s" />
						</span>
						{t("打开工作区…", "Open Workspaces…")}
						<span className="meta">{t(`${workspaces} 个已保存`, `${workspaces} saved`)}</span>
					</button>
				</div>
			</div>
		</>
	);
}
