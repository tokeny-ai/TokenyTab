// Live cards: always render the current local state, wherever they appear (board tile or conversation).
import { ArrowDown, ArrowUp, Briefcase, Check, ExternalLink, Play, RotateCcw, RotateCw, Sparkles, Trash2, Wand, X } from "lucide-react";
import { useContext, useEffect, useState } from "react";
import { closeTabs, hostOf, listTabs, requestPermission, type TabInfo, toSavedTab } from "../../shared/browser";
import { get, getAll, latest, put, remove } from "../../shared/db";
import { buildBrief } from "../../shared/features/brief";
import { reviewFocusSession, startFocus } from "../../shared/features/focus";
import { dailyInsights, dueForReview, markReviewed, searchNotes } from "../../shared/features/notes";
import { captureTasks, planToday, selectTasks, setTaskDone, sortTasks } from "../../shared/features/tasks";
import { RESUME_WINDOW_DAYS, type ResumeSite, suggestResume } from "../../shared/features/resume";
import { restoreWorkspace, saveWorkspace } from "../../shared/features/workspace";
import { finishFocus } from "../../shared/records";
import { today } from "../../shared/settings";
import type { Brief, FocusSession, Note, Task, Workspace } from "../../shared/types";
import { Markdown } from "../components/Markdown";
import { useAsyncAction, useBi, useFocusState, useLocale, usePermission, useStoreQuery } from "../hooks";
import { CardFrame, CardHost, Empty, IconButton, Skeleton, Status } from "./CardFrame";
import { useCanvas } from "./context";
import { Favicon, useClipped, useLinkTarget } from "./parts";

// ── 工作现场 ────────────────────────────────────────────────────────

/** "3 小时前" / "昨天" / "4 天前". */
function visitedAgo(t: number, en: boolean, now = Date.now()): string {
	const min = Math.floor((now - t) / 60_000);
	if (min < 1) return en ? "just now" : "刚刚";
	if (min < 60) return en ? `${min}m ago` : `${min} 分钟前`;
	const day = (d: number) => new Date(d).setHours(0, 0, 0, 0);
	const days = Math.round((day(now) - day(t)) / 86400_000);
	if (days === 0) return en ? `${Math.floor(min / 60)}h ago` : `${Math.floor(min / 60)} 小时前`;
	return days === 1 ? (en ? "yesterday" : "昨天") : en ? `${days}d ago` : `${days} 天前`;
}

/** Why a site is suggested, strongest signal first. */
function resumeReason(s: ResumeSite, en: boolean): string {
	if (s.habitDays >= 3) return en ? `Visited at this hour ${s.habitDays} of the last ${RESUME_WINDOW_DAYS}d` : `近 ${RESUME_WINDOW_DAYS} 天有 ${s.habitDays} 天在这个时段打开`;
	if (s.days >= 4) return en ? `Opened ${s.days} of the last ${RESUME_WINDOW_DAYS}d` : `近 ${RESUME_WINDOW_DAYS} 天有 ${s.days} 天打开`;
	if (s.today >= 2) return en ? `Opened ${s.today} times today` : `今天打开了 ${s.today} 次`;
	return en ? `Visited ${visitedAgo(s.lastVisit, true)}` : `${visitedAgo(s.lastVisit, false)}打开过`;
}

/** "/badlogic/pi-mono/issues" for a page without a title. */
function pagePath(url: string): string {
	const u = new URL(url);
	return `${u.pathname}${u.search}`.replace(/\/$/, "") || u.hostname;
}

