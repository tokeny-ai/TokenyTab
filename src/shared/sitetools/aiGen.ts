// AI image / video generation on the user's logged-in web accounts (豆包, 即梦, 通义万相): opens the site's
// generation page in a background tab, types the prompt, presses its own generate button and waits until the
// finished pictures or clips show up, then hands back their URLs. Same rules as the web chat driver: no private
// APIs, no gate bypassing — when the site wants a sign-in or more credits, the tab is brought forward instead.
import { groupAgentTab, sleep, waitForTabLoad } from "../browserOps";
import { bi } from "../i18n";
import type { GenMedia, SiteTool, SiteToolResult } from "./types";

export type GenSiteId = "doubao" | "jimeng" | "wanx";
export type GenKind = "image" | "video";

interface GenAdapter {
	site: GenSiteId;
	kind: GenKind;
	name: string;
	nameEn: string;
	entryUrl: string;
	/** Skill button pressed before typing (Doubao switches its chat box into image / video mode). */
	skill?: string;
	inputSelectors: string[];
	sendSelectors: string[];
	/** No send button found next to the box: press Enter instead (chat-style composers). */
	enterFallback?: boolean;
	/** Spends the account's paid credits: ask the user first. */
	paid?: boolean;
	/** The site answers with a parameter summary and waits for this reply before it starts (Doubao video). */
	confirmReply?: string;
	/**
	 * The site empties its box as soon as it takes a prompt (Doubao's chat composer), so a prompt still sitting there means
	 * the send was swallowed (a skill switch still re-rendering the composer) and pressing send again cannot send twice.
	 */
	clearsOnSend?: boolean;
	timeoutMs: number;
}

const DOUBAO_INPUT = ["[data-testid='chat_input_input'] [contenteditable='true']", "div.ProseMirror[contenteditable='true']", "textarea[data-testid='chat_input_input']"];
const DOUBAO_SEND = ["button[data-testid='chat_input_send_button']", "#flow-end-msg-send"];
// Depending on the model, 即梦 shows a tiptap editor or a plain textarea.
const JIMENG_INPUT = ["textarea[aria-label='提示词']", "[role='textbox'][aria-label='提示词'][contenteditable='true']", "[role='textbox'][contenteditable='true']"];
const JIMENG_SEND = ["button[data-testid='dreamina.generator.submit']"];
const WANX_INPUT = ["[role='textbox'][data-slate-editor='true']", "[role='textbox'][contenteditable='true']"];
const WANX_SEND = ["[data-test-id='creation-form-button-submit']"];

const IMAGE_TIMEOUT_MS = 6 * 60_000;
const VIDEO_TIMEOUT_MS = 20 * 60_000;

/** Keyed by catalog tool id. */
const GEN_ADAPTERS: Record<string, GenAdapter> = {
	"doubao-image": {
		site: "doubao",
		kind: "image",
		name: "豆包",
		nameEn: "Doubao",
		entryUrl: "https://www.doubao.com/chat/",
		skill: "图片生成",
		inputSelectors: DOUBAO_INPUT,
		sendSelectors: DOUBAO_SEND,
		enterFallback: true,
		clearsOnSend: true,
		timeoutMs: IMAGE_TIMEOUT_MS,
	},
	"doubao-video": {
		site: "doubao",
		kind: "video",
		name: "豆包",
		nameEn: "Doubao",
		entryUrl: "https://www.doubao.com/chat/",
		skill: "视频生成",
		inputSelectors: DOUBAO_INPUT,
		sendSelectors: DOUBAO_SEND,
		enterFallback: true,
		clearsOnSend: true,
		confirmReply: "确认，开始生成",
		timeoutMs: VIDEO_TIMEOUT_MS,
	},
	"jimeng-image": {
		site: "jimeng",
		kind: "image",
		name: "即梦",
		nameEn: "Jimeng",
		entryUrl: "https://jimeng.jianying.com/ai-tool/generate?type=image",
		inputSelectors: JIMENG_INPUT,
		sendSelectors: JIMENG_SEND,
		paid: true,
		timeoutMs: IMAGE_TIMEOUT_MS,
	},
	"jimeng-video": {
		site: "jimeng",
		kind: "video",
		name: "即梦",
		nameEn: "Jimeng",
		entryUrl: "https://jimeng.jianying.com/ai-tool/generate?type=video",
		inputSelectors: JIMENG_INPUT,
		sendSelectors: JIMENG_SEND,
		paid: true,
		timeoutMs: VIDEO_TIMEOUT_MS,
	},
	"wanx-image": {
		site: "wanx",
		kind: "image",
		name: "通义万相",
		nameEn: "Wanx",
		entryUrl: "https://tongyi.aliyun.com/wan/generate/image",
		inputSelectors: WANX_INPUT,
		sendSelectors: WANX_SEND,
		paid: true,
		timeoutMs: IMAGE_TIMEOUT_MS,
	},
	"wanx-video": {
		site: "wanx",
		kind: "video",
		name: "通义万相",
		nameEn: "Wanx",
		entryUrl: "https://tongyi.aliyun.com/wan/generate/video",
		inputSelectors: WANX_INPUT,
		sendSelectors: WANX_SEND,
		paid: true,
		timeoutMs: VIDEO_TIMEOUT_MS,
	},
};

