// Agent tools for the web: one tool per enabled website tool, plus browser_* tools that operate
// pages through the page bridge (accessibility snapshot + [ref=eN] interaction, form filling,
// coordinate clicks, Set-of-Mark screenshots), and the photopea_* session tools.
// Every page action reports whether its effect was verified (navigated, DOM changed, value read
// back) or unverifiable, so the model re-observes instead of repeating side-effecting actions.
import type { AgentTool, AgentToolResult } from "@earendil-works/pi-agent-core";
import { arr, bool, int, num, obj, oneOf, opt, str, union } from "./schema";
import { type ActionResult, type ActionTarget, AGENT_TAB_GROUP, BrowserDriver, type FillResult, type FormField, type FormSchema, type Screenshot, type Snapshot } from "../browserOps";
import type { CardSpec } from "../cards";
import { loadSettings } from "../settings";
import { blobToDataUrl, type PhotopeaRequest, runSiteTool } from "../sitetools/run";
import { learnedTool } from "../sitetools/learn";
import { agentToolName, listSiteTools, saveCustomTool } from "../sitetools/store";
import type { SiteTool, SiteToolParam } from "../sitetools/types";
import { type PhotopeaSession, photopeaTools } from "./photopeaTools";

export interface ConfirmOptions {
	/** Keep the user on the current web tab instead of switching back to the TokenyTab conversation tab. */
	stayOnPage?: boolean;
	/** Receives the programmatic resolver so external triggers (e.g. in-page "已完成，继续" pill) can answer and clear the bar. */
	onReady?: (answer: (ok: boolean) => void) => void;
}

export interface WebToolHost {
	confirm(message: string, options?: ConfirmOptions): Promise<boolean>;
	siteTools: SiteTool[];
	photopea?: (req: PhotopeaRequest) => Promise<Blob>;
	/** A visible, multi-step Photopea editor (photopea_* tools); provided by pages that mount it. */
	photopeaSession?: PhotopeaSession;
	lastImage?: () => Blob | undefined;
	/**
	 * The live conversation's run; throwaway tool lists (label lookups) have none. `id` tags the in-page agent status
	 * pill: its 停止 calls `abort`, its 回到对话 calls `returnToChat` (only pages living in a tab provide it).
	 */
	run?: { id: string; abort: () => void; returnToChat?: () => void };
	/** Called when a page session begins (navigate / use_tab / snapshot / interactive site tool) to unlock full browser tools. */
	onBrowserActivity?: () => void;
}

/** A form fill as the operation card shows it: field → value read back, verified or not. */
export interface FormFillSummary {
	url: string;
	title: string;
	fields: FillResult[];
}

/** UI payload of browser_* results: the step's friendly label, its verified effect and form fills. */
export interface BrowserStepDetails {
	card?: CardSpec;
	step?: string;
	effect?: "verified" | "unverifiable" | "failed";
	fill?: FormFillSummary;
}

type Details = BrowserStepDetails;

const SNAPSHOT_CHARS = 12000;

/** Identifies this page's agent overlays; the page's 停止 / 回到对话 buttons report `${PAGE}/${run id}` back. */
const PAGE = crypto.randomUUID();
/** Live runs of this page by conversation id: several conversations can work at once. */
const runs = new Map<string, { abort: () => void; returnToChat?: () => void; driver: BrowserDriver; resume?: () => void }>();
let listeningForStop = false;

/** The run ended: take the agent cursor and status pill off the pages it operated, and switch back to the origin tab. */
export function endBrowserRuns(runId: string, finished = false, returnToOrigin = finished): void {
	runs.get(runId)?.driver.endRun(finished, returnToOrigin);
}

/** The conversation was let go: forget its run. */
export function forgetBrowserRun(runId: string): void {
	runs.delete(runId);
}

function listenForStop(): void {
	if (listeningForStop || !chrome.runtime?.onMessage) return;
	listeningForStop = true;
	chrome.runtime.onMessage.addListener((msg: { type?: string; owner?: string }) => {
		if (!msg?.owner?.startsWith(`${PAGE}/`)) return;
		const run = runs.get(msg.owner.slice(PAGE.length + 1));
		if (!run) return;
		if (msg.type === "tokenytab:agent-stop") {
			run.abort();
			run.driver.endRun();
		} else if (msg.type === "tokenytab:agent-return") {
			run.returnToChat?.();
		} else if (msg.type === "tokenytab:agent-resume") {
			const fn = run.resume;
			run.resume = undefined;
			fn?.();
		}
	});
}

function paramSchema(p: SiteToolParam) {
	const options = { description: p.default ? `${p.description}（默认 ${p.default}）` : p.description };
	const base = p.enum?.length ? oneOf(p.enum as [string, ...string[]], options) : str(options);
	return p.required ? base : opt(base);
}

