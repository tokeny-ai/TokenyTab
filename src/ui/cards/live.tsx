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
import { useAsyncAction, useFocusState, usePermission, useStoreQuery } from "../hooks";
import { CardFrame, CardHost, Empty, IconButton, Skeleton, Status } from "./CardFrame";
import { useCanvas } from "./context";
import { Favicon, useClipped, useLinkTarget } from "./parts";

// ── 工作现场 ────────────────────────────────────────────────────────

/** "3 小时前" / "昨天" / "4 天前". */
function visitedAgo(t: number, now = Date.now()): string {
	const min = Math.floor((now - t) / 60_000);
	if (min < 1) return "刚刚";
	if (min < 60) return `${min} 分钟前`;
	const day = (d: number) => new Date(d).setHours(0, 0, 0, 0);
	const days = Math.round((day(now) - day(t)) / 86400_000);
	if (days === 0) return `${Math.floor(min / 60)} 小时前`;
	return days === 1 ? "昨天" : `${days} 天前`;
}

/** Why a site is suggested, strongest signal first. */
function resumeReason(s: ResumeSite): string {
	if (s.habitDays >= 3) return `近 ${RESUME_WINDOW_DAYS} 天有 ${s.habitDays} 天在这个时段打开`;
	if (s.days >= 4) return `近 ${RESUME_WINDOW_DAYS} 天有 ${s.days} 天打开`;
	if (s.today >= 2) return `今天打开了 ${s.today} 次`;
	return `${visitedAgo(s.lastVisit)}打开过`;
}

/** "/badlogic/pi-mono/issues" for a page without a title. */
function pagePath(url: string): string {
	const u = new URL(url);
	return `${u.pathname}${u.search}`.replace(/\/$/, "") || u.hostname;
}