export function ResumeCard() {
	const locale = useLocale();
	const t = useBi();
	const en = locale === "en";
	const [sites, setSites] = useState<ResumeSite[]>();
	const action = useAsyncAction();
	const historyGranted = usePermission("history");
	const refresh = () => action.run(async () => setSites(await suggestResume()));
	const target = useLinkTarget();

	// Also when 浏览历史 is granted later: from this card, settings or the setup guide.
	useEffect(() => {
		if (historyGranted) void refresh();
	}, [historyGranted]);

	return (
		<CardFrame
			icon="compass"
			tone="violet"
			title={t("工作现场", "Pick Up Where You Left Off")}
			subtitle={t(`根据近 ${RESUME_WINDOW_DAYS} 天的浏览行为，推荐接着打开的网站`, `Smart suggestions from your last ${RESUME_WINDOW_DAYS} days`)}
			actions={historyGranted && <IconButton icon={RotateCw} label={t("重新分析", "Refresh")} disabled={action.busy} onClick={refresh} />}
		>
			{action.busy && !sites && <Skeleton />}
			<Status action={{ ...action, busy: false }} />
			{historyGranted === false && (
				<Empty>
					{t("开启「浏览历史」后，会根据你的浏览习惯推荐接着打开的网站。", "Grant History access to get smart site suggestions based on your habits.")}
					<button type="button" className="btn sm empty-cta" onClick={() => void requestPermission("history")}>
						{t("开启浏览历史", "Enable History")}
					</button>
				</Empty>
			)}
			{sites?.length === 0 && <Empty>{t("没有需要接着打开的网站，常去的网站都开着。", "All your usual sites are already open.")}</Empty>}
			{sites && sites.length > 0 && (
				<div className="rows threads">
					{sites.map((s) => (
						<div key={s.host} className="thread">
							<span className="thread-ico" title={t(`最近打开过 ${s.pages.length} 个页面`, `${s.pages.length} recent pages`)}>
								<Favicon url={s.url} />
								{s.pages.length > 1 && <b className="thread-count">{s.pages.length}</b>}
							</span>
							<div className="thread-main">
								<a className="thread-title" href={s.url} target={target} rel="noreferrer" title={`${s.title}\n${s.url}`}>
									<span className="ellipsis">{s.title || s.host}</span>
								</a>
								<div className="thread-sum">{s.title ? `${s.host} · ${resumeReason(s, en)}` : resumeReason(s, en)}</div>
								{/* wide (放大, chat): the site's other recent pages */}
								{s.pages.length > 1 && (
									<div className="thread-pages">
										{s.pages.slice(1, 6).map((p) => (
											<a key={p.url} className="thread-page" href={p.url} target={target} rel="noreferrer" title={`${p.title}\n${p.url}`}>
												<span className="ellipsis">{p.title || pagePath(p.url)}</span>
											</a>
										))}
										{s.pages.length > 6 && <span className="thread-page more">+{s.pages.length - 6}</span>}
									</div>
								)}
							</div>
							<div className="row-end">
								<a className="btn sm row-btn" href={s.url} target={target} rel="noreferrer" title={t(`打开 ${s.url}`, `Open ${s.url}`)} aria-label={t(`打开 ${s.host}`, `Open ${s.host}`)}>
									<ExternalLink className="i s" />
									<span className="lbl">{t("打开", "Open")}</span>
								</a>
							</div>
						</div>
					))}
				</div>
			)}
		</CardFrame>
	);
}

// ── 任务 ───────────────────────────────────────────────────────────

/** Due date as people say it: 今天 / 明天 / 逾期 / 11/30. */
function dueLabel(due: string, done: boolean, en: boolean): { text: string; late: boolean } {
	const day = today();
	if (due === day) return { text: en ? "Today" : "今天", late: false };
	if (due === today(new Date(Date.now() + 86400_000))) return { text: en ? "Tomorrow" : "明天", late: false };
	const [, m, d] = due.split("-").map(Number);
	return { text: due < day && !done ? (en ? `Overdue ${m}/${d}` : `逾期 ${m}/${d}`) : `${m}/${d}`, late: due < day && !done };
}