function siteAgentTool(tool: SiteTool, host: WebToolHost, driver: BrowserDriver): AgentTool<Record<string, unknown>, Details> {
	const params = Object.fromEntries(tool.params.map((p) => [p.name, paramSchema(p)]));
	// Builtins return their own result; only page-opening tools leave the agent a tab to work in.
	const follow = tool.mode === "app" || (tool.kind === "act" && tool.mode !== "builtin") ? " 打开后用 browser_* 工具在页面中操作。" : "";
	return {
		name: agentToolName(tool),
		label: `${tool.site} · ${tool.action}`,
		description: `【${tool.site}】${tool.description}${tool.login ? "（使用用户已登录的账号）" : ""}${follow}`,
		parameters: obj(params),
		execute: async (_id, rawArgs, signal): Promise<AgentToolResult<Details>> => {
			// The schema is built at runtime from the tool's params, so its static type is unknown; pi has validated it as an object.
			const args = rawArgs as Record<string, unknown>;
			// Builtins ask with their own, more specific prompt (e.g. the skill's name and description).
			if (tool.confirm && tool.mode !== "builtin" && !(await host.confirm(`允许 TokenyTab 使用「${tool.site} · ${tool.action}」？\n${JSON.stringify(args)}`))) {
				return { content: [{ type: "text", text: "用户拒绝了这次操作。" }], details: {} };
			}
			const result = await runSiteTool(tool, args, {
				signal,
				confirm: host.confirm,
				lastImage: host.lastImage,
				photopea: host.photopea,
				openForAgent: async (url) => {
					host.onBrowserActivity?.();
					const snap = await driver.navigate(url, { active: true });
					return { tabId: snap.tabId, snapshot: snap.snapshot, title: snap.title };
				},
			});
			// Covers (videos, notes, products…) render as a grid the user sees directly; the model is told so it won't re-list them.
			const covered = result.items.length > 0 && result.items.filter((i) => i.image).length * 2 >= result.items.length;
			const layout = tool.display && covered ? tool.display : undefined;
			const card: CardSpec | undefined = result.media?.length
				? { kind: "gen", site: tool.site, prompt: String(args.prompt ?? ""), url: result.url, media: result.media }
				: result.image
				? { kind: "image", src: result.image.src, title: result.title, download: result.image.download }
				: result.items.length || tool.mode !== "app"
					? { kind: "web", toolId: tool.id, title: result.title, url: result.url, items: result.items, excerpt: result.items.length ? undefined : result.text.slice(0, 400), durationMs: result.durationMs, layout }
					: undefined;
			const note = layout ? "\n\n（这些结果已以带封面的宫格卡片展示给用户，回答里不要再逐条罗列，只做推荐、点评或总结。）" : "";
			return { content: [{ type: "text", text: result.text + note }], details: { card } };
		},
	};
}

function snapText(s: Snapshot & { navigated?: unknown }): string {
	const head = `页面：${s.title} ${s.url}${s.navigated ? "（已跳转）" : ""}`;
	const body = s.snapshot.length > SNAPSHOT_CHARS ? `${s.snapshot.slice(0, SNAPSHOT_CHARS)}\n…（已截断，可用 browser_extract_text 读取正文）` : s.snapshot;
	return `${head}\n${body}`;
}

const text = (t: string, details: Details = {}): AgentToolResult<Details> => ({ content: [{ type: "text", text: t }], details });

const UNVERIFIED =
	"效果：未能验证——事件已投递，但页面没有可观察的变化（没有跳转、DOM 未变化）。请用 browser_snapshot 或 browser_screenshot 确认实际效果，不要仅为补取结果而重复执行有副作用的操作。";

/** Cua-style effect verification: say what was observed, never claim an unobserved effect. */
function verifyEffect(r: ActionResult): { effect: NonNullable<Details["effect"]>; line: string } {
	if (r.openedTabId !== undefined) return { effect: "verified", line: `效果：已验证（点击打开了新标签页 #${r.openedTabId}，已自动切换并读取新页面快照；如需切回原页可用 browser_tabs / browser_use_tab）` };
	if (r.navigated || r.effect?.urlChanged) return { effect: "verified", line: "效果：已验证（页面已跳转，下面是新页面的快照）" };
	if (r.verified === true) return { effect: "verified", line: `效果：已验证（从页面读回：${r.value || "（空）"}）` };
	if (r.verified === false) return { effect: "failed", line: `效果：读回的值与预期不一致（页面当前为：${r.value || "（空）"}），可能有格式限制或被脚本改写；请检查快照后再决定是否修改，不要盲目重试。` };
	if (r.effect && r.effect.mutations > 0) return { effect: "verified", line: `效果：已验证（页面有 ${r.effect.mutations} 处 DOM 变化，见下方增量快照）` };
	return { effect: "unverifiable", line: UNVERIFIED };
}