/** Page loading, then the site's history list filling in: everything seen in this window predates our prompt. */
const READY_TIMEOUT_MS = 25_000;
const SETTLE_MS = 3_000;
/** After pressing generate, how long the site gets to show that it started. */
const START_TIMEOUT_MS = 12_000;
/** clearsOnSend sites: press send again when the prompt is still in the box this long after the last press. */
const RESEND_MS = 5_000;
const POLL_MS = 1_500;
/** Finished = no progress indicator and the same results on this many polls in a row. */
const STABLE_POLLS = 2;

type FoundMedia = GenMedia & { key: string };

interface GenPageState {
	url: string;
	login: boolean;
	hasInput: boolean;
	inputText: string;
	busy: boolean;
	/** Credit / membership dialog text, when one is showing. */
	blocked: string;
	awaitingConfirm: boolean;
	media: FoundMedia[];
}

/**
 * Injected into the generation tab, in the page's own world: 即梦 keeps the original-size picture URL only in the
 * React props of its thumbnails. Reads page state and every generated picture / clip currently on the page.
 */
function probeGenPage(cfg: { site: GenSiteId; kind: GenKind; inputSelectors: string[] }): GenPageState {
	const visible = (el: Element | null): el is HTMLElement => {
		if (!(el instanceof HTMLElement)) return false;
		const r = el.getBoundingClientRect();
		if (r.width === 0 && r.height === 0) return false;
		const s = getComputedStyle(el);
		return s.visibility !== "hidden" && s.display !== "none";
	};
	const first = (selectors: string[]): HTMLElement | null => {
		for (const sel of selectors) for (const el of document.querySelectorAll(sel)) if (visible(el)) return el;
		return null;
	};
	// Placeholders live inside the editor as non-editable nodes (Slate, tiptap): leave them out.
	const editorText = (el: HTMLElement): string => {
		if (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) return el.value.trim();
		let text = "";
		const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, {
			acceptNode: (n) => (n.parentElement?.closest("[contenteditable='false'], [data-slate-placeholder]") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
		});
		while (walker.nextNode()) text += walker.currentNode.textContent ?? "";
		return text.replace(/[\u200b\ufeff]/g, "").trim();
	};
	const hex = (s: string) => s.match(/[0-9a-f]{32}/)?.[0];
	const srcOf = (el: HTMLImageElement | HTMLVideoElement) => el.currentSrc || el.src || "";

	// Background tabs render no frames: run the ones the page queued (webchat-frames.js, main world) before reading, so
	// an editor that only becomes visible on the next frame (Doubao after load or a skill switch) counts as present.
	document.dispatchEvent(new Event("tokenytab:frame"));
	const input = first(cfg.inputSelectors);
	const body = document.body?.innerText ?? "";
	const LOGIN = /^(登录|立即登录|登录\/注册|登录[,，]\s*开启创作)$/;
	const login =
		/获取验证码/.test(body) ||
		[...document.querySelectorAll("button, a, span, div")].some((e) => e.childElementCount === 0 && LOGIN.test((e.textContent ?? "").trim()) && visible(e));
	const dialogs = [...document.querySelectorAll("[role='dialog'], .lv-modal, .ant-modal")]
		.filter(visible)
		.map((e) => e.innerText)
		.join("\n");
	const blocked = /积分不足|灵感值不足|额度不足|余额不足|购买积分|立即充值|开通会员/.exec(dialogs)?.[0] ?? "";
	// Progress reads "生成中...", "生成中...12%", "排队中": the word followed by dots, a digit, a space or the line end. A
	// conversation title in the sidebar such as "生成中华田园犬图片" continues with other text and must not read as a running
	// job. Doubao shows no progress text; its stop button (kept in the DOM while idle, only hidden) shows while it works.
	const busy =
		cfg.site === "doubao"
			? visible(document.querySelector("[data-testid='chat_input_local_break_button']"))
			: /(?:^|\s)(?:生成中|排队中|智能创意中|造梦中|正在生成)(?=$|[.。…\s\d%])/m.test(body);

	const media: FoundMedia[] = [];
	const add = (m: FoundMedia) => {
		if (!media.some((x) => x.key === m.key)) media.push(m);
	};
	let awaitingConfirm = false;

	if (cfg.site === "doubao") {
		const turns = [...document.querySelectorAll("[data-testid='receive_message']")];
		for (const turn of turns) {
			if (cfg.kind === "image") {
				for (const img of turn.querySelectorAll("img")) {
					const src = srcOf(img);
					const key = /rc_gen_image/.test(src) ? hex(src) : undefined;
					if (!key) continue;
					// Each picture shows as a thumbnail (cthumb) and a full-size copy (cgen): keep the full one.
					const seen = media.find((m) => m.key === key);
					if (!seen) media.push({ key, type: "image", src });
					else if (/cthumb/.test(seen.src) && !/cthumb/.test(src)) seen.src = src;
				}
			} else {
				for (const box of turn.querySelectorAll("[class*='block-video']")) {
					const video = box.querySelector("video");
					const src = video ? srcOf(video) : "";
					if (!/^https?:/.test(src)) {
						// The player (and its URL) only mounts while the pointer is over the cover.
						for (const type of ["pointerover", "pointerenter", "mouseover", "mouseenter"]) {
							const Ctor = type.startsWith("pointer") ? PointerEvent : MouseEvent;
							box.dispatchEvent(new Ctor(type, { bubbles: !type.endsWith("enter"), cancelable: true, view: window }));
						}
						continue;
					}
					add({ key: src.split("?")[0], type: "video", src, poster: box.querySelector("img")?.src || undefined });
				}
			}
		}
		const last = turns.at(-1) as HTMLElement | undefined;
		awaitingConfirm = !busy && !!last && /确认后|请先确认|请确认/.test(last.innerText);
	} else if (cfg.site === "jimeng") {
		if (cfg.kind === "image") {
			for (const img of document.querySelectorAll<HTMLImageElement>("[class*='image-record-item'] img")) {
				const src = srcOf(img);
				const key = /byteimg\.com/.test(src) ? hex(src) : undefined;
				if (!key) continue;
				type Fiber = { memoizedProps?: { item?: { coverUrl?: unknown } }; return?: Fiber | null };
				const fiberKey = Object.keys(img).find((k) => k.startsWith("__reactFiber"));
				let fiber = fiberKey ? ((img as unknown as Record<string, Fiber | undefined>)[fiberKey] ?? null) : null;
				let full = "";
				for (let n = 0; fiber && n < 25 && !full; n++, fiber = fiber.return ?? null) {
					const url = fiber.memoizedProps?.item?.coverUrl;
					if (typeof url === "string" && url.includes(key)) full = url;
				}
				add({ key, type: "image", src: full || src });
			}
		} else {
			for (const video of document.querySelectorAll("video")) {
				const src = srcOf(video);
				// vlabstatic.com serves the "generating" animation, not results.
				if (!/^https?:/.test(src) || /vlabstatic\.com|\/static\/media\//.test(src)) continue;
				add({ key: src.split("?")[0], type: "video", src, poster: video.poster || undefined });
			}
		}
	} else if (cfg.kind === "image") {
		for (const img of document.images) {
			const src = srcOf(img);
			// The query only asks the CDN for a small webp preview; without it the original PNG comes back.
			if (/cdn\.wanx\.aliyuncs\.com\/wanx\//.test(src)) add({ key: src.split("?")[0], type: "image", src: src.split("?")[0] });
		}
	} else {
		for (const video of document.querySelectorAll("video")) {
			const src = srcOf(video);
			if (/^https?:/.test(src) && /aliyuncs\.com|wanx/.test(src)) add({ key: src.split("?")[0], type: "video", src, poster: video.poster || undefined });
		}
	}

	return { url: location.href, login, hasInput: !!input, inputText: input ? editorText(input) : "", busy, blocked, awaitingConfirm, media };
}

/** Injected into the generation tab: picks the skill, types the prompt and presses the site's generate button once. */
async function submitGenPrompt(cfg: {
	prompt: string;
	skill?: string;
	inputSelectors: string[];
	sendSelectors: string[];
	enterFallback?: boolean;
}): Promise<{ ok: boolean; reason?: "no-input" | "not-filled" | "send-disabled" }> {
	// Background tabs run timers at most once a second and render no frames; message-channel ticks are not throttled,
	// and each tick runs the frames the page queued (webchat-frames.js) about every 16ms, so the composer re-renders
	// (Doubao swaps in a new, hidden-until-next-frame editor when a skill is picked).
	const wait = (ms: number) => {
		const { promise, resolve } = Promise.withResolvers<void>();
		const end = performance.now() + ms;
		let lastFrame = 0;
		const channel = new MessageChannel();
		channel.port1.onmessage = () => {
			const now = performance.now();
			if (now - lastFrame >= 16) {
				lastFrame = now;
				document.dispatchEvent(new Event("tokenytab:frame"));
			}
			if (now < end) return channel.port2.postMessage(0);
			channel.port1.close();
			resolve();
		};
		channel.port2.postMessage(0);
		return promise;
	};
	const visible = (el: Element | null): el is HTMLElement => {
		if (!(el instanceof HTMLElement)) return false;
		const r = el.getBoundingClientRect();
		if (r.width === 0 && r.height === 0) return false;
		const s = getComputedStyle(el);
		return s.visibility !== "hidden" && s.display !== "none";
	};
	const first = (selectors: string[]): HTMLElement | null => {
		for (const sel of selectors) for (const el of document.querySelectorAll(sel)) if (visible(el)) return el;
		return null;
	};

	if (cfg.skill) {
		const button = [...document.querySelectorAll("button")].find((b) => visible(b) && b.innerText.trim() === cfg.skill);
		button?.click();
		await wait(800);
	}
	const input = first(cfg.inputSelectors);
	if (!input) return { ok: false, reason: "no-input" };

	const editorText = (el: HTMLElement): string => {
		if (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) return el.value;
		let text = "";
		const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, {
			acceptNode: (n) => (n.parentElement?.closest("[contenteditable='false'], [data-slate-placeholder]") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
		});
		while (walker.nextNode()) text += walker.currentNode.textContent ?? "";
		return text;
	};
	const squash = (s: string) => s.replace(/[\s\u200b\ufeff]+/g, "");
	const filled = () => squash(editorText(input)).includes(squash(cfg.prompt).slice(0, 40));

	input.focus();
	if (input instanceof HTMLTextAreaElement || input instanceof HTMLInputElement) {
		const proto = input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
		Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(input, cfg.prompt);
		input.dispatchEvent(new InputEvent("input", { bubbles: true, data: cfg.prompt, inputType: "insertText" }));
		input.dispatchEvent(new Event("change", { bubbles: true }));
	} else {
		const sel = window.getSelection();
		if (sel) {
			const range = document.createRange();
			range.selectNodeContents(input);
			sel.removeAllRanges();
			sel.addRange(range);
		}
		await wait(50);
		if (input.closest("[data-slate-editor]")) {
			// Slate keeps its own model and ignores execCommand text; it does take a beforeinput event.
			input.dispatchEvent(new InputEvent("beforeinput", { inputType: "insertText", data: cfg.prompt, bubbles: true, cancelable: true }));
		} else {
			document.execCommand("insertText", false, cfg.prompt);
		}
		await wait(50);
		if (!filled()) {
			const dt = new DataTransfer();
			dt.setData("text/plain", cfg.prompt);
			input.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: dt }));
		}
	}
	await wait(300);
	if (!filled()) return { ok: false, reason: "not-filled" };

	// The generate button sits in the composer around the box; it may enable a moment after the text lands.
	const enabled = (el: Element): el is HTMLElement => visible(el) && !el.hasAttribute("disabled") && el.getAttribute("aria-disabled") !== "true";
	const findSend = (): HTMLElement | null => {
		let scope = input.parentElement;
		for (let depth = 0; scope && scope !== document.body && depth < 14; depth++, scope = scope.parentElement) {
			for (const sel of cfg.sendSelectors) {
				const found = [...scope.querySelectorAll(sel)].filter(enabled);
				if (found.length > 0) return found[found.length - 1];
			}
		}
		return null;
	};
	for (let i = 0; i < 20; i++) {
		const send = findSend();
		if (send) {
			send.click();
			return { ok: true };
		}
		await wait(200);
	}
	if (cfg.enterFallback) {
		input.focus();
		input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true, cancelable: true }));
		return { ok: true };
	}
	return { ok: false, reason: "send-disabled" };
}

