import type { AgentMessage } from "@earendil-works/pi-agent-core";
import type { AssistantMessage, ToolCall, ToolResultMessage } from "@earendil-works/pi-ai";
import { type RefObject, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { describeToolCall, type ToolCardDetails } from "../../shared/ai/tools";
import type { BrowserStepDetails, FormFillSummary } from "../../shared/ai/webTools";
import { hostOf } from "../../shared/browser";
import type { CardSpec } from "../../shared/cards";
import { downloadBlob, fileBlob, fileName } from "../../shared/features/files";
import { siteColor } from "../../shared/nav";
import { agentToolName } from "../../shared/sitetools/store";
import type { SiteTool } from "../../shared/sitetools/types";
import { CardView } from "../cards/CardView";
import { Markdown } from "../components/Markdown";
import { addMenuSection, copyText } from "../shell/ContextMenu";
import { useShell } from "../shell/context";
import { Icon } from "../shell/Icon";
import { ToolIcon } from "../overlays/ToolIcon";
import { type PendingConfirmation, userTextOf } from "../thread/session";
import { isToolReference } from "./references";
import "./browserRun.css";

type Part =
	| { kind: "text"; text: string }
	| { kind: "thinking"; text: string }
	/** Consecutive non-browser tool calls: one collapsible "work" panel, primary result cards below it. */
	| { kind: "process"; calls: ToolCall[] }
	| { kind: "browser"; calls: ToolCall[] }
	| { kind: "status"; message: AssistantMessage };

type Turn =
	| { kind: "user"; key: string; message: AgentMessage }
	| { kind: "assistant"; key: string; parts: Part[] }
	| { kind: "card"; key: string; card: CardSpec }
	| { kind: "event"; key: string; text: string };

/** Consecutive assistant/tool messages form one answer; adjacent browser_* calls form one operation card. */
function buildTurns(messages: AgentMessage[]): Turn[] {
	const turns: Turn[] = [];
	let answer: Extract<Turn, { kind: "assistant" }> | undefined;
	messages.forEach((m, i) => {
		switch (m.role) {
			case "assistant": {
				if (!answer) {
					answer = { kind: "assistant", key: `a${i}`, parts: [] };
					turns.push(answer);
				}
				for (const block of m.content) {
					if (block.type === "text") {
						if (block.text.trim()) answer.parts.push({ kind: "text", text: block.text });
					} else if (block.type === "thinking") {
						if (block.thinking.trim()) answer.parts.push({ kind: "thinking", text: block.thinking });
					} else if (block.name.startsWith("browser_") || block.name === "get_form_profile") {
						const last = answer.parts[answer.parts.length - 1];
						if (last?.kind === "browser") last.calls.push(block);
						else answer.parts.push({ kind: "browser", calls: [block] });
					} else {
						const last = answer.parts[answer.parts.length - 1];
						if (last?.kind === "process") last.calls.push(block);
						else answer.parts.push({ kind: "process", calls: [block] });
					}
				}
				if (m.stopReason === "error" || m.stopReason === "aborted" || m.stopReason === "length") answer.parts.push({ kind: "status", message: m });
				return;
			}
			case "toolResult":
				return;
			case "user":
				answer = undefined;
				turns.push({ kind: "user", key: `u${i}`, message: m });
				return;
			case "card":
				answer = undefined;
				turns.push({ kind: "card", key: m.id, card: m.card });
				return;
			case "event":
				answer = undefined;
				turns.push({ kind: "event", key: `e${i}`, text: m.text });
				return;
		}
	});
	return turns;
}

const formatMs = (ms: number) => (ms < 1000 ? `${Math.round(ms)}ms` : `${(ms / 1000).toFixed(1)}s`);

const resultText = (r: ToolResultMessage) => r.content.map((c) => (c.type === "text" ? c.text : "[图片]")).join("\n");

/** Tool results that support the answer rather than being the answer: kept inside the work panel. Website results with
 *  covers (B站 videos, 小红书 notes, products…) are the answer the user asked to see, so they show as grids below it. */
const isEvidence = (card: CardSpec) => (card.kind === "web" ? !card.layout : card.kind === "pages" || card.kind === "tabs");

const cardOf = (r: ToolResultMessage | undefined) => (r && !r.isError ? (r.details as ToolCardDetails | undefined)?.card : undefined);

const siteToolOf = (call: ToolCall, siteTools: SiteTool[]) => (call.name.startsWith("site_") ? siteTools.find((t) => agentToolName(t) === call.name) : undefined);

/** Site tools read as "知乎 · 搜索「MCP」"; everything else uses the tool's label. */
function stepLabel(call: ToolCall, siteTools: SiteTool[]): string {
	const tool = siteToolOf(call, siteTools);
	if (!tool) return describeToolCall(call.name, call.arguments, siteTools);
	const arg = Object.values(call.arguments).find((v): v is string => typeof v === "string" && v.length > 0);
	return `${tool.site} · ${tool.action}${arg ? `「${arg.replace(/\s+/g, " ").slice(0, 40)}」` : ""}`;
}

/** Name of the tool without its argument, for the panel summary ("GitHub · 搜索仓库 ×3"). */
function toolName(call: ToolCall, siteTools: SiteTool[]): string {
	const tool = siteToolOf(call, siteTools);
	return tool ? `${tool.site} · ${tool.action}` : describeToolCall(call.name, {}, siteTools);
}

interface ToolState {
	results: Map<string, ToolResultMessage>;
	pending: ReadonlySet<string>;
	busy: boolean;
}

const isRunning = (call: ToolCall, s: ToolState) => s.pending.has(call.id) || (s.busy && !s.results.has(call.id));

function ConfirmBar({ confirmation }: { confirmation: PendingConfirmation }) {
	const [head, ...rest] = confirmation.message.split("\n");
	return (
		<div className="confirm-bar">
			<span className="confirm-ico">
				<Icon name="shield" size="s" />
			</span>
			<div className="grow">
				<div className="confirm-head">{head}</div>
				{rest.length > 0 && <div className="confirm-detail mono">{rest.join("\n")}</div>}
			</div>
			<div className="row">
				<button type="button" className="btn sm" onClick={() => confirmation.answer(false)}>
					取消
				</button>
				<button type="button" className="btn primary sm" onClick={() => confirmation.answer(true)}>
					<Icon name="check" size="s" />
					确认
				</button>
			</div>
		</div>
	);
}

/** The tool's mark in the timeline: favicon tile for website tools, a status glyph otherwise. */
function StepMark({ call, state, siteTools }: { call: ToolCall; state: ToolState; siteTools: SiteTool[] }) {
	const result = state.results.get(call.id);
	if (isRunning(call, state)) return <span className="proc-mark running"><span className="spinner" /></span>;
	if (result?.isError) return <span className="proc-mark error"><Icon name="x" size="s" /></span>;
	const tool = siteToolOf(call, siteTools);
	if (tool) return <span className="proc-mark tool"><ToolIcon tool={tool} /></span>;
	return <span className="proc-mark done"><Icon name="check" size="s" /></span>;
}

function StepRow({ call, state, siteTools, confirmation }: { call: ToolCall; state: ToolState; siteTools: SiteTool[]; confirmation?: PendingConfirmation }) {
	const [open, setOpen] = useState(false);
	const result = state.results.get(call.id);
	const card = cardOf(result);
	const evidence = card && isEvidence(card) ? card : undefined;
	const running = isRunning(call, state);
	return (
		<li className={`proc-step${running ? " running" : result?.isError ? " error" : ""}`}>
			<StepMark call={call} state={state} siteTools={siteTools} />
			<div className="proc-body">
				<button type="button" className="proc-line" onClick={() => setOpen(!open)} aria-expanded={open}>
					<span className="grow ellipsis">{running && confirmation ? `等待确认 · ${stepLabel(call, siteTools)}` : stepLabel(call, siteTools)}</span>
					{result?.durationMs !== undefined && <span className="proc-dur">{formatMs(result.durationMs)}</span>}
					<Icon name="chevd" size="s" className={`proc-chev${open ? " rot" : ""}`} />
				</button>
				{result?.isError && !open && <div className="proc-err ellipsis">{resultText(result).slice(0, 200)}</div>}
				{open && (
					<pre className="step-detail">
						{JSON.stringify(call.arguments, null, 2)}
						{result ? `\n\n→ ${resultText(result).slice(0, 3000)}` : ""}
					</pre>
				)}
				{evidence && <CardView card={evidence} variant="chat" />}
				{confirmation && (
					<div className="card confirm-card">
						<ConfirmBar confirmation={confirmation} />
					</div>
				)}
			</div>
		</li>
	);
}

/** "Used GitHub · 搜索仓库 ×3、天气 · 天气预报" for a finished panel. */
function summarize(calls: ToolCall[], siteTools: SiteTool[]): string {
	const counts = new Map<string, number>();
	for (const c of calls) counts.set(toolName(c, siteTools), (counts.get(toolName(c, siteTools)) ?? 0) + 1);
	const names = [...counts].map(([n, k]) => (k > 1 ? `${n} ×${k}` : n));
	return names.length > 3 ? `${names.slice(0, 3).join("、")} 等 ${names.length} 个工具` : names.join("、");
}

/**
 * One "work" panel for consecutive tool calls: a timeline (open while running or waiting for a confirmation,
 * collapsed to a one-line summary afterwards), then the primary result cards (tasks, tables, images…) below it.
 * Evidence cards (search results, page reads) stay inside the timeline.
 */
function Process({ calls, state, siteTools, confirmation, confirmCallId }: { calls: ToolCall[]; state: ToolState; siteTools: SiteTool[]; confirmation?: PendingConfirmation; confirmCallId?: string }) {
	const [userOpen, setUserOpen] = useState<boolean>();
	// show_card is pure presentation: its card is the step.
	const visible = calls.filter((c) => c.name !== "show_card" || isRunning(c, state) || state.results.get(c.id)?.isError);
	const runningCalls = visible.filter((c) => isRunning(c, state));
	const running = runningCalls[0];
	const doneCount = visible.length - runningCalls.length;
	const parallel = visible.length >= 2 && runningCalls.length >= 2;
	const errors = visible.filter((c) => state.results.get(c.id)?.isError).length;
	const open = userOpen ?? (!!running || !!confirmCallId);
	const total = visible.reduce((ms, c) => ms + (state.results.get(c.id)?.durationMs ?? 0), 0);
	const progressPct = visible.length > 0 ? Math.round((doneCount / visible.length) * 100) : 0;
	// The model sometimes re-shows a tool's card with show_card: identical cards appear once.
	const shown = new Set<string>();
	const primary = calls.flatMap((c) => {
		const card = cardOf(state.results.get(c.id));
		if (!card || isEvidence(card)) return [];
		const key = JSON.stringify(card);
		if (shown.has(key)) return [];
		shown.add(key);
		return [{ id: c.id, card }];
	});
	return (
		<>
			{visible.length > 0 && (
				<div className={`proc${open ? " open" : ""}${running ? " running" : ""}`}>
					<button type="button" className="proc-head" onClick={() => setUserOpen(!open)} aria-expanded={open}>
						<span className="proc-ico">{running ? <span className="spinner" /> : <Icon name={errors ? "x" : "sparkles"} size="s" />}</span>
						<span className="proc-title grow ellipsis">
							{parallel ? (
								<>
									<b>正在并行调研</b> {runningCalls.length} 项同时进行 · 已完成 {doneCount}/{visible.length}
								</>
							) : running ? (
								<>
									<b>正在使用</b> {stepLabel(running, siteTools)}
								</>
							) : (
								<>
									<b>已使用</b> {summarize(visible, siteTools)}
								</>
							)}
						</span>
						<span className="proc-meta">
							{running && visible.length >= 2 ? `${doneCount}/${visible.length} 完成` : `${visible.length} 步`}
							{errors ? ` · ${errors} 个失败` : ""}
							{total > 0 && !running ? ` · ${formatMs(total)}` : ""}
						</span>
						<Icon name="chevd" size="s" className={`proc-chev${open ? " rot" : ""}`} />
					</button>
					{running && visible.length >= 2 && (
						<div className="proc-progress" role="progressbar" aria-valuenow={progressPct} aria-valuemin={0} aria-valuemax={100}>
							<div className="proc-progress-bar" style={{ width: `${Math.max(8, progressPct)}%` }} />
						</div>
					)}
					{open && (
						<ol className="proc-steps">
							{visible.map((c) => (
								<StepRow key={c.id} call={c} state={state} siteTools={siteTools} confirmation={c.id === confirmCallId ? confirmation : undefined} />
							))}
						</ol>
					)}
				</div>
			)}
			{primary.map(({ id, card }) => (
				<CardView key={id} card={card} variant="chat" />
			))}
		</>
	);
}

/** "页面：<title> <url>（已跳转）\n<snapshot>" — the text every browser_* tool returns. */
interface PageInfo {
	title: string;
	url: string;
	snapshot: string;
}

function parsePage(text: string): PageInfo | undefined {
	const lines = text.split("\n");
	const at = lines.findIndex((l) => l.startsWith("页面："));
	const m = at >= 0 ? lines[at].match(/^页面：(.*?) ?(\S+?)(?:（已跳转）)?$/) : null;
	return m ? { title: m[1], url: m[2], snapshot: lines.slice(at + 1).join("\n").trim() } : undefined;
}

type OutlineKind = "heading" | "field" | "button" | "check" | "link";

const OUTLINE_KIND: Record<string, OutlineKind> = {
	heading: "heading",
	textbox: "field",
	searchbox: "field",
	combobox: "field",
	button: "button",
	checkbox: "check",
	radio: "check",
	switch: "check",
	link: "link",
	menuitem: "link",
	tab: "link",
	option: "link",
	generic: "link",
};

/**
 * What a person would see on the page, read from the accessibility snapshot (`- role "name" [attrs] [ref=eN]: text`):
 * headings, fields, buttons and links, deduplicated by name. Generic nodes count only when clickable.
 */
function outlineOf(snapshot: string, max = 18): { kind: OutlineKind; name: string }[] {
	const items: { kind: OutlineKind; name: string }[] = [];
	const seen = new Set<string>();
	for (const line of snapshot.split("\n")) {
		const m = line.match(/^\s*-\s+([a-z]+)(?:\s+"((?:[^"\\]|\\.)*)")?([^:]*)(?::\s*(.+))?$/);
		if (!m) continue;
		const kind = OUTLINE_KIND[m[1]];
		if (!kind || (m[1] === "generic" && !m[3].includes("cursor=pointer"))) continue;
		const name = (m[2] ?? m[4] ?? "").replace(/\\"/g, '"').replace(/\s+/g, " ").trim();
		const key = name.toLowerCase();
		if (!name || name.length > 60 || seen.has(key)) continue;
		seen.add(key);
		items.push({ kind, name });
		if (items.length >= max) break;
	}
	return items;
}

/** The snapshot without its machine annotations, for pages the outline cannot read (empty or diff snapshots). */
const plainSnapshot = (snapshot: string, lines = 6) =>
	snapshot
		.split("\n")
		.map((l) => l.replace(/\s*\[(?:ref|cursor)=[^\]]*\]/g, "").replace(/^\s*-\s*/, "").trim())
		.filter((l) => l && !l.startsWith("/url"))
		.slice(0, lines)
		.join("\n");