function actionResult(step: string, r: ActionResult): AgentToolResult<Details> {
	const { effect, line } = verifyEffect(r);
	return text(`${snapText(r)}\n\n${step}。${line}`, { step, effect });
}

const KIND_LABELS: Record<string, string> = {
	text: "文本框",
	email: "邮箱",
	tel: "电话",
	url: "网址",
	number: "数字",
	password: "密码",
	search: "搜索框",
	date: "日期",
	time: "时间",
	"datetime-local": "日期时间",
	month: "月份",
	week: "周",
	color: "颜色",
	range: "滑块",
	textarea: "多行文本",
	select: "下拉框",
	multiselect: "多选列表",
	checkbox: "复选框",
	"checkbox-aria": "复选框",
	radio: "单选",
	"radio-aria": "单选",
	richtext: "富文本",
	combobox: "自定义下拉",
	file: "文件",
};

function fieldLine(f: FormField): string {
	const parts = [`- ${f.ref} ${KIND_LABELS[f.kind] ?? f.kind}「${f.label || "（无标签）"}」`];
	if (f.name) parts.push(`name=${f.name}`);
	if (f.group) parts.push(`分组「${f.group}」`);
	if (f.required) parts.push("必填");
	if (f.disabled) parts.push("已禁用");
	if (f.readonly) parts.push("只读");
	if (f.placeholder && f.placeholder !== f.label) parts.push(`提示「${f.placeholder}」`);
	if (f.min || f.max) parts.push(`范围 ${f.min ?? ""}~${f.max ?? ""}`);
	if (f.maxLength) parts.push(`最长 ${f.maxLength}`);
	if (f.pattern) parts.push(`格式 /${f.pattern}/`);
	if (f.checked !== undefined) parts.push(f.checked ? "已勾选" : "未勾选");
	else if (f.value) parts.push(`当前：${f.value.slice(0, 80)}`);
	else if (f.kind !== "file") parts.push("当前：空");
	if (f.options?.length) {
		const opts = f.options.slice(0, 30).map((o) => {
			const label = o.label || o.value;
			const value = o.value && o.value !== label ? `=${o.value}` : "";
			return `${o.ref ? `${o.ref} ` : ""}${label}${value}${o.selected || o.checked ? "✓" : ""}${o.disabled ? "（不可选）" : ""}`;
		});
		parts.push(`选项：${opts.join(" | ")}${f.options.length > 30 ? ` …共 ${f.options.length} 项` : ""}`);
	}
	return parts.join(" ");
}

function formText(s: FormSchema): string {
	if (!s.fields.length) return `页面：${s.title} ${s.url}\n没有找到可填写的表单字段（可能在 iframe 里，或是尚未展开的自定义控件）；可用 browser_snapshot 查看页面。`;
	const lines = [`页面：${s.title} ${s.url}`, `共 ${s.fields.length} 个字段${s.forms.length > 1 ? `，分属 ${s.forms.length} 个表单` : ""}${s.truncated ? "（只列出前 150 个）" : ""}：`];
	for (const [i, form] of s.forms.entries()) {
		const fields = s.fields.filter((f) => f.form === i);
		if (s.forms.length > 1) lines.push(`表单 ${i + 1} ${form.ref}${form.name ? `「${form.name}」` : ""}${form.action ? ` action=${form.action}` : ""}`);
		lines.push(...fields.map(fieldLine));
		if (form.submits.length) lines.push(`  提交按钮：${form.submits.map((b) => `${b.ref}「${b.label}」`).join("、")}`);
	}
	const loose = s.fields.filter((f) => f.form === undefined);
	if (loose.length) {
		if (s.forms.length) lines.push("表单外的字段：");
		lines.push(...loose.map(fieldLine));
	}
	lines.push(
		"",
		"用 browser_fill_form 一次填写多个字段：value 写文本；下拉框/单选写选项文字或值（单选用整组的 ref）；复选框写 true/false；日期写 YYYY-MM-DD。需要用户本人的信息时先调用 get_form_profile，资料里没有的不要编造，问用户。",
	);
	return lines.join("\n");
}

function fillLines(fields: FillResult[]): string {
	return fields
		.slice(0, 20)
		.map((f) => `· ${f.label || f.ref}：${f.value || "（空）"}${f.verified ? "" : `（未验证${f.error ? `：${f.error}` : ""}）`}`)
		.join("\n");
}

/**
 * Captured at device pixels; scaled to CSS pixels (1:1 for browser_click_at) and compressed to JPEG
 * so multi-step screenshots stay ~85% smaller in both LLM tokens and IndexedDB storage.
 */
