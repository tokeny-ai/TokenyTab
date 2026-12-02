// Web AI chat driver: turns logged-in AI chat web apps (ChatGPT, Claude, Gemini, DeepSeek, Kimi)
// into callable tools inside TokenyTab conversations by driving real browser tabs in the background.
// Never reverse-engineers private web APIs or bypasses anti-bot/login gates; if sign-in or human
// verification is needed, leaves the tab open and prompts the user to complete it directly.
import { groupAgentTab, sleep, waitForTabLoad } from "../browserOps";
import { bi } from "../i18n";
import type { SiteTool, SiteToolResult } from "./types";

export type AiChatProviderId =
	| "chatgpt"
	| "claude"
	| "gemini"
	| "deepseek"
	| "kimi"
	| "qwen"
	| "doubao"
	| "perplexity"
	| "grok";

interface AiChatAdapter {
	id: AiChatProviderId;
	name: string;
	entryUrl: (prompt: string) => string;
	/** True when entryUrl already embeds `?q=` so the site may auto-fill or auto-submit on load. */
	usesUrlQuery?: boolean;
	inputSelectors: string[];
	sendSelectors: string[];
	stopSelectors: string[];
	assistantSelectors: string[];
	/** Optional selectors indicating the user's prompt bubble/heading is already rendered on screen. */
	userTurnSelectors?: string[];
	/** Selectors stripped before serializing an assistant turn (thinking traces, copy buttons, toolbars). */
	stripSelectors: string[];
	/** URL substrings indicating an unauthenticated login redirect. */
	loginUrlPatterns: string[];
	/** Modal/gate selectors indicating sign-in popped up and blocked chatting. */
	loginDomSelectors: string[];
}

const COMMON_STRIP = [
	"button",
	"svg",
	"style",
	"script",
	"noscript",
	"[role='toolbar']",
	"[data-testid*='copy']",
	"[class*='copy-btn']",
	"[class*='code-header'] button",
];