export function isAiGenTool(toolId: string): boolean {
	return toolId in GEN_ADAPTERS;
}

/** Builtin `ai-gen`: one generation on the user's account, results returned as `media`. */
export async function runAiGenTool(
	tool: SiteTool,
	args: Record<string, string>,
	ctx: { signal?: AbortSignal; confirm: (message: string) => Promise<boolean> },
): Promise<Omit<SiteToolResult, "toolId" | "durationMs">> {
	const adapter = GEN_ADAPTERS[tool.id];
	if (!adapter) throw new Error(`未知的 AI 生成工具：${tool.id}`);
	const prompt = (args.prompt ?? "").trim();
	if (!prompt) throw new Error(bi("请提供画面描述", "Please describe what to generate"));
	const name = bi(adapter.name, adapter.nameEn);
	const what = adapter.kind === "image" ? bi("图片", "images") : bi("视频", "video");
	const title = `${name} · ${adapter.kind === "image" ? bi("生成图片", "Image") : bi("生成视频", "Video")}`;

	if (
		adapter.paid &&
		!(await ctx.confirm(
			bi(
				`将使用你在「${adapter.name}」的账号积分生成${what}（模型、比例、时长按页面上次的选择）：\n${prompt}`,
				`This spends credits on your ${adapter.nameEn} account to generate ${what} (model and settings as last chosen on the site):\n${prompt}`,
			),
		))
	) {
		return { url: adapter.entryUrl, title, items: [], text: bi("用户取消了这次生成。", "The user cancelled this generation.") };
	}

	const signal = ctx.signal;
	const throwIfAborted = () => {
		if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
	};
	const keepOpen = args.keepOpen === "true";
	const created = await chrome.tabs.create({ url: adapter.entryUrl, active: false });
	const tabId = created.id!;
	void groupAgentTab(tabId);
	let keepTab = keepOpen;
	/** Leave the tab in front for the user and stop with this message. */
	const handOver = async (message: string): Promise<never> => {
		keepTab = true;
		await chrome.tabs.update(tabId, { active: true }).catch(() => {});
		throw new Error(message);
	};

	const probe = async (): Promise<GenPageState | undefined> => {
		const [res] = await chrome.scripting.executeScript({
			target: { tabId },
			world: "MAIN",
			func: probeGenPage,
			args: [{ site: adapter.site, kind: adapter.kind, inputSelectors: adapter.inputSelectors }],
		});
		return res?.result as GenPageState | undefined;
	};
	const submit = async (text: string, skill?: string) => {
		const [res] = await chrome.scripting.executeScript({
			target: { tabId },
			func: submitGenPrompt,
			args: [{ prompt: text, skill, inputSelectors: adapter.inputSelectors, sendSelectors: adapter.sendSelectors, enterFallback: adapter.enterFallback }],
		});
		return res?.result ?? { ok: false, reason: "no-input" as const };
	};
	const loginMessage = bi(
		`已打开${adapter.name}：请先在该标签页登录，然后再试一次。`,
		`Opened ${adapter.nameEn}: please sign in on that tab, then try again.`,
	);
	const blockedMessage = (reason: string) =>
		bi(
			`${adapter.name}提示「${reason}」，没能开始生成，已为你打开该页面。${adapter.site === "wanx" ? "万相每天签到可领灵感值。" : ""}`,
			`${adapter.nameEn} says "${reason}" and did not start; opened the page for you.`,
		);

	try {
		await waitForTabLoad(tabId, 30_000).catch(() => {});

		// 1. Wait for the composer (or a sign-in wall), then let the history list fill in: all of it is the baseline.
		const baseline = new Set<string>();
		let state: GenPageState | undefined;
		const readyBy = Date.now() + READY_TIMEOUT_MS;
		while (Date.now() < readyBy) {
			throwIfAborted();
			state = await probe().catch(() => undefined);
			if (state?.login || state?.hasInput) break;
			await sleep(500);
		}
		if (state?.login) await handOver(loginMessage);
		if (!state?.hasInput) await handOver(bi(`没有在${adapter.name}页面找到输入框，已为你打开该页面。`, `Could not find the prompt box on ${adapter.nameEn}; opened the page for you.`));
		const settleBy = Date.now() + SETTLE_MS;
		while (state) {
			for (const m of state.media) baseline.add(m.key);
			if (Date.now() >= settleBy) break;
			await sleep(500);
			state = (await probe().catch(() => undefined)) ?? state;
		}

		// 2. Type and press generate.
		const sent = await submit(prompt, adapter.skill);
		if (!sent.ok) {
			if (sent.reason === "send-disabled") {
				const st = await probe().catch(() => undefined);
				await handOver(st?.blocked ? blockedMessage(st.blocked) : bi(
					`${adapter.name}的生成按钮不可用（通常是积分 / 灵感值不足），已为你打开该页面。${adapter.site === "wanx" ? "万相每天签到可领灵感值。" : ""}`,
					`The generate button on ${adapter.nameEn} is disabled (usually out of credits); opened the page for you.`,
				));
			}
			await handOver(bi(`没能把描述填进${adapter.name}的输入框，已为你打开该页面。`, `Could not type the prompt into ${adapter.nameEn}; opened the page for you.`));
		}

		// 3. Poll until the new results stop changing.
		const fresh = (st: GenPageState) => st.media.filter((m) => !baseline.has(m.key));
		const startBy = Date.now() + START_TIMEOUT_MS;
		let resentAt = Date.now();
		let resends = 0;
		const deadline = Date.now() + adapter.timeoutMs;
		let started = false;
		let confirmed = false;
		let stable = 0;
		let lastCount = 0;
		let finalUrl = adapter.entryUrl;
		let found: FoundMedia[] = [];
		for (;;) {
			throwIfAborted();
			await sleep(POLL_MS);
			const st = await probe().catch(() => undefined);
			if (!st) continue;
			finalUrl = st.url || finalUrl;
			if (st.login) await handOver(loginMessage);
			found = fresh(st);
			if (!started) {
				const squash = (s: string) => s.replace(/\s+/g, "");
				const stillInBox = squash(st.inputText).includes(squash(prompt).slice(0, 40));
				started = st.busy || found.length > 0 || st.awaitingConfirm || (adapter.clearsOnSend === true && !stillInBox);
				if (!started) {
					if (st.blocked) await handOver(blockedMessage(st.blocked));
					if (adapter.clearsOnSend && stillInBox && resends < 2 && Date.now() - resentAt >= RESEND_MS) {
						resends++;
						resentAt = Date.now();
						await submit(prompt);
						continue;
					}
					if (Date.now() > startBy + resends * RESEND_MS)
						await handOver(bi(`${adapter.name}没有开始生成，已为你打开该页面查看。`, `${adapter.nameEn} did not start generating; opened the page for you.`));
					continue;
				}
			}
			if (st.blocked && !st.busy && found.length === 0) await handOver(blockedMessage(st.blocked));
			if (adapter.confirmReply && st.awaitingConfirm && found.length === 0 && !confirmed) {
				confirmed = true;
				const ok = await submit(adapter.confirmReply);
				if (!ok.ok) await handOver(bi(`${adapter.name}在等你确认生成参数，已为你打开该页面。`, `${adapter.nameEn} is waiting for you to confirm the settings; opened the page for you.`));
				continue;
			}
			if (found.length > 0 && !st.busy && found.length === lastCount) stable++;
			else stable = 0;
			lastCount = found.length;
			if (stable >= STABLE_POLLS) break;
			if (Date.now() > deadline) {
				keepTab = true;
				throw new Error(
					bi(
						`等待${adapter.name}生成超时，已保留标签页（${finalUrl}），结果稍后会出现在你的作品记录里。`,
						`Timed out waiting for ${adapter.nameEn}; kept the tab (${finalUrl}) open — the result will appear in your history there.`,
					),
				);
			}
		}

		const media: GenMedia[] = found.map(({ type, src, poster }) => (poster ? { type, src, poster } : { type, src }));
		return {
			url: finalUrl,
			title,
			items: [],
			media,
			...(keepOpen ? { tabId } : {}),
			text: bi(
				`已用${adapter.name}生成 ${media.length} 个${what}，已以卡片展示给用户，回答里不要再贴出链接。如需继续处理图片（抠图、转格式等），把下面的地址作为 image 参数：\n${media.map((m, i) => `${i + 1}. ${m.src}`).join("\n")}`,
				`Generated ${media.length} ${what} with ${adapter.nameEn}; they are shown to the user as a card, do not repeat the links. To process an image further (cutout, convert…), pass its address as the image parameter:\n${media.map((m, i) => `${i + 1}. ${m.src}`).join("\n")}`,
			),
		};
	} finally {
		if (!keepTab) await chrome.tabs.remove(tabId).catch(() => {});
	}
}