async function cssPixelShot(shot: Screenshot): Promise<{ data: string; dataUrl: string; mimeType: "image/jpeg" | "image/png"; width?: number; height?: number }> {
	const vp = shot.viewport;
	if (typeof OffscreenCanvas === "undefined") return { data: shot.data, dataUrl: shot.dataUrl, mimeType: "image/png", width: vp?.width, height: vp?.height };
	const bitmap = await createImageBitmap(await (await fetch(shot.dataUrl)).blob());
	const width = vp?.width ?? bitmap.width;
	const height = vp?.height ?? bitmap.height;
	const canvas = new OffscreenCanvas(width, height);
	canvas.getContext("2d")?.drawImage(bitmap, 0, 0, width, height);
	bitmap.close();
	const dataUrl = await blobToDataUrl(await canvas.convertToBlob({ type: "image/jpeg", quality: 0.82 }));
	return { data: dataUrl.split(",")[1], dataUrl, mimeType: "image/jpeg", width, height };
}

/** Clicking these is often irreversible: always ask first. */
const IRREVERSIBLE = /删除|支付|付款|购买|下单|转账|注销|退订|delete|\bpay\b|purchase|buy now|place order|checkout|transfer/i;
const SUBMIT_WORDS = /提交|submit|发送|send|注册|sign ?up|register|申请|预约|发布|publish|确认|confirm|保存|save/i;