export function TasksCard({ scope = "today", ids }: { scope?: "today" | "open" | "all"; ids?: string[] }) {
	const canvas = useCanvas();
	const locale = useLocale();
	const t = useBi();
	const en = locale === "en";
	const all = useStoreQuery(["tasks"], () => getAll("tasks"), [] as Task[]);
	const tasks = ids ? sortTasks(all).filter((x) => ids.includes(x.id)) : selectTasks(all, scope);
	const [text, setText] = useState("");
	const action = useAsyncAction();
	const [listRef, clip] = useClipped();
	const tile = useContext(CardHost)?.variant === "tile";
	const capture = !ids && (
		<input
			className="mini-input task-capture"
			value={text}
			placeholder={t("随手记一句，AI 拆成任务…", "Type a note — AI turns it into tasks…")}
			title={t("例：下周三前把报告给老王，顺便约设计评审", "e.g. Send Q3 deck to Alex by Wed and schedule design review")}
			onChange={(e) => setText(e.target.value)}
			onKeyDown={(e) => {
				if (e.key === "Enter" && !e.nativeEvent.isComposing && text.trim()) {
					const input = text;
					setText("");
					void action.run((s) => captureTasks(input, s));
				}
			}}
		/>
	);
	const openCount = all.filter((x) => !x.done).length;
	const done = tasks.filter((x) => x.done).length;
	const minutes = tasks.reduce((sum, x) => sum + (x.done ? 0 : (x.estimateMin ?? 0)), 0);

	return (
		<CardFrame
			icon="listchecks"
			tone="green"
			title={ids ? t("任务", "Tasks") : scope === "today" ? t("今日任务", "Today's Tasks") : t("任务收件箱", "Task Inbox")}
			subtitle={
				ids
					? t(`${tasks.length} 个`, `${tasks.length} items`)
					: `${done} / ${tasks.length}${minutes ? t(` · 约 ${Math.round(minutes / 30) / 2} 小时`, ` · ~${Math.round(minutes / 30) / 2}h`) : ""}${openCount > tasks.length - done ? t(` · 待办 ${openCount}`, ` · ${openCount} open`) : ""}`
			}
			actions={
				!ids && (
					<IconButton
						icon={Wand}
						label={t("AI 排今日计划", "AI plan today")}
						disabled={action.busy}
						onClick={() =>
							action.run(async (s) => {
								const planned = await planToday(360, s);
								canvas.report(t(`让 AI 排了今日计划：${planned.map((x) => x.title).join("、")}`, `AI planned today: ${planned.map((x) => x.title).join(", ")}`));
							})
						}
					/>
				)
			}
			input={!tile && capture}
			footer={
				tile &&
				(capture || clip.overflow) && (
					<>
						{capture}
						{clip.overflow && (
							<button type="button" className="foot-link task-more" onClick={() => clip.page(!clip.atEnd)}>
								{clip.atEnd || clip.hidden === 0 ? (
									<>
										{t("顶部", "Top")} <ArrowUp className="i s" />
									</>
								) : (
									<>
										+{clip.hidden} {t("项", "more")} <ArrowDown className="i s" />
									</>
								)}
							</button>
						)}
					</>
				)
			}
		>
			<Status action={action} />
			{tasks.length === 0 && <Empty>{t("没有待办，享受这一刻 ✨", "All clear — enjoy the moment ✨")}</Empty>}
			{tasks.length > 0 && (
				<div className="rows" ref={listRef}>
					{tasks.map((task) => {
						const due = task.due ? dueLabel(task.due, task.done, en) : undefined;
						return (
							<div key={task.id} className={`task${task.done ? " done" : ""}`}>
								<button type="button" className={`cb${task.done ? " on" : ""}`} aria-label={task.done ? t("标记为未完成", "Mark incomplete") : t("完成", "Complete")} onClick={() => setTaskDone(task.id, !task.done)}>
									{task.done && <Check className="i" style={{ width: 10, height: 10, strokeWidth: 3 }} />}
								</button>
								<span className="task-main">
									<span className="t" title={task.detail ? `${task.title}\n${task.detail}` : task.title}>
										<i className={`pdot p${task.priority}`} title={task.priority === 1 ? t("重要", "High") : task.priority === 2 ? t("普通", "Normal") : t("不急", "Low")} />
										{task.title}
									</span>
									{task.detail && <span className="task-detail">{task.detail}</span>}
								</span>
								<span className="task-end">
									{(task.estimateMin || due) && (
										<small className={`meta${due?.late ? " late" : ""}`}>
											{task.estimateMin ? `${task.estimateMin}′` : ""}
											{task.estimateMin && due ? " · " : ""}
											{due?.text}
										</small>
									)}
									<IconButton
										icon={Trash2}
										label={t("删除", "Delete")}
										onClick={() =>
											void remove("tasks", task.id).then(() =>
												canvas.toast(
													t(`已删除「${task.title.length > 16 ? `${task.title.slice(0, 16)}…` : task.title}」`, `Deleted "${task.title.length > 20 ? `${task.title.slice(0, 20)}…` : task.title}"`),
													{ label: t("撤销", "Undo"), run: () => void put("tasks", task) },
												),
											)
										}
									/>
								</span>
							</div>
						);
					})}
				</div>
			)}
		</CardFrame>
	);
}