export const AI_CHAT_ADAPTERS: Record<AiChatProviderId, AiChatAdapter> = {
	chatgpt: {
		id: "chatgpt",
		name: "ChatGPT",
		entryUrl: (prompt) => (prompt.length <= 1200 ? `https://chatgpt.com/?q=${encodeURIComponent(prompt)}` : "https://chatgpt.com/"),
		usesUrlQuery: true,
		inputSelectors: [
			"#prompt-textarea",
			"div[contenteditable='true'][id='prompt-textarea']",
			"textarea[name='prompt-textarea']",
			"[contenteditable='true'][role='textbox']",
		],
		sendSelectors: [
			"button[data-testid='send-button']:not([disabled])",
			"button[aria-label*='Send']:not([disabled])",
			"button[aria-label*='发送']:not([disabled])",
			"form button[type='submit']:not([disabled])",
		],
		stopSelectors: [
			"button[data-testid='stop-button']",
			"button[aria-label*='Stop streaming']",
			"button[aria-label*='Stop generating']",
			"button[aria-label*='停止']",
			".result-streaming",
		],
		assistantSelectors: [
			"[data-message-author-role='assistant'] .markdown",
			"article[data-turn='assistant'] .markdown",
			"[data-message-author-role='assistant']",
		],
		userTurnSelectors: ["[data-message-author-role='user']", "article[data-turn='user']"],
		stripSelectors: [...COMMON_STRIP, "[data-message-author-role='assistant'] [class*='thought']"],
		loginUrlPatterns: ["auth.openai.com", "/auth/login"],
		loginDomSelectors: ["[data-testid='login-button'][data-modal='true']", "dialog [data-testid='login-button']"],
	},
	claude: {
		id: "claude",
		name: "Claude",
		entryUrl: (prompt) => (prompt.length <= 1200 ? `https://claude.ai/new?q=${encodeURIComponent(prompt)}` : "https://claude.ai/new"),
		usesUrlQuery: true,
		inputSelectors: [
			"div.ProseMirror[contenteditable='true']",
			"[data-testid='chat-input'][contenteditable='true']",
			"fieldset [contenteditable='true']",
			"[contenteditable='true'][role='textbox']",
		],
		sendSelectors: [
			"button[aria-label='Send Message']:not([disabled])",
			"button[aria-label*='Send message']:not([disabled])",
			"button[aria-label*='Send']:not([disabled])",
			"button[aria-label*='发送']:not([disabled])",
		],
		stopSelectors: [
			"button[aria-label*='Stop Response']",
			"button[aria-label*='Stop response']",
			"button[aria-label*='Stop']",
			"button[aria-label*='停止']",
			"[data-is-streaming='true']",
		],
		assistantSelectors: [
			".font-claude-response",
			".font-claude-message",
			"[data-testid='assistant-message']",
			"div[data-is-streaming] [class*='claude']",
		],
		userTurnSelectors: ["[data-testid='user-message']"],
		stripSelectors: [...COMMON_STRIP],
		loginUrlPatterns: ["/login", "accounts.google.com"],
		loginDomSelectors: ["input[type='email'][name='email']", "form[action*='login']"],
	},
	gemini: {
		id: "gemini",
		name: "Gemini",
		entryUrl: () => "https://gemini.google.com/app",
		inputSelectors: [
			"rich-textarea .ql-editor[contenteditable='true']",
			"div.ql-editor[contenteditable='true']",
			"rich-textarea [contenteditable='true']",
			"[role='textbox'][contenteditable='true']",
			"textarea",
		],
		sendSelectors: [
			"button.send-button:not([disabled]):not([aria-disabled='true'])",
			"button[aria-label*='Send message']:not([disabled])",
			"button[aria-label*='发送']:not([disabled])",
			".send-button-container button:not([disabled])",
		],
		stopSelectors: [
			"button[aria-label*='Stop response']",
			"button[aria-label*='Stop generating']",
			"button[aria-label*='停止']",
			"button.stop",
		],
		assistantSelectors: [
			"model-response message-content .markdown",
			"message-content .markdown",
			"model-response .model-response-text",
			"model-response message-content",
		],
		stripSelectors: [...COMMON_STRIP, "model-thoughts", "[class*=' model-thoughts']"],
		loginUrlPatterns: ["accounts.google.com", "ServiceLogin"],
		loginDomSelectors: ["a[href*='accounts.google.com/ServiceLogin'][class*='sign-in']"],
	},
	deepseek: {
		id: "deepseek",
		name: "DeepSeek",
		entryUrl: () => "https://chat.deepseek.com/",
		inputSelectors: [
			"textarea#chat-input",
			"textarea[placeholder*='DeepSeek']",
			"textarea[placeholder*='发送消息']",
			"textarea[placeholder*='Message']",
			"textarea",
		],
		sendSelectors: [
			"div[role='button'].ds-icon-button:not([aria-disabled='true'])",
			"button[aria-label*='Send']:not([disabled])",
			"button[aria-label*='发送']:not([disabled])",
		],
		stopSelectors: [
			"div[role='button'][aria-label*='Stop']",
			"div[role='button'][aria-label*='停止']",
			"button[aria-label*='Stop']",
			"button[aria-label*='停止']",
		],
		assistantSelectors: [
			".ds-markdown:not(.ds-think-content .ds-markdown)",
			"[class*='ds-markdown']:not([class*='think'] *)",
			".ds-markdown",
		],
		stripSelectors: [...COMMON_STRIP, ".ds-think-content", "[class*='think-content']"],
		loginUrlPatterns: ["/sign_in", "/login"],
		loginDomSelectors: [".ds-sign-in-form", "input[type='password']"],
	},
	kimi: {
		id: "kimi",
		name: "Kimi",
		entryUrl: () => "https://www.kimi.com/",
		inputSelectors: [
			".chat-input-editor[contenteditable='true']",
			"div[data-lexical-editor='true'][contenteditable='true']",
			".editor-content[contenteditable='true']",
			"[contenteditable='true'][role='textbox']",
			"textarea",
		],
		sendSelectors: [
			".send-button-container:not(.disabled) .send-button",
			".send-button-container:not(.disabled)",
			"div[class*='send-button']:not([class*='disabled'])",
			"button[aria-label*='发送']:not([disabled])",
			"button[aria-label*='Send']:not([disabled])",
		],
		stopSelectors: [
			".stop-button",
			"[class*='stop-button']",
			"button[aria-label*='停止']",
			"button[aria-label*='Stop']",
		],
		assistantSelectors: [
			".segment-assistant .markdown",
			".chat-content-item-assistant .markdown",
			"[class*='segment-assistant'] [class*='markdown']",
			"[class*='assistant'] .markdown-body",
		],
		stripSelectors: [...COMMON_STRIP, "[class*='thinking-process']", "[class*='search-process']"],
		loginUrlPatterns: ["/login"],
		loginDomSelectors: ["[class*='login-modal']", "[class*='auth-modal']"],
	},
	qwen: {
		id: "qwen",
		name: "Qwen Chat",
		entryUrl: () => "https://chat.qwen.ai/",
		inputSelectors: [
			"textarea#chat-input",
			"div#chat-input[contenteditable='true']",
			"textarea[placeholder*='How can I help']",
			"textarea[placeholder*='有什么']",
			"[contenteditable='true'][role='textbox']",
			"textarea",
		],
		sendSelectors: [
			"button#send-message-button:not([disabled])",
			".chat-input-send-button:not([disabled])",
			"button[type='submit']:not([disabled])",
			"button[aria-label*='Send']:not([disabled])",
			"button[aria-label*='发送']:not([disabled])",
		],
		stopSelectors: [
			"button#stop-response-button",
			"button[aria-label*='Stop']",
			"button[aria-label*='停止']",
			".stop-button",
		],
		assistantSelectors: [
			"#response-content-container .markdown-prose",
			".chat-assistant .markdown-prose",
			".markdown-prose",
			"[class*='response-content'] [class*='markdown']",
			"[data-role='assistant'] [class*='markdown']",
		],
		stripSelectors: [
			...COMMON_STRIP,
			"details[type='reasoning']",
			"details.thinking",
			"[class*='thinking-container']",
			"[class*='reasoning-']",
		],
		loginUrlPatterns: ["/auth"],
		loginDomSelectors: [".auth-page", "form input[type='password']"],
	},
	doubao: {
		id: "doubao",
		name: "豆包",
		entryUrl: () => "https://www.doubao.com/chat/",
		inputSelectors: [
			"textarea[data-testid='chat_input_input']",
			"[data-testid='chat_input_input'] [contenteditable='true']",
			"div[contenteditable='true'][data-slate-editor='true']",
			"textarea[placeholder*='发消息']",
			"textarea[placeholder*='输入']",
			"[contenteditable='true'][role='textbox']",
			"textarea",
		],
		sendSelectors: [
			"button[data-testid='chat_input_send_button']:not([disabled]):not([aria-disabled='true'])",
			"#flow-end-msg-send:not([disabled])",
			"button[aria-label*='发送']:not([disabled])",
			"button[aria-label*='Send']:not([disabled])",
		],
		stopSelectors: [
			"[data-testid='chat_input_local_break_button']",
			"button[data-testid*='stop']",
			"button[aria-label*='停止']",
			"[class*='stop-btn']",
		],
		assistantSelectors: [
			"[data-testid='receive_message'] [data-testid='message_text_content']",
			"[data-testid='receive_message'] .flow-markdown-body",
			"[data-testid='receive_message'] [class*='markdown']",
			"[class*='receive-message'] [class*='markdown']",
		],
		stripSelectors: [
			...COMMON_STRIP,
			"[data-testid='think_block_container']",
			"[class*='think-block']",
			"[data-testid='message_action_bar']",
		],
		loginUrlPatterns: ["/login", "passport."],
		loginDomSelectors: ["[data-testid*='login_modal']", "[class*='login-modal']"],
	},
	perplexity: {
		id: "perplexity",
		name: "Perplexity",
		entryUrl: (prompt) =>
			prompt.length <= 1200 ? `https://www.perplexity.ai/search?q=${encodeURIComponent(prompt)}` : "https://www.perplexity.ai/",
		usesUrlQuery: true,
		inputSelectors: [
			"#ask-input",
			"div[contenteditable='true'][id='ask-input']",
			"textarea[placeholder*='Ask anything']",
			"textarea[placeholder*='Ask follow-up']",
			"textarea[placeholder*='问任何']",
			"[contenteditable='true'][role='textbox']",
			"textarea",
		],
		sendSelectors: [
			"button[aria-label='Submit']:not([disabled])",
			"button[data-testid='submit-button']:not([disabled])",
			"button[aria-label*='Send']:not([disabled])",
			"button[type='submit']:not([disabled])",
		],
		stopSelectors: [
			"button[data-testid='stop-generating-response-button']",
			"button[aria-label*='Stop']",
			"button[aria-label*='停止']",
		],
		assistantSelectors: [
			"[id^='markdown-content-']",
			"div.prose",
			"[dir='auto'].prose",
		],
		userTurnSelectors: ["h1", "[data-testid='query-title']"],
		stripSelectors: [...COMMON_STRIP],
		loginUrlPatterns: ["/login", "/api/auth/signin"],
		loginDomSelectors: ["[data-testid='login-modal']"],
	},
	grok: {
		id: "grok",
		name: "Grok",
		entryUrl: (prompt) => (prompt.length <= 1200 ? `https://grok.com/?q=${encodeURIComponent(prompt)}` : "https://grok.com/"),
		usesUrlQuery: true,
		inputSelectors: [
			"textarea[aria-label*='Ask Grok']",
			"textarea[placeholder*='Ask']",
			"div.ProseMirror[contenteditable='true']",
			"[contenteditable='true'][role='textbox']",
			"form textarea",
			"textarea",
		],
		sendSelectors: [
			"button[aria-label='Submit']:not([disabled])",
			"button[aria-label*='Send']:not([disabled])",
			"button[aria-label*='发送']:not([disabled])",
			"button[type='submit']:not([disabled])",
		],
		stopSelectors: [
			"button[aria-label*='Stop']",
			"button[aria-label*='停止']",
			"[data-testid*='stop']",
		],
		assistantSelectors: [
			".message-bubble .response-content-markdown",
			".response-content-markdown",
			"[class*='items-start'] .prose",
			"div[dir='auto'].markdown",
			".prose",
		],
		stripSelectors: [...COMMON_STRIP, "[class*='thinking-container']", "details"],
		loginUrlPatterns: ["accounts.x.ai", "/sign-in", "x.com/i/flow/login"],
		loginDomSelectors: ["a[href*='accounts.x.ai/sign-in'][data-modal='true']"],
	},
};