function browserTools(host: WebToolHost, driver: BrowserDriver): AgentTool<any, Details>[] {
	const ref = str({ description: "快照里的元素引用，如 e12" });
	/** The last browser_fill_form on a tab: submitting it needs the user's confirmation with these values. */
	let lastFill: { tabId: number | null; fields: FillResult[] } | undefined;

	/** Ask before submitting a filled form or clicking something irreversible; returns the refusal text when denied. */
	const guard = async (target: ActionTarget | null, enter = false): Promise<string | undefined> => {
		const fill = lastFill && lastFill.tabId === driver.currentTabId ? lastFill : undefined;
		const submitting = fill && (enter || target?.submit || (target?.role === "button" && SUBMIT_WORDS.test(target.name)));
		if (submitting) {
			const how = enter ? "按回车提交" : `点击「${target?.name}」`;
			if (!(await host.confirm(`提交表单？TokenyTab 将${how}，提交以下已填写的内容：\n${fillLines(fill.fields)}`))) {
				return "用户没有确认提交，表单未提交。请询问用户需要修改什么。";
			}
			lastFill = undefined;
			return undefined;
		}
		if (target && IRREVERSIBLE.test(target.name) && !(await host.confirm(`「${target.name}」可能是不可撤销的操作（付款、删除、下单等）。允许 TokenyTab 点击吗？`))) {
			return "用户拒绝了这次点击。";
		}
		return undefined;
	};

	const tools: AgentTool<any, Details>[] = [
		{
			name: "browser_navigate",
			label: "打开网页",
			description: "在 Agent 专用标签页中打开网址（不会覆盖用户正在看的页面），返回页面可访问性快照。快照中 [ref=eN] 可用于 browser_click / browser_type / browser_fill_form。",
			parameters: obj({ url: str() }),
			execute: async (_id, p: { url: string }) => {
				lastFill = undefined;
				host.onBrowserActivity?.();
				return text(snapText(await driver.navigate(p.url, { active: true })));
			},
		},
		{
			name: "browser_use_tab",
			label: "接管标签页",
			description: "让后续 browser_* 操作作用于指定的已打开标签页（id 来自 list_tabs），返回快照。",
			parameters: obj({ tabId: int() }),
			execute: async (_id, p: { tabId: number }) => {
				host.onBrowserActivity?.();
				return text(snapText(await driver.tabSwitch(p.tabId)));
			},
		},
		{
			name: "browser_snapshot",
			label: "读取页面",
			description: "获取当前操作页面的可访问性快照（元素角色、名称、[ref=eN]）。动作效果未验证时用它确认。",
			parameters: obj({ mode: opt(oneOf(["accessibility", "content"], { description: "content 模式偏重正文" })) }),
			execute: async (_id, p: { mode?: "accessibility" | "content" }) => {
				host.onBrowserActivity?.();
				return text(snapText(await driver.snapshot({ mode: p.mode })));
			},
		},
		{
			name: "browser_click",
			label: "点击",
			description: "点击页面元素（用快照里的 ref）。返回点击后的快照（未跳转时为增量快照）和效果验证结果。提交已填写的表单、付款/删除等操作会先请用户确认。",
			parameters: obj({ ref }),
			execute: async (_id, p: { ref: string }) => {
				const target = await driver.describeTarget({ ref: p.ref });
				const refused = await guard(target);
				if (refused) return text(refused, { step: `未点击「${target?.name ?? p.ref}」`, effect: "failed" });
				const r = await driver.click({ ref: p.ref });
				return actionResult(`点击「${r.target?.name ?? target?.name ?? p.ref}」`, r);
			},
		},
		{
			name: "browser_click_at",
			label: "坐标点击",
			description:
				"按视口 CSS 像素坐标点击（x 向右、y 向下，原点在页面可见区域左上角）。用于 canvas、图形编辑器等快照里没有 ref 的元素；有 ref 时优先用 browser_click。坐标可直接从 browser_screenshot 的截图上读取（截图已缩放到 CSS 像素）。",
			parameters: obj({ x: num(), y: num(), double: opt(bool({ description: "双击" })) }),
			execute: async (_id, p: { x: number; y: number; double?: boolean }) => {
				const target = await driver.describeTarget({ x: p.x, y: p.y });
				const refused = await guard(target);
				if (refused) return text(refused, { step: `未点击 (${p.x}, ${p.y})`, effect: "failed" });
				const r = await driver.clickAt(p);
				const name = r.target?.name ? `「${r.target.name}」` : "";
				return actionResult(`${p.double ? "双击" : "点击"} (${Math.round(p.x)}, ${Math.round(p.y)})${name}`, r);
			},
		},
		{
			name: "browser_type",
			label: "输入",
			description: "在输入框中逐字输入文字（触发页面的键盘与输入事件，适合搜索框、自动补全）；submit=true 时随后按回车。填写多个表单字段请用 browser_fill_form。",
			parameters: obj({ ref, text: str(), submit: opt(bool()), clearFirst: opt(bool({ description: "先清空，默认 true" })) }),
			execute: async (_id, p: { ref: string; text: string; submit?: boolean; clearFirst?: boolean }) => {
				if (p.submit) {
					const refused = await guard(await driver.describeTarget({ ref: p.ref }), true);
					if (refused) return text(refused, { step: "未提交", effect: "failed" });
				}
				const r = await driver.type({ ref: p.ref, text: p.text, submit: p.submit, clearFirst: p.clearFirst ?? true });
				return actionResult(`输入「${r.target?.name ?? p.ref}」${p.submit ? "并回车" : ""}`, r);
			},
		},
		{
			name: "browser_press_key",
			label: "按键",
			description: "按下键盘按键，如 Enter、Escape、ArrowDown；可指定 ref 作为焦点元素。",
			parameters: obj({ key: str(), ref: opt(ref), modifiers: opt(arr(str(), { description: "Control / Shift / Alt / Meta" })) }),
			execute: async (_id, p: { key: string; ref?: string; modifiers?: string[] }) => {
				if (p.key === "Enter") {
					const refused = await guard(p.ref ? await driver.describeTarget({ ref: p.ref }) : null, true);
					if (refused) return text(refused, { step: "未提交", effect: "failed" });
				}
				return actionResult(`按键 ${[...(p.modifiers ?? []), p.key].join("+")}`, await driver.pressKey(p));
			},
		},
		{
			name: "browser_scroll",
			label: "滚动",
			description: "滚动页面或某个元素，加载更多内容。",
			parameters: obj({ direction: opt(oneOf(["up", "down", "left", "right"])), amount: opt(int({ description: "像素，默认一屏" })), ref: opt(ref) }),
			execute: async (_id, p: { direction?: "up" | "down" | "left" | "right"; amount?: number; ref?: string }) => text(snapText(await driver.scroll(p)), { step: "滚动页面" }),
		},
		{
			name: "browser_select",
			label: "选择",
			description: "在原生下拉框（select）中选择选项：value 写选项的值或显示文字。结果会读回校验。",
			parameters: obj({ ref, value: str() }),
			execute: async (_id, p: { ref: string; value: string }) => {
				const r = await driver.select(p);
				return actionResult(`选择「${r.target?.name ?? p.ref}」= ${r.value ?? p.value}`, r);
			},
		},
		{
			name: "browser_form_fields",
			label: "识别表单",
			description:
				"列出当前页面（或 ref 指定的表单/区域）的表单字段：标签、类型、name、必填、当前值、下拉/单选的选项和 ref、提交按钮。填表前先调用它，再用 browser_fill_form 按 ref 一次填写。",
			parameters: obj({ ref: opt(str({ description: "只看某个表单或区域（快照里的 ref）" })) }),
			execute: async (_id, p: { ref?: string }) => {
				const schema = await driver.formFields({ ref: p.ref });
				return text(formText(schema), { step: `识别表单 · ${schema.fields.length} 个字段` });
			},
		},
		{
			name: "browser_fill_form",
			label: "填写表单",
			description:
				"一次填写多个表单字段（兼容 React/Vue 等框架），逐项从页面读回校验并返回结果。只填写、不提交：需要提交时把填写摘要告诉用户，再用 browser_click 点提交按钮（会先请用户确认）。",
			parameters: obj({
				fields: arr(
					obj({
						ref: str({ description: "browser_form_fields 返回的字段 ref（单选用整组的 ref 或某个选项的 ref）" }),
						value: union([str(), bool(), arr(str())], { description: "文本；下拉/单选写选项文字或值；复选框 true/false；多选列表写数组" }),
					}),
					{ description: "要填写的字段" },
				),
			}),
			execute: async (_id, p: { fields: { ref: string; value: string | boolean | string[] }[] }) => {
				if (!p.fields.length) return text("没有要填写的字段。");
				const r = await driver.fillForm(p.fields);
				const ok = r.results.filter((f) => f.verified).length;
				lastFill = { tabId: driver.currentTabId, fields: r.results };
				const lines = r.results.map((f) => `${f.verified ? "✓" : "✗"} ${f.ref}「${f.label}」= ${f.value || "（空）"}${f.error ? `（${f.error}）` : ""}`);
				const next =
					ok === r.results.length
						? "全部字段已从页面读回校验。表单尚未提交：请把填写摘要告诉用户；用户要求提交时再用 browser_click 点击提交按钮（会先请用户确认）。"
						: "有字段未通过校验：请根据原因修正（必要时先 browser_form_fields 重新读取），或请用户手动处理。表单尚未提交。";
				return text(`页面：${r.title} ${r.url}\n已填写 ${ok}/${r.results.length} 个字段：\n${lines.join("\n")}\n\n${next}`, {
					step: `填写表单 · ${ok}/${r.results.length} 项已验证`,
					effect: ok === r.results.length ? "verified" : "failed",
					fill: { url: r.url, title: r.title, fields: r.results },
				});
			},
		},
		{
			name: "get_form_profile",
			label: "读取表单资料",
			description: "读取用户在设置里保存的「表单资料」（姓名、邮箱、电话、地址、公司等），仅在替用户填写网页表单时调用。",
			parameters: obj({}),
			execute: async () => {
				const profile = (await loadSettings()).formProfile.trim();
				return text(
					profile
						? `用户的表单资料（只用于当前要填写的表单）：\n${profile}`
						: "用户还没有填写表单资料（设置 → 个人与偏好 → 表单资料）。缺少的信息请直接问用户，不要编造。",
					{ step: "读取表单资料" },
				);
			},
		},
		{
			name: "browser_extract_text",
			label: "提取文字",
			description: "提取当前页面（或某个元素）的纯文本。",
			parameters: obj({ ref: opt(ref) }),
			execute: async (_id, p: { ref?: string }) => text((await driver.extractText({ ref: p.ref })).slice(0, 15000)),
		},
		{
			name: "browser_screenshot",
			label: "截图",
			description:
				"截取 Agent 正在操作的页面（会切换到该标签页）。marks=true（默认）时用 Set-of-Mark 编号框标出可见的可交互元素，框上的编号就是 ref；截图按 CSS 像素输出，坐标可直接用于 browser_click_at。仅在快照无法说明问题（画布、图片、布局）时使用。",
			parameters: obj({ marks: opt(bool({ description: "画出元素编号框，默认 true" })) }),
			execute: async (_id, p: { marks?: boolean }) => {
				const marked = p.marks ?? true;
				const raw = await driver.screenshot({ marks: marked });
				const shot = await cssPixelShot(raw);
				const size = shot.width ? `${shot.width}×${shot.height} CSS 像素` : "原始像素";
				const legend = raw.marks?.length
					? `\n编号框标出了 ${raw.marks.length} 个可交互元素（ref 角色「名称」@中心坐标）：\n${raw.marks
							.slice(0, 80)
							.map((m) => `${m.ref} ${m.role}「${m.name}」@${m.x},${m.y}`)
							.join("\n")}`
					: "";
				return {
					content: [
						{ type: "text", text: `页面截图（${size}）。${legend}` },
						{ type: "image", data: shot.data, mimeType: shot.mimeType },
					],
					details: {
						card: {
							kind: "image",
							src: shot.dataUrl,
							title: marked ? "页面截图（元素编号）" : "页面截图",
							download: shot.mimeType === "image/jpeg" ? "screenshot.jpg" : "screenshot.png",
						},
						step: marked ? "截图 · 标注元素" : "截图",
					},
				};
			},
		},
		{
			name: "browser_hover",
			label: "悬停",
			description: "将鼠标悬停在页面元素上（用于展开悬停下拉菜单、悬浮操作按钮或工具提示），返回悬停后的增量快照与效果验证。",
			parameters: obj({ ref }),
			execute: async (_id, p: { ref: string }) => {
				const r = await driver.hover({ ref: p.ref });
				return actionResult(`悬停「${r.target?.name ?? p.ref}」`, r);
			},
		},
		{
			name: "browser_wait",
			label: "等待页面",
			description:
				"等待异步渲染、搜索结果加载或动态内容出现（最多 10 秒），返回最新页面快照。可指定等待出现的文字 text、CSS 选择器 selector，或仅传 timeoutMs 稍等片刻。",
			parameters: obj({
				text: opt(str({ description: "等待页面出现这段文字" })),
				selector: opt(str({ description: "等待匹配该 CSS 选择器的可见元素出现" })),
				timeoutMs: opt(int({ description: "最长等待毫秒数（200–10000，默认 6000；未传条件时默认 2000）" })),
			}),
			execute: async (_id, p: { text?: string; selector?: string; timeoutMs?: number }) => {
				const r = await driver.wait(p);
				const cond = p.text ? `「${p.text.slice(0, 24)}」` : p.selector ? `元素 ${p.selector}` : `${Math.round((p.timeoutMs ?? 2000) / 1000)}s`;
				const note = p.text || p.selector ? (r.matched ? `已等到 ${cond}` : `等待 ${cond} 超时，返回当前快照`) : `已等待 ${cond}`;
				return text(`${snapText(r)}\n\n${note}`, { step: `等待 · ${cond}`, effect: r.matched ? "verified" : "unverifiable" });
			},
		},
		{
			name: "browser_tabs",
			label: "查看操作标签页",
			description: "列出本次 Agent 操作过且仍打开的标签页（含点击链接新开的标签页），方便用 browser_use_tab 在多个页面间切换。",
			parameters: obj({}),
			execute: async () => {
				const list = await driver.listRunTabs();
				if (!list.length) return text("当前没有正在操作的标签页。");
				const lines = list.map((t) => `${t.current ? "▶ " : "  "}#${t.id} ${t.title || "无标题"} ${t.url}`);
				return text(`本次操作的标签页（共 ${list.length} 个）：\n${lines.join("\n")}`, { step: `查看操作标签页 · ${list.length} 个` });
			},
		},
		{
			name: "browser_ask_user_takeover",
			label: "请用户手动操作",
			description:
				"遇到登录、短信/二次验证、人机滑块/CAPTCHA 验证码、扫码或必须由用户亲自完成的付款/安全步骤时调用：会把当前网页切到前台并暂停执行，等用户手动完成后点击「已完成，继续」再自动读取最新页面继续任务。不要尝试绕过验证码或替用户猜密码。",
			parameters: obj({
				reason: str({ description: "简洁说明需要用户在页面上做什么，如「请完成账号登录」「请完成滑块验证」「请扫码登录后点继续」" }),
			}),
			execute: async (_id, p: { reason: string }) => {
				const tabId = await driver.focusForTakeover(p.reason);
				const runEntry = host.run ? runs.get(host.run.id) : undefined;
				let ok = false;
				try {
					ok = await host.confirm(
						`需要你手动操作：${p.reason}\n请直接在打开的网页中完成操作，然后点击网页底部的「已完成，继续」或此处的「确认」继续。`,
						{
							stayOnPage: true,
							onReady: (answer) => {
								if (runEntry) runEntry.resume = () => answer(true);
							},
						},
					);
				} finally {
					if (runEntry) runEntry.resume = undefined;
					await driver.clearTakeover(tabId);
				}
				if (!ok) {
					return text("用户取消了手动接管操作。请停止当前网页流程并询问用户下一步安排。", { step: `已取消接管 · ${p.reason}`, effect: "failed" });
				}
				const snap = await driver.snapshot();
				return text(`${snapText(snap)}\n\n用户已完成手动操作（${p.reason}），以上为最新页面快照，请继续任务。`, {
					step: `用户已完成 · ${p.reason}`,
					effect: "verified",
				});
			},
		},
		{
			name: "browser_back",
			label: "后退",
			description: "页面后退。",
			parameters: obj({}),
			execute: async () => text(snapText(await driver.goBack())),
		},
		{
			name: "browser_close",
			label: "关闭标签页",
			description: "关闭 Agent 正在操作的标签页（任务完成后调用）。",
			parameters: obj({}),
			execute: async () => {
				const tabId = driver.currentTabId;
				if (tabId === null) return text("没有正在操作的标签页");
				if (!driver.ownsTarget && !(await host.confirm("关闭 Agent 正在操作的标签页？这个页面不是 Agent 打开的。"))) return text("用户取消了关闭。");
				await driver.tabClose(tabId);
				return text("已关闭");
			},
		},
	];
	return tools;
}