// ── 每日简报 ───────────────────────────────────────────────────────

export function BriefCard() {
	const t = useBi();
	const brief = useStoreQuery<Brief | undefined>(["briefs"], () => get("briefs", today()), undefined);
	const action = useAsyncAction();
	const build = () => action.run((signal) => buildBrief({ force: true, signal }));
	return (
		<CardFrame
			icon="news"
			tone="orange"
			title={t("每日简报", "Daily Brief")}
			subtitle={brief ? brief.overview : t("根据订阅源和你的关注点每天生成", "Curated daily from your feeds & interests")}
			actions={<IconButton icon={RotateCw} label={brief ? t("刷新", "Refresh") : t("生成", "Generate")} disabled={action.busy} onClick={build} />}
			footer={
				brief && (
					<>
						<span>{t(`${brief.items.length} 条`, `${brief.items.length} stories`)}</span>
						<span className="grow" />
						<span>{t(`来自 ${new Set(brief.items.map((i) => i.source)).size} 个订阅源`, `from ${new Set(brief.items.map((i) => i.source)).size} feeds`)}</span>
					</>
				)
			}
		>
			<Status action={action} label={t("正在读订阅源并挑选…", "Reading feeds & curating…")} />
			{!brief && !action.busy && (
				<div className="card-empty">
					<span className="card-empty-ico">
						<Sparkles className="i" />
					</span>
					<span>{t("还没有今天的简报", "No brief generated for today yet")}</span>
					<button type="button" className="btn sm" onClick={build}>
						{t("生成今天的简报", "Generate Today's Brief")}
					</button>
				</div>
			)}
			{brief && brief.items.length > 0 && (
				<div className="rows">
					{brief.items.map((i, n) => (
				<div key={i.url} className="brief-row">
					<b>{n + 1}</b>
					<a className="ellipsis" href={i.url} target="_blank" rel="noreferrer" title={i.title}>
						{i.title}
					</a>
					<span className="meta ellipsis" title={`${i.source} · ${i.reason}`}>
						{i.source} · {i.reason}
					</span>
				</div>
					))}
				</div>
			)}
		</CardFrame>
	);
}

// ── 回顾 ───────────────────────────────────────────────────────────

export function ReviewCard() {
	const t = useBi();
	const due = useStoreQuery(["notes"], () => dueForReview(3), [] as Note[]);
	const [insights, setInsights] = useState<string>();
	const action = useAsyncAction();
	const load = (force: boolean) => action.run(async (signal) => setInsights(await dailyInsights({ force, signal })));

	useEffect(() => {
		void load(false);
	}, []);

	return (
		<CardFrame
			icon="book"
			tone="yellow"
			title={t("每日回顾", "Daily Review")}
			subtitle={due.length ? t(`${due.length} 条待温习`, `${due.length} due for review`) : t("从收藏中提炼洞见", "Insights from your saved notes")}
			actions={<IconButton icon={RotateCw} label={t("重新提炼", "Refresh insights")} disabled={action.busy} onClick={() => load(true)} />}
		>
			<Status action={action} />
			{insights ? <Markdown text={insights} className="small" /> : !action.busy && <Empty>{t("收藏两条以上内容后，这里会提炼每日洞见。", "Save 2+ notes to surface daily insights here.")}</Empty>}
			{due.length > 0 && (
				<>
					{insights && <div className="sec-label">{t("待温习", "Due for review")}</div>}
					<div className="rows">
						{due.map((n) => (
							<div key={n.id} className="thread-row">
								<span className="row-ico">
									<Favicon url={n.url} />
								</span>
								<div className="grow">
									<a href={n.url} target="_blank" rel="noreferrer" className="t ellipsis" title={n.title}>
										{n.title}
									</a>
									<div className="s clamp2">{n.summary ?? n.content.slice(0, 120)}</div>
								</div>
								<div className="row-end">
									<button type="button" className="btn sm row-btn" title={t("记住了", "Got it")} aria-label={t("记住了", "Got it")} onClick={() => markReviewed(n.id, true)}>
										<Check className="i s" />
										<span className="lbl">{t("记住了", "Got it")}</span>
									</button>
									<button type="button" className="btn ghost sm row-btn" title={t("再看看", "Again")} aria-label={t("再看看", "Again")} onClick={() => markReviewed(n.id, false)}>
										<RotateCcw className="i s" />
										<span className="lbl">{t("再看看", "Again")}</span>
									</button>
								</div>
							</div>
						))}
					</div>
				</>
			)}
		</CardFrame>
	);
}