const MAX_REPLY_CHARS = 12_000;
const READY_TIMEOUT_MS = 14_000;
const STREAM_TIMEOUT_MS = 95_000;
const POLL_INTERVAL_MS = 600;
/** Require 3 consecutive non-streaming polls (~1.8s) with unchanged substantive text before finishing. */
const STABLE_POLLS_REQUIRED = 3;

interface PageProbeState {
	url: string;
	title: string;
	hasInput: boolean;
	hasUserTurn: boolean;
	hasChallenge: boolean;
	hasLoginGate: boolean;
	isStreaming: boolean;
	assistantCount: number;
	latestReply: string;
	inputText: string;
}

/** Injected into the target tab: inspects page state and serializes the latest assistant turn to clean Markdown. */
function probeChatPage(cfg: {
	inputSelectors: string[];
	stopSelectors: string[];
	assistantSelectors: string[];
	userTurnSelectors: string[];
	stripSelectors: string[];
	loginUrlPatterns: string[];
	loginDomSelectors: string[];
}): PageProbeState {
	const isVisible = (el: Element | null): el is HTMLElement => {
		if (!el || !(el instanceof HTMLElement)) return false;
		const rect = el.getBoundingClientRect();
		if (rect.width === 0 && rect.height === 0) return false;
		const style = getComputedStyle(el);
		return style.visibility !== "hidden" && style.display !== "none";
	};

	const findFirst = (selectors: string[]): HTMLElement | null => {
		for (const sel of selectors) {
			try {
				for (const el of document.querySelectorAll(sel)) {
					if (isVisible(el)) return el;
				}
			} catch {
				/* ignore invalid selector on older engines */
			}
		}
		return null;
	};

	const serializeMarkdown = (root: Element): string => {
		const clone = root.cloneNode(true) as HTMLElement;
		for (const sel of cfg.stripSelectors) {
			try {
				for (const n of clone.querySelectorAll(sel)) n.remove();
			} catch {
				/* ignore */
			}
		}
		for (const pre of clone.querySelectorAll("pre")) {
			const code = pre.querySelector("code");
			const lang = code?.className.match(/language-([\w+#-]+)/)?.[1] ?? "";
			const raw = (code?.textContent ?? pre.textContent ?? "").replace(/\n+$/, "");
			pre.replaceWith(`\n\`\`\`${lang}\n${raw}\n\`\`\`\n`);
		}
		for (const code of clone.querySelectorAll("code")) {
			if (code.textContent && !code.textContent.includes("\n")) {
				code.replaceWith(`\`${code.textContent}\``);
			}
		}
		for (let level = 1; level <= 6; level++) {
			const hashes = "#".repeat(level);
			for (const h of clone.querySelectorAll(`h${level}`)) {
				h.replaceWith(`\n${hashes} ${(h.textContent ?? "").trim()}\n`);
			}
		}
		for (const br of clone.querySelectorAll("br")) {
			br.replaceWith("\n");
		}
		for (const li of clone.querySelectorAll("li")) {
			li.prepend("- ");
			li.append("\n");
		}
		for (const tr of clone.querySelectorAll("tr")) {
			const cells = [...tr.querySelectorAll("th, td")].map((c) => (c.textContent ?? "").trim());
			if (cells.length > 0) tr.replaceWith(`${cells.join(" | ")}\n`);
		}
		for (const a of clone.querySelectorAll("a[href]")) {
			const href = a.getAttribute("href") ?? "";
			const label = (a.textContent ?? "").trim();
			if (label && /^https?:\/\//.test(href) && label !== href) {
				a.replaceWith(`[${label}](${href})`);
			}
		}
		for (const block of clone.querySelectorAll("p, div, section, article, blockquote, ul, ol, hr")) {
			block.append("\n\n");
		}
		return (clone.textContent || "")
			.replace(/\r\n/g, "\n")
			.replace(/[ \t]+\n/g, "\n")
			.replace(/\n{3,}/g, "\n\n")
			.trim();
	};

	const url = location.href;
	const title = document.title || "";
	const inputEl = findFirst(cfg.inputSelectors);
	const inputText = inputEl
		? (inputEl instanceof HTMLTextAreaElement || inputEl instanceof HTMLInputElement ? inputEl.value : inputEl.innerText || "").trim()
		: "";

	// Detect anti-bot / human-verification interstitials without interacting with them.
	const hasChallenge =
		/just a moment|verify you are human|checking your browser|安全验证|人机验证/i.test(title) ||
		!!document.querySelector("iframe[src*='challenges.cloudflare.com'], #challenge-running, #cf-challenge-running");

	const urlNeedsLogin = cfg.loginUrlPatterns.some((pat) => url.toLowerCase().includes(pat.toLowerCase()));
	const domNeedsLogin = !inputEl && cfg.loginDomSelectors.some((sel) => !!findFirst([sel]));
	const modalBlocking = cfg.loginDomSelectors.some((sel) => {
		const el = findFirst([sel]);
		return !!el && (el.closest("[role='dialog'], [class*='modal']") !== null || !inputEl);
	});

	const isStreaming = cfg.stopSelectors.some((sel) => !!findFirst([sel]));
	const hasUserTurn = cfg.userTurnSelectors.some((sel) => !!findFirst([sel]));

	let assistantNodes: Element[] = [];
	for (const sel of cfg.assistantSelectors) {
		try {
			const found = [...document.querySelectorAll(sel)].filter((el) => isVisible(el));
			if (found.length > 0) {
				assistantNodes = found;
				break;
			}
		} catch {
			/* ignore */
		}
	}
	const lastNode = assistantNodes.at(-1);
	const latestReply = lastNode ? serializeMarkdown(lastNode) : "";

	return {
		url,
		title,
		hasInput: !!inputEl,
		hasUserTurn,
		hasChallenge,
		hasLoginGate: urlNeedsLogin || domNeedsLogin || modalBlocking,
		isStreaming,
		assistantCount: assistantNodes.length,
		latestReply,
		inputText,
	};
}

/** Injected into the target tab: fills the chat box (textarea or contenteditable) and triggers send. */
async function fillAndSubmitPrompt(cfg: {
	prompt: string;
	usesUrlQuery: boolean;
	inputSelectors: string[];
	sendSelectors: string[];
}): Promise<{ submitted: boolean; autoStarted: boolean }> {
	const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
	const isVisible = (el: Element | null): el is HTMLElement => {
		if (!el || !(el instanceof HTMLElement)) return false;
		const rect = el.getBoundingClientRect();
		if (rect.width === 0 && rect.height === 0) return false;
		const style = getComputedStyle(el);
		return style.visibility !== "hidden" && style.display !== "none";
	};
	const findFirst = (selectors: string[]): HTMLElement | null => {
		for (const sel of selectors) {
			try {
				for (const el of document.querySelectorAll(sel)) {
					if (isVisible(el)) return el;
				}
			} catch {
				/* ignore */
			}
		}
		return null;
	};

	const inputEl = findFirst(cfg.inputSelectors);
	if (!inputEl) return { submitted: false, autoStarted: false };

	const readVal = () =>
		(inputEl instanceof HTMLTextAreaElement || inputEl instanceof HTMLInputElement ? inputEl.value : inputEl.innerText || "").trim();

	// If `?q=` already populated the input (or already submitted it so input is now empty while a turn exists),
	// avoid duplicating the text.
	const existing = readVal();
	if (!existing || (!cfg.usesUrlQuery && existing !== cfg.prompt.trim())) {
		inputEl.focus();
		if (inputEl instanceof HTMLTextAreaElement || inputEl instanceof HTMLInputElement) {
			const proto = inputEl instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
			const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
			if (setter) setter.call(inputEl, cfg.prompt);
			else inputEl.value = cfg.prompt;
			inputEl.dispatchEvent(new InputEvent("input", { bubbles: true, data: cfg.prompt, inputType: "insertText" }));
			inputEl.dispatchEvent(new Event("change", { bubbles: true }));
		} else {
			// ContentEditable (ProseMirror / Lexical / Quill): use native insertText command so framework state updates.
			const sel = window.getSelection();
			if (sel) {
				const range = document.createRange();
				range.selectNodeContents(inputEl);
				sel.removeAllRanges();
				sel.addRange(range);
			}
			document.execCommand("insertText", false, cfg.prompt);
			if (!readVal()) {
				const dt = new DataTransfer();
				dt.setData("text/plain", cfg.prompt);
				inputEl.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: dt }));
			}
		}
		await wait(320);
	}

	// Click explicit send button if present
	let sendBtn = findFirst(cfg.sendSelectors);
	// DeepSeek composer has multiple .ds-icon-button icons (search/think toggles + send arrow at the end);
	// pick the last enabled button inside the input's composer container if multiple match.
	if (!sendBtn) {
		const container = inputEl.closest("form, fieldset, [class*='input'], [class*='composer'], [class*='editor']") ?? inputEl.parentElement;
		if (container) {
			const btns = [...container.querySelectorAll("button:not([disabled]), div[role='button']:not([aria-disabled='true'])")].filter(isVisible);
			sendBtn = btns.at(-1) ?? null;
		}
	} else if (cfg.sendSelectors[0]?.includes("ds-icon-button")) {
		const allBtns = [...document.querySelectorAll(cfg.sendSelectors[0])].filter(isVisible);
		if (allBtns.length > 1) sendBtn = allBtns.at(-1)!;
	}

	if (sendBtn) {
		sendBtn.click();
		await wait(450);
	}

	// Fallback: if input still holds the prompt text, dispatch Enter keydown on the input element.
	if (readVal().length > 0) {
		inputEl.focus();
		const enterInit: KeyboardEventInit = { key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true, cancelable: true };
		inputEl.dispatchEvent(new KeyboardEvent("keydown", enterInit));
		inputEl.dispatchEvent(new KeyboardEvent("keypress", enterInit));
		inputEl.dispatchEvent(new KeyboardEvent("keyup", enterInit));
		await wait(350);
	}

	return { submitted: true, autoStarted: Boolean(cfg.usesUrlQuery && !existing) };
}