export function ResumeCard() {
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
			title="工作现场"
			subtitle={`根据近 ${RESUME_WINDOW_DAYS} 天的浏览行为，推荐接着打开的网站`}
			actions={historyGranted && <IconButton icon={RotateCw} label="重新分析" disabled={action.busy} onClick={refresh} />}
		>
			{action.busy && !sites && <Skeleton />}
			<Status action={{ ...action, busy: false }} />
			{historyGranted === false && (
				<Empty>
					开启「浏览历史」后，会根据你的浏览习惯推荐接着打开的网站。
					<button type="button" className="btn sm empty-cta" onClick={() => void requestPermission("history")}>
						开启浏览历史
					</button>
				</Empty>
			)}
			{sites?.length === 0 && <Empty>没有需要接着打开的网站，常去的网站都开着。</Empty>}
			{sites && sites.length > 0 && (
				<div className="rows threads">
					{sites.map((s) => (
						<div key={s.host} className="thread">
							<span className="thread-ico" title={`最近打开过 ${s.pages.length} 个页面`}>
								<Favicon url={s.url} />
								{s.pages.length > 1 && <b className="thread-count">{s.pages.length}</b>}
							</span>
							<div className="thread-main">
								<a className="thread-title" href={s.url} target={target} rel="noreferrer" title={`${s.title}\n${s.url}`}>
									<span className="ellipsis">{s.title || s.host}</span>
								</a>
								<div className="thread-sum">{s.title ? `${s.host} · ${resumeReason(s)}` : resumeReason(s)}</div>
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
								<a className="btn sm row-btn" href={s.url} target={target} rel="noreferrer" title={`打开 ${s.url}`} aria-label={`打开 ${s.host}`}>
									<ExternalLink className="i s" />
									<span className="lbl">打开</span>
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
function dueLabel(due: string, done: boolean): { text: string; late: boolean } {
	const day = today();
	if (due === day) return { text: "今天", late: false };
	if (due === today(new Date(Date.now() + 86400_000))) return { text: "明天", late: false };
	const [, m, d] = due.split("-").map(Number);
	return { text: due < day && !done ? `逾期 ${m}/${d}` : `${m}/${d}`, late: due < day && !done };
}

export function TasksCard({ scope = "today", ids }: { scope?: "today" | "open" | "all"; ids?: string[] }) {
	const canvas = useCanvas();
	const all = useStoreQuery(["tasks"], () => getAll("tasks"), [] as Task[]);
	const tasks = ids ? sortTasks(all).filter((t) => ids.includes(t.id)) : selectTasks(all, scope);
	const [text, setText] = useState("");
	const action = useAsyncAction();
	const [listRef, clip] = useClipped();
	const tile = useContext(CardHost)?.variant === "tile";
	const capture = !ids && (
		<input
			className="mini-input task-capture"
			value={text}
			placeholder="随手记一句，AI 拆成任务…"
			title="例：下周三前把报告给老王，顺便约设计评审"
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
	const openCount = all.filter((t) => !t.done).length;
	const done = tasks.filter((t) => t.done).length;
	const minutes = tasks.reduce((sum, t) => sum + (t.done ? 0 : (t.estimateMin ?? 0)), 0);

	return (
		<CardFrame
			icon="listchecks"
			tone="green"
			title={ids ? "任务" : scope === "today" ? "今日任务" : "任务收件箱"}
			subtitle={
				ids
					? `${tasks.length} 个`
					: `${done} / ${tasks.length}${minutes ? ` · 约 ${Math.round(minutes / 30) / 2} 小时` : ""}${openCount > tasks.length - done ? ` · 待办 ${openCount}` : ""}`
			}
			actions={
				!ids && (
					<IconButton
						icon={Wand}
						label="AI 排今日计划"
						disabled={action.busy}
						onClick={() =>
							action.run(async (s) => {
								const planned = await planToday(360, s);
								canvas.report(`让 AI 排了今日计划：${planned.map((t) => t.title).join("、")}`);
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
										顶部 <ArrowUp className="i s" />
									</>
								) : (
									<>
										+{clip.hidden} 项 <ArrowDown className="i s" />
									</>
								)}
							</button>
						)}
					</>
				)
			}
		>
			<Status action={action} />
			{tasks.length === 0 && <Empty>没有待办，享受这一刻 ✨</Empty>}
			{tasks.length > 0 && (
				<div className="rows" ref={listRef}>
					{tasks.map((t) => {
						const due = t.due ? dueLabel(t.due, t.done) : undefined;
						return (
							<div key={t.id} className={`task${t.done ? " done" : ""}`}>
								<button type="button" className={`cb${t.done ? " on" : ""}`} aria-label={t.done ? "标记为未完成" : "完成"} onClick={() => setTaskDone(t.id, !t.done)}>
									{t.done && <Check className="i" style={{ width: 10, height: 10, strokeWidth: 3 }} />}
								</button>
								<span className="task-main">
									<span className="t" title={t.detail ? `${t.title}\n${t.detail}` : t.title}>
										<i className={`pdot p${t.priority}`} title={t.priority === 1 ? "重要" : t.priority === 2 ? "普通" : "不急"} />
										{t.title}
									</span>
									{t.detail && <span className="task-detail">{t.detail}</span>}
								</span>
								<span className="task-end">
									{(t.estimateMin || due) && (
										<small className={`meta${due?.late ? " late" : ""}`}>
											{t.estimateMin ? `${t.estimateMin}′` : ""}
											{t.estimateMin && due ? " · " : ""}
											{due?.text}
										</small>
									)}
									<IconButton
										icon={Trash2}
										label="删除"
										onClick={() =>
											void remove("tasks", t.id).then(() =>
												canvas.toast(`已删除「${t.title.length > 16 ? `${t.title.slice(0, 16)}…` : t.title}」`, { label: "撤销", run: () => void put("tasks", t) }),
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
	const brief = useStoreQuery<Brief | undefined>(["briefs"], () => get("briefs", today()), undefined);
	const action = useAsyncAction();
	const build = () => action.run((signal) => buildBrief({ force: true, signal }));
	return (
		<CardFrame
			icon="news"
			tone="orange"
			title="每日简报"
			subtitle={brief ? brief.overview : "根据订阅源和你的关注点每天生成"}
			actions={<IconButton icon={RotateCw} label={brief ? "刷新" : "生成"} disabled={action.busy} onClick={build} />}
			footer={
				brief && (
					<>
						<span>{brief.items.length} 条</span>
						<span className="grow" />
						<span>来自 {new Set(brief.items.map((i) => i.source)).size} 个订阅源</span>
					</>
				)
			}
		>
			<Status action={action} label="正在读订阅源并挑选…" />
			{!brief && !action.busy && (
				<div className="card-empty">
					<span className="card-empty-ico">
						<Sparkles className="i" />
					</span>
					<span>还没有今天的简报</span>
					<button type="button" className="btn sm" onClick={build}>
						生成今天的简报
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
			title="每日回顾"
			subtitle={due.length ? `${due.length} 条待温习` : "从收藏中提炼洞见"}
			actions={<IconButton icon={RotateCw} label="重新提炼" disabled={action.busy} onClick={() => load(true)} />}
		>
			<Status action={action} />
			{insights ? <Markdown text={insights} className="small" /> : !action.busy && <Empty>收藏两条以上内容后，这里会提炼每日洞见。</Empty>}
			{due.length > 0 && (
				<>
					{insights && <div className="sec-label">待温习</div>}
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
									<button type="button" className="btn sm row-btn" title="记住了" aria-label="记住了" onClick={() => markReviewed(n.id, true)}>
										<Check className="i s" />
										<span className="lbl">记住了</span>
									</button>
									<button type="button" className="btn ghost sm row-btn" title="再看看" aria-label="再看看" onClick={() => markReviewed(n.id, false)}>
										<RotateCcw className="i s" />
										<span className="lbl">再看看</span>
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
		const t = setInterval(() => setNow(Date.now()), 1000);
		return () => clearInterval(t);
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
				title="专注中"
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
								canvas.report(`提前结束了专注「${focus.goal}」`);
							})
						}
					>
						结束并复盘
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
					分心提醒 {focus.interruptions} 次 · 访问 {Object.keys(focus.visits).length} 个网站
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
			canvas.report(`开始专注「${g}」${minutes} 分钟`);
		});
	};

	return (
		<CardFrame
			icon="target"
			tone="red"
			title="专注"
			subtitle="分心网站会被温和提醒"
			className="focus-body"
			footer={
				<button type="button" className="btn primary sm wide" disabled={!goal.trim() || action.busy} onClick={start}>
					开始专注
				</button>
			}
		>
			<input
				className="mini-input flush"
				value={goal}
				placeholder="这次要完成什么？"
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
					title="自定义分钟数"
					onChange={(e) => setMinutes(Math.min(240, Math.max(5, Number(e.target.value) || 5)))}
				/>
			</div>
			<Status action={action} />
			{last && (
				<div className="focus-last">
					<div className="meta ellipsis" title={last.goal}>
						上次 · {Math.round((last.endedAt - last.startedAt) / 60_000)} 分钟 · 分心 {last.interruptions} 次 · {last.goal}
					</div>
					{last.review ? (
						<Markdown text={last.review} className="small focus-review" />
					) : (
						<button type="button" className="btn ghost sm start" disabled={action.busy} onClick={() => action.run((s) => reviewFocusSession(last.id, s))}>
							生成复盘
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
	const all = useLiveTabs();
	const tabs = tabIds ? all.filter((t) => tabIds.includes(t.id)) : all;
	const action = useAsyncAction();
	return (
		<CardFrame
			icon="layers"
			tone="blue"
			title={title ?? "打开的标签页"}
			subtitle={`${tabs.length} 个${tabIds && tabs.length < tabIds.length ? `（${tabIds.length - tabs.length} 个已关闭）` : ""}`}
			actions={
				<IconButton
					icon={Briefcase}
					label="存为工作区"
					disabled={action.busy || tabs.length === 0}
					onClick={() =>
						action.run(async () => {
							const ws = await saveWorkspace({ tabs: tabs.map(toSavedTab) });
							canvas.report(`把 ${tabs.length} 个标签存为工作区「${ws.name}」`);
						})
					}
				/>
			}
		>
			<Status action={action} />
			{tabs.length === 0 && <Empty>没有打开的标签页。</Empty>}
			{tabs.length > 0 && (
				<div className="rows">
					{tabs.slice(0, 30).map((t) => (
						<div key={t.id} className="tab-row">
							<Favicon url={t.url} src={t.favIconUrl} />
					<button
						type="button"
						className="link-btn ellipsis grow"
						title={t.url}
						onClick={async () => {
							await chrome.tabs.update(t.id, { active: true });
							await chrome.windows.update(t.windowId, { focused: true });
						}}
					>
						{t.title || t.url}
					</button>
					<span className="meta">{hostOf(t.url)}</span>
					<IconButton
						icon={X}
						label="关闭"
						onClick={async () => {
							await closeTabs([t.id]);
							canvas.report(`关闭了标签页「${t.title}」`);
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
	const all = useStoreQuery(["workspaces"], async () => (await getAll("workspaces")).sort((a, b) => b.createdAt - a.createdAt), [] as Workspace[]);
	const list = ids ? all.filter((w) => ids.includes(w.id)) : all.slice(0, 8);
	return (
		<CardFrame
			icon="briefcase"
			tone="teal"
			title="工作区"
			subtitle={ids ? `${list.length} 个` : `共 ${all.length} 个`}
			actions={!ids && <IconButton icon={ExternalLink} label="管理全部" onClick={() => canvas.go("workspaces")} />}
		>
			{list.length === 0 && <Empty>把一组标签保存成工作区，随时一键恢复工作现场。</Empty>}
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
									{w.tabs.length} 个标签{w.summary ? ` · ${w.summary}` : ""}
								</div>
							</div>
							<div className="row-end">
								<button
									type="button"
									className="btn sm row-btn"
									title={`恢复 ${w.tabs.length} 个标签`}
									aria-label="恢复"
									onClick={async () => {
										await restoreWorkspace(w.id);
										canvas.report(`恢复了工作区「${w.name}」`);
									}}
								>
									<Play className="i s" />
									<span className="lbl">恢复</span>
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
			title={title ?? (query ? `知识库：${query}` : "最近收藏")}
			subtitle={`${notes.length} 条`}
			actions={<IconButton icon={ExternalLink} label="打开知识库" onClick={() => canvas.go("knowledge")} />}
		>
			{notes.length === 0 && <Empty>在任意网页选中文字或右键页面，选择「保存到 TokenyTab」即可收藏。</Empty>}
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
								{n.status === "pending" ? <span className="s">AI 正在整理…</span> : n.summary && <span className="s clamp2">{n.summary}</span>}
								{n.tags.length > 0 && (
									<span className="tags">
										{n.tags.map((t) => (
											<span key={t} className="tag">
												#{t}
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