// ── 专注 ───────────────────────────────────────────────────────────

const FOCUS_PRESETS = [25, 45, 90];

export function FocusCard() {
	const canvas = useCanvas();
	const t = useBi();
	const focus = useFocusState();
	const [goal, setGoal] = useState("");
	const [minutes, setMinutes] = useState(45);
	const [now, setNow] = useState(Date.now());
	const last = useStoreQuery<FocusSession | undefined>(
		["focusSessions"],
		async () => (await getAll("focusSessions")).sort((a, b) => b.endedAt - a.endedAt)[0],
		undefined,
	);
	const action = useAsyncAction();

	useEffect(() => {
		if (!focus?.active) return;
		const timer = setInterval(() => setNow(Date.now()), 1000);
		return () => clearInterval(timer);
	}, [focus?.active]);

	if (focus?.active) {
		const total = focus.endsAt - focus.startedAt;
		const left = Math.max(0, focus.endsAt - now);
		const mm = String(Math.floor(left / 60_000)).padStart(2, "0");
		const ss = String(Math.floor((left % 60_000) / 1000)).padStart(2, "0");
		return (
			<CardFrame
				icon="target"
				tone="red"
				title={t("专注中", "Focusing")}
				subtitle={focus.goal}
				className="focus-body"
				footer={
					<button
						type="button"
						className="btn primary sm wide"
						disabled={action.busy}
						onClick={() =>
							action.run(async (signal) => {
								const session = await finishFocus();
								if (session) await reviewFocusSession(session.id, signal);
								canvas.report(t(`提前结束了专注「${focus.goal}」`, `Ended focus session "${focus.goal}"`));
							})
						}
					>
						{t("结束并复盘", "End & Review")}
					</button>
				}
			>
				<div className="big">
					{mm}:{ss}
				</div>
				<div className="focus-progress">
					<span style={{ width: `${100 - (left / total) * 100}%` }} />
				</div>
				<div className="meta">
					{t(`分心提醒 ${focus.interruptions} 次 · 访问 ${Object.keys(focus.visits).length} 个网站`, `${focus.interruptions} nudges · ${Object.keys(focus.visits).length} sites visited`)}
				</div>
				<Status action={action} />
			</CardFrame>
		);
	}

	const start = () => {
		const g = goal.trim();
		if (!g) return;
		void action.run(async () => {
			await startFocus(g, minutes);
			setGoal("");
			canvas.report(t(`开始专注「${g}」${minutes} 分钟`, `Started ${minutes}m focus on "${g}"`));
		});
	};

	return (
		<CardFrame
			icon="target"
			tone="red"
			title={t("专注", "Focus Timer")}
			subtitle={t("分心网站会被温和提醒", "Gentle nudges on distracting sites")}
			className="focus-body"
			footer={
				<button type="button" className="btn primary sm wide" disabled={!goal.trim() || action.busy} onClick={start}>
					{t("开始专注", "Start Focus")}
				</button>
			}
		>
			<input
				className="mini-input flush"
				value={goal}
				placeholder={t("这次要完成什么？", "What are you focusing on?")}
				onChange={(e) => setGoal(e.target.value)}
				onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && start()}
			/>
			<div className="focus-presets">
				{FOCUS_PRESETS.map((m) => (
					<button key={m} type="button" className={minutes === m ? "on" : ""} onClick={() => setMinutes(m)}>
						{m}′
					</button>
				))}
				<input
					type="number"
					min={5}
					max={240}
					className={FOCUS_PRESETS.includes(minutes) ? "" : "on"}
					value={minutes}
					title={t("自定义分钟数", "Custom minutes")}
					onChange={(e) => setMinutes(Math.min(240, Math.max(5, Number(e.target.value) || 5)))}
				/>
			</div>
			<Status action={action} />
			{last && (
				<div className="focus-last">
					<div className="meta ellipsis" title={last.goal}>
						{t(
							`上次 · ${Math.round((last.endedAt - last.startedAt) / 60_000)} 分钟 · 分心 ${last.interruptions} 次 · ${last.goal}`,
							`Last · ${Math.round((last.endedAt - last.startedAt) / 60_000)}m · ${last.interruptions} nudges · ${last.goal}`,
						)}
					</div>
					{last.review ? (
						<Markdown text={last.review} className="small focus-review" />
					) : (
						<button type="button" className="btn ghost sm start" disabled={action.busy} onClick={() => action.run((s) => reviewFocusSession(last.id, s))}>
							{t("生成复盘", "AI Review")}
						</button>
					)}
				</div>
			)}
		</CardFrame>
	);
}