/** The page the agent is on, drawn as a small browser window: the screenshot, or an outline of the page. */
function PagePreview({ page, shot, host }: { page?: PageInfo; shot?: string; host: string }) {
	const [expanded, setExpanded] = useState(false);
	const outline = page && !shot ? outlineOf(page.snapshot) : [];
	const headings = outline.filter((i) => i.kind === "heading").slice(0, 2);
	const elements = outline.filter((i) => i.kind !== "heading");
	const fallback = page && !shot && elements.length === 0 && headings.length === 0 ? plainSnapshot(page.snapshot) : "";
	return (
		<div className={`shot${expanded ? " expanded" : ""}`}>
			<div className="shot-bar">
				<span className="shot-dots">
					<i />
					<i />
					<i />
				</span>
				<span className="shot-url" title={page?.url}>
					<Icon name="lock" size="s" />
					<span className="ellipsis">{page?.url.replace(/^https?:\/\//, "") ?? (host || "页面截图")}</span>
				</span>
			</div>
			{shot ? (
				<button type="button" className="shot-img-btn" title={expanded ? "收起" : "展开完整截图"} onClick={() => setExpanded(!expanded)}>
					<img className="shot-img" src={shot} alt="页面截图" />
				</button>
			) : (
				page && (
					<div className="shot-page">
						<b className="shot-title ellipsis">{page.title || host}</b>
						{headings.map((h) => (
							<span key={h.name} className="shot-h ellipsis">
								{h.name}
							</span>
						))}
						{elements.length > 0 && (
							<div className="shot-els">
								{elements.map((el) => (
									<span key={el.name} className={`shot-el ${el.kind}`}>
										{el.kind === "field" && <Icon name="search" size="s" />}
										{el.kind === "check" && <i />}
										<span className="ellipsis">{el.name}</span>
									</span>
								))}
							</div>
						)}
						{fallback && <p className="shot-text">{fallback}</p>}
					</div>
				)
			)}
		</div>
	);
}

const EFFECT_BADGE: Record<NonNullable<BrowserStepDetails["effect"]>, { label: string; hint: string }> = {
	verified: { label: "已验证", hint: "已从页面确认效果（读回值 / 页面变化 / 已跳转）" },
	unverifiable: { label: "未验证", hint: "操作已发出，但页面没有可观察的变化" },
	failed: { label: "未通过", hint: "读回的结果与预期不一致，或操作被取消" },
};

function FillSummary({ fill }: { fill: FormFillSummary }) {
	const ok = fill.fields.filter((f) => f.verified).length;
	return (
		<div className="op-fill">
			<div className="op-fill-head">
				<Icon name="listchecks" size="s" />
				<b>已填写表单</b>
				<span className="meta">
					{ok}/{fill.fields.length} 项已读回校验 · 未提交
				</span>
			</div>
			{fill.fields.map((f) => (
				<div key={f.ref} className={`op-fill-row${f.verified ? "" : " bad"}`} title={f.error}>
					<span className="k ellipsis">{f.label || f.ref}</span>
					<span className="v ellipsis">{f.value || "（空）"}</span>
					<span className="ok">{f.verified ? <Icon name="check" /> : <Icon name="x" />}</span>
				</div>
			))}
		</div>
	);
}

async function showTab(url: string) {
	const tab = (await chrome.tabs.query({})).find((t) => t.url === url);
	if (tab?.id === undefined) return void chrome.tabs.create({ url });
	await chrome.tabs.update(tab.id, { active: true });
	await chrome.windows.update(tab.windowId, { focused: true });
}

/** Finished runs longer than this show only their last steps until expanded. */
const OP_STEPS_FOLD = 5;
const OP_STEPS_TAIL = 3;

function BrowserRun({ calls, state, confirmation }: { calls: ToolCall[]; state: ToolState; confirmation?: PendingConfirmation }) {
	const { ask } = useShell();
	const [showAll, setShowAll] = useState(false);
	let page: PageInfo | undefined;
	let shot: string | undefined;
	let fill: FormFillSummary | undefined;
	let total = 0;
	for (const call of calls) {
		const result = state.results.get(call.id);
		total += result?.durationMs ?? 0;
		if (!result || result.isError) continue;
		const details = result.details as BrowserStepDetails | undefined;
		if (details?.card?.kind === "image") shot = details.card.src;
		else page = parsePage(resultText(result)) ?? page;
		if (details?.fill) fill = details.fill;
	}
	const firstUrl = calls.map((c) => c.arguments.url).find((u): u is string => typeof u === "string");
	const url = page?.url ?? firstUrl ?? "";
	const host = url ? hostOf(url) : "";
	const busy = calls.some((c) => isRunning(c, state));
	const errors = calls.filter((c) => state.results.get(c.id)?.isError).length;
	const folded = !busy && !showAll && calls.length > OP_STEPS_FOLD;
	const shown = folded ? calls.slice(-OP_STEPS_TAIL) : calls;
	const preview = page || shot;
	return (
		<div className={`card op-card${busy ? " running" : ""}`}>
			<div className="card-head op-head">
				{host ? (
					<ToolIcon tool={{ domain: host, icon: host[0].toUpperCase(), color: siteColor(url), site: host }} />
				) : (
					<span className="site-sm op-ico">
						<Icon name="pointer" size="s" />
					</span>
				)}
				<div className="grow">
					<b>
						{busy ? "正在操作浏览器" : "浏览器操作"}
						{host && <span className="op-host">{host}</span>}
					</b>
					<div className="meta" title="在 AI 专用标签页中执行，提交表单和不可撤销的操作会先请你确认">
						{calls.length} 步{errors ? ` · ${errors} 步失败` : ""}
						{total > 0 && !busy ? ` · ${formatMs(total)}` : ""} · AI 专用标签页
					</div>
				</div>
				{(page || (!busy && host && calls.length >= 2)) && (
					<div className="acts">
						{!busy && host && calls.length >= 2 && (
							<button
								type="button"
								className="btn ghost sm"
								title="让 AI 把这次在网页上的做法总结成网站工具，以后直接调用"
								onClick={() => ask(`把刚才在 ${host} 上的操作存成网站工具，下次直接用`)}
							>
								<Icon name="zap" size="s" />
								存为网站工具
							</button>
						)}
						{page && (
							<button type="button" className="btn ghost sm" onClick={() => void showTab(url)}>
								<Icon name="ext" size="s" />
								查看标签页
							</button>
						)}
					</div>
				)}
			</div>
			<div className={`card-body op-body${preview && calls.length > OP_STEPS_TAIL ? " side" : ""}`}>
				<div className="op-main">
					<ol className="op-steps">
						{folded && (
							<li className="op op-fold">
								<button type="button" onClick={() => setShowAll(true)}>
									<span className="st">
										<Icon name="chevu" />
									</span>
									前面还有 {calls.length - shown.length} 步
								</button>
							</li>
						)}
						{shown.map((call) => {
							const result = state.results.get(call.id);
							const running = isRunning(call, state);
							const details = result && !result.isError ? (result.details as BrowserStepDetails | undefined) : undefined;
							const label = details?.step ?? describeToolCall(call.name, call.arguments);
							const badge = details?.effect && EFFECT_BADGE[details.effect];
							return (
								<li key={call.id} className={`op${result?.isError ? " error" : ""}${running ? " running" : ""}`}>
									<span className={`st ${running ? "wait" : result?.isError ? "err" : "done"}`}>
										{running ? <span className="spinner" /> : <Icon name={result?.isError ? "x" : "check"} />}
									</span>
									<span className="grow" title={result?.isError ? resultText(result).slice(0, 300) : label}>
										{running && confirmation ? <b>等待确认：{label}</b> : label}
										{result?.isError && <small className="op-err">{resultText(result).slice(0, 160)}</small>}
									</span>
									{badge && (
										<span className={`op-effect ${details?.effect}`} title={badge.hint}>
											{badge.label}
										</span>
									)}
									{result?.durationMs !== undefined && <span className="meta">{formatMs(result.durationMs)}</span>}
								</li>
							);
						})}
					</ol>
					{fill && <FillSummary fill={fill} />}
				</div>
				{preview && <PagePreview page={page} shot={shot} host={host} />}
			</div>
			{confirmation && <ConfirmBar confirmation={confirmation} />}
		</div>
	);
}

function UserTurn({ message }: { message: AgentMessage }) {
	const { toast } = useShell();
	const { text, references, images } = userTextOf(message);
	return (
		<div
			className="u"
			onContextMenu={(e) => text && addMenuSection(e, { fallback: true, items: [{ label: "复制这条消息", icon: <Icon name="copy" size="s" />, run: () => copyText(text, toast) }] })}
		>
			<div className="bubble">
				{references.map((r, i) => (
					<span key={i} className="mention" title={r.context.slice(0, 200)}>
						<Icon name={isToolReference(r) ? "zap" : "at"} size="s" />
						{r.label}
					</span>
				))}
				{references.length > 0 && " "}
				<span className="bubble-text">{text}</span>
			</div>
			{images.length > 0 && (
				<div className="u-images">
					{images.map((img, i) => (
						<img key={i} src={`data:${img.mimeType};base64,${img.data}`} alt="附图" />
					))}
				</div>
			)}
		</div>
	);
}

/** Within this distance of the bottom the thread counts as "at the latest" and follows new content again. */
const NEAR_BOTTOM = 48;

/**
 * Keeps the nearest scroll container pinned to the bottom while content grows — new tokens, tool steps, but also cards
 * and images that finish loading later (a ResizeObserver, not just React updates). Any upward scroll by the user
 * releases it; scrolling back near the bottom, sending a message or opening a conversation pins it again.
 * Returns whether the user is away from the latest content, and a way back.
 */
function useAutoScroll(sentinel: RefObject<HTMLElement | null>, messages: AgentMessage[], streaming: AgentMessage | undefined, conversationId: string) {
	const stick = useRef(true);
	const scroller = useRef<HTMLElement>(undefined);
	const [away, setAway] = useState(false);

	const toBottom = useCallback((smooth = false) => {
		const box = scroller.current;
		if (!box) return;
		box.scrollTo({ top: box.scrollHeight, behavior: smooth ? "smooth" : "instant" });
	}, []);

	// A layout effect (declared before the others) so the scroller is known when they first run.
	useLayoutEffect(() => {
		const end = sentinel.current;
		let el = end?.parentElement ?? null;
		while (el && !/auto|scroll/.test(getComputedStyle(el).overflowY)) el = el.parentElement;
		const box = el ?? (document.scrollingElement as HTMLElement);
		scroller.current = box;
		const target: EventTarget = el ?? window;
		let lastTop = box.scrollTop;
		const release = () => {
			if (box.scrollHeight - box.clientHeight <= NEAR_BOTTOM) return;
			stick.current = false;
			setAway(true);
		};
		const onScroll = () => {
			const distance = box.scrollHeight - box.scrollTop - box.clientHeight;
			if (distance <= NEAR_BOTTOM) {
				stick.current = true;
				setAway(false);
			} else if (box.scrollTop < lastTop - 1) release();
			lastTop = box.scrollTop;
		};
		// Wheel / touch / keys mean the user is reading: release before the next token can pull the view down.
		const onWheel = (e: Event) => {
			if ((e as WheelEvent).deltaY < 0) release();
		};
		const onKey = (e: Event) => {
			if (["PageUp", "ArrowUp", "Home"].includes((e as KeyboardEvent).key)) release();
		};
		target.addEventListener("scroll", onScroll, { passive: true });
		box.addEventListener("wheel", onWheel, { passive: true });
		box.addEventListener("touchmove", release, { passive: true });
		box.addEventListener("keydown", onKey);
		// Content that grows on its own (cards loading data, images, expanding steps) keeps the view at the bottom.
		const content = end?.parentElement;
		const observer = new ResizeObserver(() => {
			if (stick.current) box.scrollTop = box.scrollHeight;
		});
		if (content) observer.observe(content);
		return () => {
			target.removeEventListener("scroll", onScroll);
			box.removeEventListener("wheel", onWheel);
			box.removeEventListener("touchmove", release);
			box.removeEventListener("keydown", onKey);
			observer.disconnect();
		};
	}, [sentinel]);

	// Opening or starting a conversation always lands on its latest message.
	useLayoutEffect(() => {
		stick.current = true;
		setAway(false);
		toBottom();
	}, [conversationId, toBottom]);

	useLayoutEffect(() => {
		const box = scroller.current;
		if (!box) return;
		if (messages[messages.length - 1]?.role === "user") {
			stick.current = true;
			setAway(false);
		}
		if (stick.current) box.scrollTop = box.scrollHeight;
	}, [messages, streaming]);

	return {
		away,
		jump: () => {
			stick.current = true;
			setAway(false);
			toBottom(true);
		},
	};
}

/** The conversation: user bubbles, answers with steps and cards, browser operation cards, inline confirmations. */
export function ThreadLog() {
	const { thread, siteTools, toast, references, setReferences } = useShell();
	const sentinel = useRef<HTMLDivElement>(null);
	const follow = useAutoScroll(sentinel, thread.messages, thread.streaming, thread.conversationId);

	const results = new Map<string, ToolResultMessage>();
	for (const m of thread.messages) if (m.role === "toolResult") results.set(m.toolCallId, m);
	const state: ToolState = { results, pending: thread.pendingToolCalls, busy: thread.busy };
	const turns = buildTurns(thread.streaming ? [...thread.messages, thread.streaming] : thread.messages);

	// Show the confirmation next to the running tool that asked for it (the last running one in the latest answer).
	const { confirmation } = thread;
	let confirmAt: Part | undefined;
	let confirmCallId: string | undefined;
	const lastTurn = turns[turns.length - 1];
	if (confirmation && lastTurn?.kind === "assistant") {
		confirmAt = lastTurn.parts.findLast((p) => (p.kind === "process" || p.kind === "browser") && p.calls.some((c) => isRunning(c, state)));
		if (confirmAt?.kind === "process") confirmCallId = confirmAt.calls.findLast((c) => isRunning(c, state))?.id;
	}
	const lastIsAssistant = lastTurn?.kind === "assistant";

	return (
		<>
			{turns.map((turn) => {
				switch (turn.kind) {
					case "user":
						return <UserTurn key={turn.key} message={turn.message} />;
					case "card":
						return <CardView key={turn.key} card={turn.card} variant="chat" />;
					case "event":
						return (
							<div key={turn.key} className="event">
								<Icon name="pointer" size="s" />
								{turn.text}
							</div>
						);
					case "assistant": {
						const live = turn === lastTurn && thread.busy;
						const lastText = turn.parts.findLastIndex((p) => p.kind === "text");
						const answer = turn.parts.flatMap((p) => (p.kind === "text" ? [p.text] : [])).join("\n\n");
						return (
							<div
								key={turn.key}
								className={`a${live ? " live" : ""}`}
								// On the answer's text (cards inside it bring their own menu first).
								onContextMenu={(e) =>
									answer &&
									!live &&
									addMenuSection(e, {
										fallback: true,
										items: [
											{ label: "复制回答", icon: <Icon name="copy" size="s" />, run: () => copyText(answer, toast) },
											{
												label: "引用到输入框",
												icon: <Icon name="quote" size="s" />,
												run: () => {
													setReferences([...references.filter((r) => r.id !== turn.key), { id: turn.key, label: `回答：${answer.replace(/\s+/g, " ").slice(0, 16)}`, context: `之前的回答：\n${answer}` }]);
													toast("已引用到输入框");
												},
											},
										],
									})
								}
							>
								{turn.parts.map((part, i) => {
									switch (part.kind) {
										case "text":
											return <Markdown key={i} text={part.text} className={live && thread.streaming && i === lastText ? "streaming" : undefined} />;
										case "thinking":
											return <Thinking key={i} text={part.text} active={live && !!thread.streaming && i === turn.parts.length - 1} />;
										case "process":
											return (
												<Process
													key={part.calls[0]?.id || i}
													calls={part.calls}
													state={state}
													siteTools={siteTools}
													confirmation={confirmAt === part ? confirmation : undefined}
													confirmCallId={confirmAt === part ? confirmCallId : undefined}
												/>
											);
										case "browser":
											return <BrowserRun key={part.calls[0].id || i} calls={part.calls} state={state} confirmation={confirmAt === part ? confirmation : undefined} />;
										case "status":
											return part.message.stopReason === "error" ? (
												<div key={i} className="chat-error">
													<Icon name="x" size="s" />
													<span>{part.message.errorMessage}</span>
												</div>
											) : (
												<div key={i} className="a-stopped">
													<Icon name="stop" size="s" />
													{part.message.stopReason === "length" ? "回复未完整取回，内容可能被截断" : "已停止生成"}
												</div>
											);
									}
								})}
								{live && !thread.streaming && thread.pendingToolCalls.size === 0 && <Typing />}
								{!live && answer && <AnswerActions text={answer} />}
							</div>
						);
					}
				}
			})}
			{thread.busy && !lastIsAssistant && (
				<div className="a">
					<Typing />
				</div>
			)}
			{thread.queued.map((q) => (
				<div key={q.id} className="u queued">
					<div className="bubble">
						<span className="bubble-text">{q.text}</span>
					</div>
					<div className="queued-meta">
						<Icon name={q.mode === "steer" ? "zap" : "clock"} size="s" />
						{q.mode === "steer" ? "插话 · AI 做完当前这一步就会看到" : "排队 · 等这次回答完再发送"}
						<button type="button" className="queued-x" title="撤回（输入框为空时按 ↑ 取回编辑）" aria-label="撤回" onClick={() => thread.unqueue(q.id)}>
							撤回
						</button>
					</div>
				</div>
			))}
			{confirmation && !confirmAt && (
				<div className="card confirm-card">
					<ConfirmBar confirmation={confirmation} />
				</div>
			)}
			{thread.error && (
				<div className="chat-error">
					<Icon name="x" size="s" />
					<span>{thread.error}</span>
				</div>
			)}
			{follow.away && (
				<div className="jump-wrap">
					<button type="button" className="jump-latest" onClick={follow.jump}>
						<Icon name="chevd" size="s" />
						{thread.busy ? "回到最新 · 生成中" : "回到最新"}
					</button>
				</div>
			)}
			<div ref={sentinel} className="chat-end" />
		</>
	);
}

function Typing() {
	return (
		<div className="typing" role="status" aria-label="正在思考中">
			<span className="typing-dots">
				<span />
				<span />
				<span />
			</span>
			<span className="typing-text shimmer">正在思考中</span>
		</div>
	);
}

/**
 * The model's reasoning: collapsed by default. While it streams the summary reads "正在思考中" (shimmering) with the
 * latest line peeking underneath; afterwards it shows how long the model thought (when measured in this session).
 */
function Thinking({ text, active }: { text: string; active: boolean }) {
	const [open, setOpen] = useState(false);
	const started = useRef<number | undefined>(undefined);
	const [seconds, setSeconds] = useState<number>();
	useEffect(() => {
		if (active) started.current ??= Date.now();
		else if (started.current !== undefined) {
			setSeconds(Math.max(1, Math.round((Date.now() - started.current) / 1000)));
			started.current = undefined;
		}
	}, [active]);
	const peek = active && !open ? text.trim().split("\n").filter((l) => l.trim()).at(-1) : undefined;
	return (
		<div className={`thinking${active ? " active" : ""}`}>
			<details onToggle={(e) => setOpen(e.currentTarget.open)}>
				<summary>
					{active ? <span className="think-orb" aria-hidden /> : <Icon name="sparkles" size="s" />}
					<span className={active ? "shimmer" : undefined}>{active ? "正在思考中" : seconds ? `已思考 ${seconds} 秒` : "思考过程"}</span>
					<Icon name="chevd" size="s" className="think-chev" />
				</summary>
				<div className="think-body">
					<Markdown text={text} />
				</div>
			</details>
			{peek && <div className="think-peek ellipsis">{peek.replace(/[#*`>_]/g, "")}</div>}
		</div>
	);
}

/** Under a finished answer: copy its text, or download it as a Markdown file. */
function AnswerActions({ text }: { text: string }) {
	const [copied, setCopied] = useState(false);
	const download = () => {
		const title = text.match(/^#{1,3}\s+(.+)$/m)?.[1] ?? text.replace(/[#*>`\s]+/g, " ").trim().slice(0, 20);
		const name = fileName(title || "回答", "md");
		downloadBlob(fileBlob(text, "md", title), name);
	};
	return (
		<div className="a-actions">
			<button
				type="button"
				className="ib sm"
				title={copied ? "已复制" : "复制回答"}
				aria-label="复制回答"
				onClick={() => {
					void navigator.clipboard.writeText(text).then(() => {
						setCopied(true);
						setTimeout(() => setCopied(false), 1500);
					});
				}}
			>
				<Icon name={copied ? "check" : "copy"} size="s" />
			</button>
			<button type="button" className="ib sm" title="下载为 Markdown 文件" aria-label="下载为 Markdown 文件" onClick={download}>
				<Icon name="download" size="s" />
			</button>
		</div>
	);
}