export function resolveAiChatAdapter(toolId: string): AiChatAdapter | undefined {
	const prefix = toolId.replace(/-ask$/, "") as AiChatProviderId;
	return AI_CHAT_ADAPTERS[prefix];
}

export async function runAiChatTool(
	tool: SiteTool,
	args: Record<string, string>,
	signal?: AbortSignal,
): Promise<Omit<SiteToolResult, "toolId" | "durationMs">> {
	const adapter = resolveAiChatAdapter(tool.id);
	if (!adapter) throw new Error(`未知的 AI 对话站点工具：${tool.id}`);

	const prompt = (args.prompt || args.query || "").trim();
	if (!prompt) {
		throw new Error(bi("请提供要发送给 AI 的问题（prompt 参数）", "Please provide a prompt to send"));
	}
	const keepOpenRequested = args.keepOpen === "true" || args.keepOpen === "1";

	const targetUrl = adapter.entryUrl(prompt);
	const usedUrlQuery = Boolean(adapter.usesUrlQuery && prompt.length <= 1200);
	const tab = await chrome.tabs.create({ url: targetUrl, active: false });
	const tabId = tab.id!;
	void groupAgentTab(tabId);

	let keepTabOpen = keepOpenRequested;
	const closeTab = () => chrome.tabs.remove(tabId).catch(() => {});
	const onAbort = () => {
		if (!keepTabOpen) void closeTab();
	};
	signal?.addEventListener("abort", onAbort, { once: true });

	const probe = async (): Promise<PageProbeState | undefined> => {
		const [res] = await chrome.scripting.executeScript({
			target: { tabId },
			func: probeChatPage,
			args: [
				{
					inputSelectors: adapter.inputSelectors,
					stopSelectors: adapter.stopSelectors,
					assistantSelectors: adapter.assistantSelectors,
					userTurnSelectors: adapter.userTurnSelectors ?? [],
					stripSelectors: adapter.stripSelectors,
					loginUrlPatterns: adapter.loginUrlPatterns,
					loginDomSelectors: adapter.loginDomSelectors,
				},
			],
		});
		return res?.result as PageProbeState | undefined;
	};

	try {
		await waitForTabLoad(tabId, 25_000);

		// 1. Wait until either the chat input is mounted, auto-query streaming started, or a login/challenge gate is detected.
		const readyDeadline = Date.now() + READY_TIMEOUT_MS;
		let state = await probe();
		while (Date.now() < readyDeadline) {
			if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
			if (state?.hasChallenge || state?.hasLoginGate) break;
			if (state?.hasInput || state?.isStreaming || (usedUrlQuery && (state?.assistantCount ?? 0) > 0)) break;
			await sleep(450);
			state = await probe();
		}

		if (state?.hasChallenge) {
			keepTabOpen = true;
			await chrome.tabs.update(tabId, { active: true }).catch(() => {});
			return {
				url: state.url || targetUrl,
				title: `${adapter.name} · ${bi("需完成页面验证", "Verification Required")}`,
				items: [],
				tabId,
				text: bi(
					`已在标签页中打开 ${adapter.name}，站点当前触发了浏览器人机验证页。已为你切到该标签页，请手动完成验证后再重试调用。`,
					`Opened ${adapter.name} in a tab, which is showing a human verification check. Please complete it in the opened tab and retry.`,
				),
			};
		}

		if (state?.hasLoginGate) {
			keepTabOpen = true;
			await chrome.tabs.update(tabId, { active: true }).catch(() => {});
			return {
				url: state.url || targetUrl,
				title: `${adapter.name} · ${bi("请先登录", "Sign-in Required")}`,
				items: [],
				tabId,
				text: bi(
					`已在标签页中打开 ${adapter.name}，但当前浏览器尚未登录该账号。已为你保留并打开该标签页，请完成登录后再重新提问。`,
					`Opened ${adapter.name}, but you are not signed in yet. Please sign in on the opened tab and try again.`,
				),
			};
		}

		// For `?q=` deep-linked sites (ChatGPT, Claude, Perplexity, Grok), give auto-submission a brief moment
		// to kick in before deciding whether we need to manually fill/click Send.
		if (usedUrlQuery && !state?.isStreaming && (state?.assistantCount ?? 0) === 0 && !state?.hasUserTurn && !state?.inputText) {
			await sleep(1000);
			state = await probe();
		}

		// 2. Capture baseline assistant state and submit prompt if `?q=` did not already auto-submit.
		const baselineCount = usedUrlQuery ? 0 : (state?.assistantCount ?? 0);
		const baselineReply = usedUrlQuery ? "" : (state?.latestReply ?? "");

		const alreadyRunningFromUrl =
			usedUrlQuery &&
			(Boolean(state?.isStreaming) || Boolean(state?.hasUserTurn) || ((state?.assistantCount ?? 0) > 0 && Boolean(state?.latestReply)));

		if (!alreadyRunningFromUrl) {
			const [sub] = await chrome.scripting.executeScript({
				target: { tabId },
				func: fillAndSubmitPrompt,
				args: [
					{
						prompt,
						usesUrlQuery: usedUrlQuery,
						inputSelectors: adapter.inputSelectors,
						sendSelectors: adapter.sendSelectors,
					},
				],
			});
			if (!sub?.result?.submitted && !usedUrlQuery) {
				keepTabOpen = true;
				await chrome.tabs.update(tabId, { active: true }).catch(() => {});
				return {
					url: state?.url || targetUrl,
					title: `${adapter.name} · ${bi("未找到输入框", "Input Not Ready")}`,
					items: [],
					tabId,
					text: bi(
						`已打开 ${adapter.name}，但未能定位到对话输入框（可能尚未登录或页面仍在加载）。已为你保留该标签页以便检查。`,
						`Opened ${adapter.name}, but could not locate the chat input (you may need to sign in). Left the tab open for inspection.`,
					),
				};
			}
		}

		// 3. Poll until a new assistant response finishes streaming and stabilizes.
		const streamDeadline = Date.now() + STREAM_TIMEOUT_MS;
		let lastReply = "";
		let stablePolls = 0;
		let finalUrl = state?.url || targetUrl;

		while (Date.now() < streamDeadline) {
			if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
			await sleep(POLL_INTERVAL_MS);
			const cur = await probe();
			if (!cur) continue;
			finalUrl = cur.url || finalUrl;

			if (cur.hasChallenge || cur.hasLoginGate) {
				keepTabOpen = true;
				await chrome.tabs.update(tabId, { active: true }).catch(() => {});
				return {
					url: finalUrl,
					title: `${adapter.name} · ${bi("需要登录或验证", "Action Required")}`,
					items: [],
					tabId,
					text: bi(
						`${adapter.name} 在发送消息时弹出了登录或验证提示，已为你打开该标签页，请完成后再试。`,
						`${adapter.name} requested sign-in or verification after submitting. Left the tab open so you can complete it.`,
					),
				};
			}

			const hasNewTurn = cur.assistantCount > baselineCount || (cur.latestReply.length > 0 && cur.latestReply !== baselineReply);
			if (!hasNewTurn || !cur.latestReply) {
				stablePolls = 0;
				continue;
			}

			if (cur.isStreaming) {
				lastReply = cur.latestReply;
				stablePolls = 0;
				continue;
			}

			if (cur.latestReply === lastReply) {
				stablePolls++;
				if (stablePolls >= STABLE_POLLS_REQUIRED) {
					const trimmed = cur.latestReply.slice(0, MAX_REPLY_CHARS);
					return {
						url: finalUrl,
						title: `${adapter.name} · ${bi("对话回复", "AI Reply")}`,
						items: [],
						...(keepTabOpen ? { tabId } : {}),
						text: `【${adapter.name} 回复】（${finalUrl}）：\n\n${trimmed}`,
					};
				}
			} else {
				lastReply = cur.latestReply;
				stablePolls = 1;
			}
		}

		// Timeout fallback: if partial streaming reply was captured, return what arrived so far rather than failing empty.
		if (lastReply) {
			const trimmed = lastReply.slice(0, MAX_REPLY_CHARS);
			return {
				url: finalUrl,
				title: `${adapter.name} · ${bi("部分回复（超时截断）", "Partial Reply")}`,
				items: [],
				...(keepTabOpen ? { tabId } : {}),
				text: bi(
					`【${adapter.name} 回复（生成耗时较长，已返回当前生成内容）】（${finalUrl}）：\n\n${trimmed}`,
					`[${adapter.name} Partial Reply — timed out waiting for completion] (${finalUrl}):\n\n${trimmed}`,
				),
			};
		}

		keepTabOpen = true;
		return {
			url: finalUrl,
			title: `${adapter.name} · ${bi("等待回复超时", "Timed Out")}`,
			items: [],
			tabId,
			text: bi(
				`等待 ${adapter.name} 回复超时，已保留后台标签页（tabId=${tabId}，${finalUrl}），你可以切过去查看或用 browser_snapshot 读取。`,
				`Timed out waiting for ${adapter.name} to respond. Kept tab ${tabId} (${finalUrl}) open so you can inspect it or read via browser_snapshot.`,
			),
		};
	} finally {
		signal?.removeEventListener("abort", onAbort);
		if (!keepTabOpen) {
			await closeTab();
		}
	}
}