// ── 标签页 ─────────────────────────────────────────────────────────

function useLiveTabs(): TabInfo[] {
	const [tabs, setTabs] = useState<TabInfo[]>([]);
	useEffect(() => {
		const refresh = () => void listTabs().then(setTabs);
		refresh();
		chrome.tabs.onUpdated.addListener(refresh);
		chrome.tabs.onRemoved.addListener(refresh);
		chrome.tabs.onCreated.addListener(refresh);
		return () => {
			chrome.tabs.onUpdated.removeListener(refresh);
			chrome.tabs.onRemoved.removeListener(refresh);
			chrome.tabs.onCreated.removeListener(refresh);
		};
	}, []);
	return tabs;
}

export function TabsCard({ tabIds, title }: { tabIds?: number[]; title?: string }) {
	const canvas = useCanvas();
	const t = useBi();
	const all = useLiveTabs();
	const tabs = tabIds ? all.filter((x) => tabIds.includes(x.id)) : all;
	const action = useAsyncAction();
	return (
		<CardFrame
			icon="layers"
			tone="blue"
			title={title ?? t("打开的标签页", "Open Tabs")}
			subtitle={t(
				`${tabs.length} 个${tabIds && tabs.length < tabIds.length ? `（${tabIds.length - tabs.length} 个已关闭）` : ""}`,
				`${tabs.length} tabs${tabIds && tabs.length < tabIds.length ? ` (${tabIds.length - tabs.length} closed)` : ""}`,
			)}
			actions={
				<IconButton
					icon={Briefcase}
					label={t("存为工作区", "Save as workspace")}
					disabled={action.busy || tabs.length === 0}
					onClick={() =>
						action.run(async () => {
							const ws = await saveWorkspace({ tabs: tabs.map(toSavedTab) });
							canvas.report(t(`把 ${tabs.length} 个标签存为工作区「${ws.name}」`, `Saved ${tabs.length} tabs as workspace "${ws.name}"`));
						})
					}
				/>
			}
		>
			<Status action={action} />
			{tabs.length === 0 && <Empty>{t("没有打开的标签页。", "No open tabs.")}</Empty>}
			{tabs.length > 0 && (
				<div className="rows">
					{tabs.slice(0, 30).map((tab) => (
						<div key={tab.id} className="tab-row">
							<Favicon url={tab.url} src={tab.favIconUrl} />
					<button
						type="button"
						className="link-btn ellipsis grow"
						title={tab.url}
						onClick={async () => {
							await chrome.tabs.update(tab.id, { active: true });
							await chrome.windows.update(tab.windowId, { focused: true });
						}}
					>
						{tab.title || tab.url}
					</button>
					<span className="meta">{hostOf(tab.url)}</span>
					<IconButton
						icon={X}
						label={t("关闭", "Close")}
						onClick={async () => {
							await closeTabs([tab.id]);
							canvas.report(t(`关闭了标签页「${tab.title}」`, `Closed tab "${tab.title}"`));
						}}
					/>
				</div>
					))}
				</div>
			)}
		</CardFrame>
	);
}

// ── 工作区 ─────────────────────────────────────────────────────────