const BROWSER_ENTRY_NAMES = new Set(["browser_navigate", "browser_use_tab", "browser_snapshot"]);

export interface WebToolGroups {
	browserEntry: AgentTool<any, Details>[];
	browserFull: AgentTool<any, Details>[];
	photopea: AgentTool<any, Details>[];
	saveSiteTool: AgentTool<any, Details>;
	makeSiteTool: (tool: SiteTool) => AgentTool<any, Details>;
}

/** Grouped web tools for progressive disclosure via toolRouter. */
export function createWebToolGroups(host: WebToolHost): WebToolGroups {
	const { run } = host;
	const driver = new BrowserDriver(false, {
		overlay: run ? `${PAGE}/${run.id}` : undefined,
		overlayBack: !!run?.returnToChat,
		group: AGENT_TAB_GROUP,
		returnOnEnd: !!run,
		onReturn: run?.returnToChat,
	});
	if (run) {
		runs.set(run.id, { abort: run.abort, returnToChat: run.returnToChat, driver });
		listenForStop();
	}
	const allBrowser = browserTools(host, driver);
	return {
		browserEntry: allBrowser.filter((t) => BROWSER_ENTRY_NAMES.has(t.name)),
		browserFull: allBrowser.filter((t) => !BROWSER_ENTRY_NAMES.has(t.name)),
		photopea: photopeaTools(host),
		saveSiteTool: saveSiteTool(),
		makeSiteTool: (tool) => siteAgentTool(tool, host, driver),
	};
}