export function WorkspacesCard({ ids }: { ids?: string[] }) {
	const canvas = useCanvas();
	const t = useBi();
	const all = useStoreQuery(["workspaces"], async () => (await getAll("workspaces")).sort((a, b) => b.createdAt - a.createdAt), [] as Workspace[]);
	const list = ids ? all.filter((w) => ids.includes(w.id)) : all.slice(0, 8);
	return (
		<CardFrame
			icon="briefcase"
			tone="teal"
			title={t("工作区", "Workspaces")}
			subtitle={ids ? t(`${list.length} 个`, `${list.length}`) : t(`共 ${all.length} 个`, `${all.length} saved`)}
			actions={!ids && <IconButton icon={ExternalLink} label={t("管理全部", "Manage all")} onClick={() => canvas.go("workspaces")} />}
		>
			{list.length === 0 && <Empty>{t("把一组标签保存成工作区，随时一键恢复工作现场。", "Save tab groups as workspaces to restore them with one click.")}</Empty>}
			{list.length > 0 && (
				<div className="rows split">
					{list.map((w) => (
						<div key={w.id} className="thread-row">
							<span className="row-ico tinted">
								<Briefcase className="i s" />
							</span>
							<div className="grow">
								<div className="t ellipsis" title={w.name}>
									{w.name}
								</div>
								<div className="s ellipsis" title={w.summary}>
									{t(`${w.tabs.length} 个标签`, `${w.tabs.length} tabs`)}{w.summary ? ` · ${w.summary}` : ""}
								</div>
							</div>
							<div className="row-end">
								<button
									type="button"
									className="btn sm row-btn"
									title={t(`恢复 ${w.tabs.length} 个标签`, `Restore ${w.tabs.length} tabs`)}
									aria-label={t("恢复", "Restore")}
									onClick={async () => {
										await restoreWorkspace(w.id);
										canvas.report(t(`恢复了工作区「${w.name}」`, `Restored workspace "${w.name}"`));
									}}
								>
									<Play className="i s" />
									<span className="lbl">{t("恢复", "Restore")}</span>
								</button>
							</div>
						</div>
					))}
				</div>
			)}
		</CardFrame>
	);
}

// ── 知识库 ─────────────────────────────────────────────────────────

export function NotesCard({ ids, query, title }: { ids?: string[]; query?: string; title?: string }) {
	const canvas = useCanvas();
	const t = useBi();
	const notes = useStoreQuery(
		["notes"],
		async () => {
			if (ids) return (await getAll("notes")).filter((n) => ids.includes(n.id)).sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
			return query ? searchNotes(query, 8) : latest("notes", 6);
		},
		[] as Note[],
		[ids, query],
	);
	return (
		<CardFrame
			icon="bookmark"
			tone="pink"
			title={title ?? (query ? t(`知识库：${query}`, `Notes: ${query}`) : t("最近收藏", "Saved Notes"))}
			subtitle={t(`${notes.length} 条`, `${notes.length} items`)}
			actions={<IconButton icon={ExternalLink} label={t("打开知识库", "Open Knowledge Base")} onClick={() => canvas.go("knowledge")} />}
		>
			{notes.length === 0 && <Empty>{t("在任意网页选中文字或右键页面，选择「保存到 TokenyTab」即可收藏。", "Select text or right-click any page and choose “Save to TokenyTab”.")}</Empty>}
			{notes.length > 0 && (
				<div className="rows split">
					{notes.map((n) => (
						<div key={n.id} className="res res-row">
							<span className="res-lead">
								<Favicon url={n.url} />
							</span>
							<span className="res-main">
								{n.url ? (
									<a href={n.url} target="_blank" rel="noreferrer" className="t ellipsis" title={n.title}>
										{n.title}
									</a>
								) : (
									<span className="t ellipsis">{n.title}</span>
								)}
								{n.status === "pending" ? <span className="s">{t("AI 正在整理…", "AI summarizing…")}</span> : n.summary && <span className="s clamp2">{n.summary}</span>}
								{n.tags.length > 0 && (
									<span className="tags">
										{n.tags.map((tag) => (
											<span key={tag} className="tag">
												#{tag}
											</span>
										))}
									</span>
								)}
							</span>
						</div>
					))}
				</div>
			)}
		</CardFrame>
	);
}