export function createWebTools(host: WebToolHost): AgentTool<any, Details>[] {
	const g = createWebToolGroups(host);
	return [...host.siteTools.map(g.makeSiteTool), g.saveSiteTool, ...g.browserEntry, ...g.browserFull, ...g.photopea];
}

/** save_site_tool: what the agent worked out on a site, kept as a website tool it (and the user) can call next time. */
function saveSiteTool(): AgentTool<any, Details> {
	const param = obj({
		name: str({ description: "参数名，英文字母，如 query、city、date" }),
		description: str({ description: "这个参数填什么" }),
		required: opt(bool()),
		default: opt(str()),
	});
	const items = obj({
		path: opt(str({ description: "列表在 JSON 里的点路径，如 data.items；返回本身就是列表时留空" })),
		title: str({ description: "每一项的标题模板，如 {name}" }),
		url: opt(str({ description: "每一项的链接模板，如 https://x.com/item/{id}" })),
		snippet: opt(str({ description: "摘要模板，如 {summary}" })),
		meta: opt(arr(str(), { description: "附加信息模板，如 [\"{version}\", \"{date}\"]" })),
	});
	return {
		name: "save_site_tool",
		label: "存为网站工具",
		description:
			"把在某个网站上摸索出来的做法存成网站工具（自动启用，下次对话就能直接调用 site_* 工具）。how=url：结果页的网址能直接带上输入（如搜索结果、查询结果页），url 写成带 {参数} 的模板，调用时在后台标签页打开并读取结果；" +
			"how=api：网站背后有返回 JSON 的公开接口（用 fetch_url 试过能用），url 写成带 {参数} 的接口地址；返回的是一组条目时用 items 说明列表在哪、每条显示什么，否则返回整份 JSON（长字段会被截短）；" +
			"how=steps：要在页面里点选、输入才能完成，url 写起始页，steps 写一步步怎么做（点哪个按钮/输入框——写它上面的文字、输入什么——用 {参数名}、怎么判断完成、遇到过的弹窗或坑），调用时打开起始页并把步骤交给你照着做。" +
			"会修改网站上内容的（发帖、下单、提交）设 changes=true，运行前会请用户确认。改进已有的自建工具用 replace 传它的工具名。不要把账号、密码、手机号等个人信息写进工具。",
		parameters: obj({
			site: str({ description: "网站名，如「12306」「中国天气网」" }),
			action: str({ description: "动作，四到八个字，如「查余票」「查空气质量」" }),
			description: str({ description: "什么时候用、返回什么（AI 选工具时看的就是这句）" }),
			example: opt(str({ description: "一句用户会说的话，如「明天北京到上海的高铁票」" })),
			how: oneOf(["url", "api", "steps"]),
			url: str({ description: "how=url：带 {参数} 的结果页网址；how=api：带 {参数} 的 JSON 接口地址；how=steps：起始页网址" }),
			params: opt(arr(param)),
			linkPattern: opt(str({ description: "how=url：结果链接要匹配的正则（可选），如 item\\.jd\\.com/\\d+" })),
			items: opt(items),
			waitFor: opt(str({ description: "how=url：页面靠脚本渲染时，等这个 CSS 选择器出现再读（可选）" })),
			steps: opt(arr(str(), { description: "how=steps：每一步一句" })),
			changes: opt(bool({ description: "会修改网站上的内容" })),
			replace: opt(str({ description: "要更新的自建工具名（site_…）" })),
		}),
		execute: async (_id, p) => {
			const tool = learnedTool(p, await listSiteTools());
			await saveCustomTool(tool);
			const steps = tool.instructions ? tool.instructions.split("\n").length - 1 : 0;
			const how = steps ? `打开 ${tool.domain} 后按 ${steps} 步操作` : tool.mode === "api" ? `请求接口 ${tool.url}` : `直接打开 ${tool.url} 读取结果`;
			return text(
				`已保存并启用网站工具 ${agentToolName(tool)}「${tool.site} · ${tool.action}」（${how}）。用户的下一条消息起可以直接调用；用户能在「网站工具 → 我创建的」里查看、修改或删除。回复里用一句话告诉用户存了什么。`,
				{ card: { kind: "site-tool", id: tool.id } },
			);
		},
	};
}
