// Web AI chat driver: directly forwards user prompts from TokenyTab's chat composer to logged-in
// web AI chat sessions (ChatGPT, Claude, Gemini, DeepSeek, Kimi, Qwen, Doubao, Perplexity, Grok),
// reuses the same tab across multi-turn follow-ups in a conversation, and streams live thinking +
// Markdown text back into TokenyTab's chat view in real time.
// Never reverse-engineers private web APIs or bypasses anti-bot/login gates; if sign-in or human
// verification is needed, brings the tab forward and waits for the user to confirm completion.
import { groupAgentTab, sleep, waitForTabLoad } from "../browserOps";
import { bi, getLocale, type Locale } from "../i18n";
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

export interface AiChatTargetMeta {
	id: AiChatProviderId;
	name: string;
	nameEn: string;
	domain: string;
	color: string;
	icon: string;
	region: "global" | "cn";
}

export interface AiChatAdapter extends AiChatTargetMeta {
	entryUrl: (prompt: string) => string;
	/**
	 * True when entryUrl embeds `?q=` (for prompts <= 1200 chars) and the site sends that prompt by itself on load
	 * (measured: Perplexity). Sites that only prefill the box (Claude, ChatGPT: about 1.6s after load, with Chinese
	 * punctuation turned half-width) or ask the user to confirm (Grok) must not use it: a late prefill lands next to
	 * the prompt we type, and both go out in one message.
	 */
	usesUrlQuery?: boolean;
	inputSelectors: string[];
	sendSelectors: string[];
	stopSelectors: string[];
	assistantSelectors: string[];
	/** Selectors for collapsible reasoning / chain-of-thought blocks inside the latest turn. */
	thinkSelectors: string[];
	/** Optional selectors indicating the user's prompt bubble/heading is already rendered on screen. */
	userTurnSelectors?: string[];
	/** Selectors stripped before serializing an assistant turn (thinking traces, copy buttons, toolbars). */
	stripSelectors: string[];
	/** URL substrings indicating an unauthenticated login redirect. */
	loginUrlPatterns: string[];
	/** Modal/gate selectors indicating sign-in popped up and blocked chatting. */
	loginDomSelectors: string[];
	/**
	 * The composer renders before the page can send: clicks in the first seconds after load do nothing and the prompt
	 * stays in the box (Qwen). Click send again every this many ms while the prompt is still there and nothing started.
	 * Only for sites that empty the box as soon as they take a message, so a repeat click cannot send twice.
	 */
	resubmitEveryMs?: number;
}

const COMMON_STRIP = [
	"button",
	"svg",
	"style",
	"script",
	"noscript",
	"[role='toolbar']",
	// Screen-reader-only copies of the turn (Claude's "Claude responded: …" heading repeats the whole reply).
	".sr-only",
	"time",
	"[data-testid*='copy']",
	"[class*='copy-btn']",
	"[class*='code-header'] button",
];

export const AI_CHAT_ADAPTERS: Record<AiChatProviderId, AiChatAdapter> = {
	chatgpt: {
		id: "chatgpt",
		name: "ChatGPT",
		nameEn: "ChatGPT",
		domain: "chatgpt.com",
		color: "#10a37f",
		icon: "G",
		region: "global",
		entryUrl: () => "https://chatgpt.com/",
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
			// "正在思考" status shown before the first token arrives.
			"[data-response-starting]",
			".result-streaming",
		],
		assistantSelectors: [
			"h4[data-conversation-role='assistant'] + div",
			"[data-message-author-role='assistant'] .markdown",
			"article[data-turn='assistant'] .markdown",
			"[data-message-author-role='assistant']",
		],
		thinkSelectors: [
			"article[data-turn='assistant'] [class*='thought']",
			"[data-message-author-role='assistant'] [class*='thought']",
		],
		userTurnSelectors: ["h4[data-conversation-role='user']", "[data-message-author-role='user']", "article[data-turn='user']"],
		stripSelectors: [...COMMON_STRIP, "[data-markdown-copy='exclude']", "[data-message-author-role='assistant'] [class*='thought']"],
		loginUrlPatterns: ["auth.openai.com", "/auth/login"],
		loginDomSelectors: [
			"[data-testid='modal-expired-session']",
			"[data-testid='login-button'][data-modal='true']",
			"dialog [data-testid='login-button']",
		],
	},
	claude: {
		id: "claude",
		name: "Claude",
		nameEn: "Claude",
		domain: "claude.ai",
		color: "#d97757",
		icon: "C",
		region: "global",
		entryUrl: () => "https://claude.ai/new",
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
			"[data-testid='assistant-message']",
			".font-claude-response",
			".font-claude-message",
			"div[data-is-streaming] [class*='claude']",
		],
		thinkSelectors: ["[data-testid*='thinking']"],
		userTurnSelectors: ["[data-testid='user-message']"],
		stripSelectors: [...COMMON_STRIP, "[data-testid*='thinking']"],
		loginUrlPatterns: ["/login", "accounts.google.com"],
		loginDomSelectors: ["input[type='email'][name='email']", "input[type='email']", "form[action*='login']", "[data-testid*='login']"],
	},
	gemini: {
		id: "gemini",
		name: "Gemini",
		nameEn: "Gemini",
		domain: "gemini.google.com",
		color: "#4285f4",
		icon: "Gm",
		region: "global",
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
		thinkSelectors: ["model-response model-thoughts", "model-thoughts"],
		stripSelectors: [...COMMON_STRIP, "model-thoughts", "[class*=' model-thoughts']"],
		loginUrlPatterns: ["accounts.google.com", "ServiceLogin"],
		loginDomSelectors: [
			"a[href*='accounts.google.com/ServiceLogin']",
			"a[href*='ServiceLogin']",
			"a[aria-label*='Sign in']",
			"a[aria-label*='登录']",
		],
	},
	deepseek: {
		id: "deepseek",
		name: "DeepSeek",
		nameEn: "DeepSeek",
		domain: "chat.deepseek.com",
		color: "#4d6bfe",
		icon: "DS",
		region: "global",
		entryUrl: () => "https://chat.deepseek.com/",
		inputSelectors: [
			"textarea#chat-input",
			"textarea[placeholder*='DeepSeek']",
			"textarea[placeholder*='发送消息']",
			"textarea[placeholder*='Message']",
			"textarea",
		],
		sendSelectors: [
			"div[role='button'].ds-button--filled.ds-button--circle:not(.ds-button--disabled):not([aria-disabled='true'])",
			"button[aria-label*='Send']:not([disabled])",
			"button[aria-label*='发送']:not([disabled])",
		],
		stopSelectors: [
			// While answering, the send button turns into the stop button (square icon) and the box is empty. The same
			// button is enabled with text in the box before sending, so an enabled button alone does not mean busy.
			"div:has(> div > textarea:placeholder-shown) div[role='button'].ds-button--circle:not(.ds-button--disabled)",
			"div[role='button'].ds-button--circle:not(.ds-button--disabled):has(path[d^='M2 4.88'])",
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
		thinkSelectors: [".ds-think-content", "[class*='think-content']"],
		stripSelectors: [...COMMON_STRIP, ".ds-think-content", "[class*='think-content']"],
		loginUrlPatterns: ["/sign_in", "/login"],
		loginDomSelectors: [".ds-sign-in-form", "input[type='password']"],
	},
	kimi: {
		id: "kimi",
		name: "Kimi",
		nameEn: "Kimi",
		domain: "www.kimi.com",
		color: "#111111",
		icon: "K",
		region: "cn",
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
			".send-button-container.stop",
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
		thinkSelectors: ["[class*='thinking-container']", "[class*='thinking-process']"],
		stripSelectors: [...COMMON_STRIP, "[class*='thinking-container']", "[class*='thinking-process']", "[class*='search-process']"],
		loginUrlPatterns: ["/login"],
		loginDomSelectors: ["[class*='login-modal']", "[class*='auth-modal']"],
	},
	qwen: {
		id: "qwen",
		name: "Qwen",
		nameEn: "Qwen",
		domain: "chat.qwen.ai",
		color: "#615ced",
		icon: "Qw",
		region: "global",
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
			".qwen-chat-message-assistant .response-message-content.phase-answer",
			".qwen-chat-message-assistant .response-message-content",
			"#response-content-container .markdown-prose",
			".markdown-prose",
		],
		thinkSelectors: ["details[type='reasoning']", "details.thinking", "[class*='thinking-container']"],
		stripSelectors: [
			...COMMON_STRIP,
			"details[type='reasoning']",
			"details.thinking",
			"[class*='thinking-container']",
			"[class*='reasoning-']",
		],
		userTurnSelectors: [".qwen-chat-message-user"],
		loginUrlPatterns: ["/auth"],
		// Signed out, Qwen first asks for the visitor's age in a modal and drops anything sent until it is answered.
		loginDomSelectors: [".age-confirmation-modal", ".auth-page", "form input[type='password']"],
		// Measured: a send clicked within ~1s of load is dropped; from ~3s on it goes through and the box empties in ≤1.3s.
		resubmitEveryMs: 2_000,
	},
	doubao: {
		id: "doubao",
		name: "豆包",
		nameEn: "Doubao",
		domain: "www.doubao.com",
		color: "#1664ff",
		icon: "豆",
		region: "cn",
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
		thinkSelectors: ["[data-testid='think_block_container']", "[class*='think-block']"],
		stripSelectors: [
			...COMMON_STRIP,
			"[data-testid='think_block_container']",
			"[class*='think-block']",
			"[data-testid='message_action_bar']",
		],
		loginUrlPatterns: ["/login", "passport.", "from_logout"],
		loginDomSelectors: ["[data-testid*='login_modal']", "[class*='login-modal']"],
	},
	perplexity: {
		id: "perplexity",
		name: "Perplexity",
		nameEn: "Perplexity",
		domain: "www.perplexity.ai",
		color: "#20808d",
		icon: "Px",
		region: "global",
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
			"button[aria-label='提交']:not([disabled])",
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
		thinkSelectors: [],
		userTurnSelectors: ["h1", "[data-testid='query-title']"],
		stripSelectors: [...COMMON_STRIP],
		loginUrlPatterns: ["/login", "/api/auth/signin"],
		loginDomSelectors: ["[data-testid='login-modal']"],
	},
	grok: {
		id: "grok",
		name: "Grok",
		nameEn: "Grok",
		domain: "grok.com",
		color: "#111111",
		icon: "Gk",
		region: "global",
		entryUrl: () => "https://grok.com/",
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
			"[data-testid='assistant-message'] [class*='sd:space-y']",
			"[data-testid='assistant-message']",
			".message-bubble .response-content-markdown",
			".response-content-markdown",
			"[class*='items-start'] .prose",
			"div[dir='auto'].markdown",
			".prose",
		],
		userTurnSelectors: ["[data-testid='user-message']"],
		thinkSelectors: ["[class*='thinking-container']", "details"],
		stripSelectors: [...COMMON_STRIP, "[class*='thinking-container']", "details"],
		loginUrlPatterns: ["accounts.x.ai", "/sign-in", "x.com/i/flow/login"],
		loginDomSelectors: [
			"a[href*='accounts.x.ai/sign-in']",
			"a[href*='/sign-in']",
			"button[aria-label*='Sign in']",
			"button[aria-label*='登录']",
		],
	},
};

const ZH_ORDER: AiChatProviderId[] = ["deepseek", "doubao", "kimi", "qwen", "chatgpt", "claude", "gemini", "perplexity", "grok"];
const EN_ORDER: AiChatProviderId[] = ["chatgpt", "claude", "gemini", "perplexity", "grok", "deepseek", "qwen", "kimi", "doubao"];

export function listAiChatTargets(locale: Locale = getLocale()): AiChatTargetMeta[] {
	const ids = locale === "en" ? EN_ORDER : ZH_ORDER;
	return ids.map((id) => AI_CHAT_ADAPTERS[id]);
}

export function isAiChatProviderId(id: string | undefined): id is AiChatProviderId {
	return Boolean(id && id in AI_CHAT_ADAPTERS);
}

export function aiChatDisplayName(id: string, locale: Locale = getLocale()): string {
	const a = isAiChatProviderId(id) ? AI_CHAT_ADAPTERS[id] : undefined;
	if (!a) return id;
	return locale === "en" ? a.nameEn : a.name;
}

export function resolveAiChatAdapter(toolOrChatId: string): AiChatAdapter | undefined {
	const prefix = toolOrChatId.replace(/-ask$/, "");
	return isAiChatProviderId(prefix) ? AI_CHAT_ADAPTERS[prefix] : undefined;
}

const MAX_REPLY_CHARS = 24_000;
const READY_TIMEOUT_MS = 14_000;
/** Nothing arrived and the site shows no generating indicator for this long: give up waiting. */
const STREAM_IDLE_TIMEOUT_MS = 120_000;
/** The site still shows it is generating but the reply has not changed for this long (long reasoning, research). */
const STREAM_STALL_TIMEOUT_MS = 10 * 60_000;
/** Hard cap for one turn, so a stop selector matching something unrelated cannot hold the turn forever. */
const STREAM_MAX_MS = 30 * 60_000;
/** After opening a `?q=` entry URL, how long the site gets to send the prompt itself before we submit it. */
const URL_AUTOSTART_GRACE_MS = 3_000;
/**
 * After sending, how long the prompt may stay in the input box of a background tab before the tab is shown. Background
 * tabs get no animation frames and Gemini only finishes sending once one runs (observed 10–22s, sometimes never);
 * the other sites empty the box within a second.
 */
const SUBMIT_CONFIRM_MS = 5_000;
/** Then, with the tab brought to the front, how long before the send counts as swallowed. */
const SUBMIT_CONFIRM_VISIBLE_MS = 8_000;
/** Fast ~6fps poll while streaming so tokens appear smoothly in real time inside TokenyTab's chat view. */
const LIVE_POLL_MS = 160;
/** Require ~1.6s of non-streaming stability with unchanged reply text before finishing the turn. */
const STABLE_POLLS_REQUIRED = 10;

interface PageProbeState {
	url: string;
	title: string;
	hasInput: boolean;
	hasUserTurn: boolean;
	hasChallenge: boolean;
	hasLoginGate: boolean;
	hasSignInLink: boolean;
	isStreaming: boolean;
	assistantCount: number;
	thinkCount: number;
	latestThinking: string;
	latestReply: string;
	inputText: string;
}

/** Injected into the target tab: inspects page state and serializes the latest thinking + assistant turn to Markdown. */
function probeChatPage(cfg: {
	inputSelectors: string[];
	stopSelectors: string[];
	assistantSelectors: string[];
	thinkSelectors: string[];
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
				/* ignore invalid selector */
			}
		}
		return null;
	};

	/**
	 * Rebuilds Markdown from the rendered reply: GFM tables (header + `---` row, so they render as tables), numbered and
	 * nested lists, bold/italic/strike, links, images, code and KaTeX source. Walks the live node (not a clone) so
	 * `white-space: pre-wrap` text keeps its line breaks.
	 */
	const serializeMarkdown = (root: Element, strips: string[]): string => {
		const stripped = (el: Element) =>
			strips.some((sel) => {
				try {
					return el.matches(sel);
				} catch {
					return false;
				}
			});
		const keepsBreaks = new Map<Element, boolean>();
		const preservesWhitespace = (el: Element | null): boolean => {
			if (!el) return false;
			let keep = keepsBreaks.get(el);
			if (keep === undefined) {
				const ws = getComputedStyle(el).whiteSpace;
				keep = ws.startsWith("pre") || ws === "break-spaces";
				keepsBreaks.set(el, keep);
			}
			return keep;
		};
		const block = (s: string) => `\n\n${s.trim()}\n\n`;
		const oneLine = (s: string) => s.replace(/\s*\n+\s*/g, " ").trim();

		const walk = (node: Node): string => {
			if (node.nodeType === Node.TEXT_NODE) {
				const text = node.textContent ?? "";
				return preservesWhitespace(node.parentElement) ? text : text.replace(/\s+/g, " ");
			}
			if (!(node instanceof Element) || stripped(node)) return "";
			const kids = () => [...node.childNodes].map(walk).join("");
			const tag = node.tagName.toLowerCase();

			if (node.classList.contains("katex")) {
				const tex = node.querySelector("annotation[encoding='application/x-tex']")?.textContent?.trim();
				if (tex) return node.closest(".katex-display") ? block(`$$\n${tex}\n$$`) : `$${tex}$`;
			}
			switch (tag) {
				case "pre": {
					const code = node.querySelector("code");
					const lang = code?.className.match(/language-([\w+#-]+)/)?.[1] ?? node.getAttribute("data-language") ?? "";
					const raw = (code ?? node).textContent?.replace(/\n+$/, "") ?? "";
					return block(`\`\`\`${lang}\n${raw}\n\`\`\``);
				}
				case "code": {
					const text = node.textContent ?? "";
					if (text.includes("\n")) return block(`\`\`\`\n${text.replace(/\n+$/, "")}\n\`\`\``);
					const fence = text.includes("`") ? "``" : "`";
					return text ? `${fence}${text}${fence}` : "";
				}
				case "strong":
				case "b": {
					const inner = kids().trim();
					return inner ? `**${inner}**` : "";
				}
				case "em":
				case "i": {
					const inner = kids().trim();
					return inner ? `*${inner}*` : "";
				}
				case "del":
				case "s": {
					const inner = kids().trim();
					return inner ? `~~${inner}~~` : "";
				}
				case "a": {
					const href = node.getAttribute("href") ?? "";
					const label = oneLine(kids());
					return label && /^https?:\/\//.test(href) && label !== href ? `[${label}](${href})` : label;
				}
				case "img": {
					const src = node.getAttribute("src") ?? "";
					return /^https?:\/\//.test(src) ? `![${node.getAttribute("alt") ?? ""}](${src})` : "";
				}
				case "br":
					return "\n";
				case "hr":
					return block("---");
				case "h1":
				case "h2":
				case "h3":
				case "h4":
				case "h5":
				case "h6":
					return block(`${"#".repeat(Number(tag[1]))} ${oneLine(kids())}`);
				case "blockquote":
					return block(
						kids()
							.trim()
							.split("\n")
							.map((line) => (line ? `> ${line}` : ">"))
							.join("\n"),
					);
				case "ul":
				case "ol": {
					let n = Number(node.getAttribute("start") ?? 1) || 1;
					const items = [...node.children]
						.filter((li) => li.tagName === "LI" && !stripped(li))
						.map((li) => {
							const marker = tag === "ol" ? `${n++}. ` : "- ";
							const indent = " ".repeat(marker.length);
							// Paragraphs inside an item stay tight; nested lists are indented under the item's text.
							const body = [...li.childNodes].map(walk).join("").trim().replace(/\n{2,}/g, "\n");
							return marker + body.split("\n").map((line, i) => (i && line ? indent + line : line)).join("\n");
						});
					return block(items.join("\n"));
				}
				case "table": {
					const rows = [...node.querySelectorAll("tr")]
						.map((tr) => [...tr.children].filter((c) => c.tagName === "TH" || c.tagName === "TD").map((c) => oneLine(walk(c)).replace(/\|/g, "\\|")))
						.filter((cells) => cells.length > 0);
					if (rows.length === 0) return "";
					const cols = Math.max(...rows.map((r) => r.length));
					const line = (cells: string[]) => `| ${Array.from({ length: cols }, (_, i) => cells[i] ?? "").join(" | ")} |`;
					return block([line(rows[0]), line(Array(cols).fill("---")), ...rows.slice(1).map(line)].join("\n"));
				}
				case "p":
				case "div":
				case "section":
				case "article":
				case "figure":
				case "details":
					return block(kids());
				default:
					return kids();
			}
		};

		return walk(root)
			.replace(/\r\n/g, "\n")
			.replace(/[ \t]+\n/g, "\n")
			.replace(/\n{3,}/g, "\n\n")
			.trim();
	};

	// Hidden tabs get no animation frames: run the ones the page queued (webchat-frames.js, main world) before reading,
	// so text a site renders on the next frame shows up now. Listeners run synchronously across worlds.
	document.dispatchEvent(new Event("tokenytab:frame"));
	const url = location.href;
	const title = document.title || "";
	const inputEl = findFirst(cfg.inputSelectors);
	const inputText = inputEl
		? (inputEl instanceof HTMLTextAreaElement || inputEl instanceof HTMLInputElement ? inputEl.value : inputEl.innerText || "").trim()
		: "";

	const hasChallenge =
		/just a moment|verify you are human|checking your browser|安全验证|人机验证/i.test(title) ||
		!!document.querySelector("iframe[src*='challenges.cloudflare.com'], #challenge-running, #cf-challenge-running");

	const urlNeedsLogin = cfg.loginUrlPatterns.some((pat) => url.toLowerCase().includes(pat.toLowerCase()));
	const hasSignInLink = cfg.loginDomSelectors.some((sel) => !!findFirst([sel]));
	const domNeedsLogin = !inputEl && hasSignInLink;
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
	const latestReply = lastNode ? serializeMarkdown(lastNode, cfg.stripSelectors) : "";

	let thinkNodes: Element[] = [];
	for (const sel of cfg.thinkSelectors) {
		try {
			const found = [...document.querySelectorAll(sel)];
			if (found.length > 0) {
				thinkNodes = found;
				break;
			}
		} catch {
			/* ignore */
		}
	}
	const lastThink = thinkNodes.at(-1);
	const latestThinking = lastThink ? serializeMarkdown(lastThink, ["button", "svg", "style", "script", "summary"]) : "";

	return {
		url,
		title,
		hasInput: !!inputEl,
		hasUserTurn,
		hasChallenge,
		hasLoginGate: urlNeedsLogin || domNeedsLogin || modalBlocking,
		hasSignInLink,
		isStreaming,
		assistantCount: assistantNodes.length,
		thinkCount: thinkNodes.length,
		latestThinking,
		latestReply,
		inputText,
	};
}

/**
 * Injected into the target tab: fills the chat box (textarea or contenteditable) and sends it exactly once, with the
 * composer's send button or, when none is found next to the input, a single Enter key press.
 */
async function fillAndSubmitPrompt(cfg: {
	prompt: string;
	inputSelectors: string[];
	sendSelectors: string[];
}): Promise<{ submitted: boolean }> {
	// Hidden tabs run timers at most once a second; message-channel ticks are not throttled, so short waits stay short.
	const wait = (ms: number) => {
		const { promise, resolve } = Promise.withResolvers<void>();
		const end = performance.now() + ms;
		const channel = new MessageChannel();
		channel.port1.onmessage = () => {
			if (performance.now() < end) {
				channel.port2.postMessage(0);
				return;
			}
			channel.port1.close();
			resolve();
		};
		channel.port2.postMessage(0);
		return promise;
	};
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
	if (!inputEl) return { submitted: false };

	const readVal = () =>
		(inputEl instanceof HTMLTextAreaElement || inputEl instanceof HTMLInputElement ? inputEl.value : inputEl.innerText || "").trim();
	const normalize = (s: string) => s.replace(/\s+/g, " ").trim();

	// A `?q=` URL may have prefilled the prompt already; anything else in the box (a draft, a partial prefill) is replaced.
	if (normalize(readVal()) !== normalize(cfg.prompt)) {
		inputEl.focus();
		if (inputEl instanceof HTMLTextAreaElement || inputEl instanceof HTMLInputElement) {
			const proto = inputEl instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
			const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
			if (setter) setter.call(inputEl, cfg.prompt);
			else inputEl.value = cfg.prompt;
			inputEl.dispatchEvent(new InputEvent("input", { bubbles: true, data: cfg.prompt, inputType: "insertText" }));
			inputEl.dispatchEvent(new Event("change", { bubbles: true }));
		} else {
			const sel = window.getSelection();
			if (sel) {
				const range = document.createRange();
				range.selectNodeContents(inputEl);
				sel.removeAllRanges();
				sel.addRange(range);
			}
			// Lexical/ProseMirror pick up the new selection on `selectionchange`, which fires asynchronously: inserting at
			// once appends to the old caret instead of replacing, and reading back at once still sees the old text.
			await wait(50);
			document.execCommand("insertText", false, cfg.prompt);
			await wait(50);
			if (!readVal()) {
				const dt = new DataTransfer();
				dt.setData("text/plain", cfg.prompt);
				inputEl.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: dt }));
			}
		}
		await wait(280);
	}
	if (!readVal()) return { submitted: false };

	// The send button is looked up only in the composer around the input (its nearest ancestors), never page-wide, and
	// never an attach / voice / stop control: the last match in DOM order is the send button on every supported site.
	const NOT_SEND = /attach|upload|file|voice|mic|record|stop|上传|附件|文件|语音|录音|停止/i;
	const isSendCandidate = (el: HTMLElement) =>
		isVisible(el) &&
		!el.contains(inputEl) &&
		!(el as HTMLButtonElement).disabled &&
		el.getAttribute("aria-disabled") !== "true" &&
		!el.querySelector("input[type='file']") &&
		!NOT_SEND.test(`${el.getAttribute("aria-label") ?? ""} ${el.getAttribute("title") ?? ""} ${el.getAttribute("data-testid") ?? ""}`);
	const findSendButton = (): HTMLElement | null => {
		let scope = inputEl.parentElement;
		for (let depth = 0; scope && scope !== document.body && depth < 12; depth++, scope = scope.parentElement) {
			for (const sel of cfg.sendSelectors) {
				try {
					const matches = [...scope.querySelectorAll<HTMLElement>(sel)].filter(isSendCandidate);
					if (matches.length > 0) return matches[matches.length - 1];
				} catch {
					/* ignore invalid selector */
				}
			}
		}
		return null;
	};

	const sendBtn = findSendButton();
	if (sendBtn) {
		sendBtn.click();
	} else {
		inputEl.focus();
		inputEl.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true, cancelable: true }));
	}
	return { submitted: true };
}

/** Injected into the target tab when the user clicks Stop in TokenyTab. */
function clickStopOnPage(stopSelectors: string[]): boolean {
	for (const sel of stopSelectors) {
		try {
			const el = document.querySelector<HTMLElement>(sel);
			if (el) {
				el.click();
				return true;
			}
		} catch {
			/* ignore */
		}
	}
	return false;
}

/** Live background tabs bound to `(sessionId::chatId)` so multi-turn chats continue in the exact same web thread. */
const sessionTabs = new Map<string, number>();

function sessionTabKey(sessionId: string, chatId: AiChatProviderId): string {
	return `${sessionId}::${chatId}`;
}

async function getReusableTab(sessionId: string, adapter: AiChatAdapter): Promise<number | undefined> {
	const key = sessionTabKey(sessionId, adapter.id);
	const existingId = sessionTabs.get(key);
	if (existingId === undefined) return undefined;
	try {
		const tab = await chrome.tabs.get(existingId);
		const url = tab.url ?? "";
		const baseDomain = adapter.domain.replace(/^www\./, "");
		if (tab.id !== undefined && url.includes(baseDomain)) {
			return tab.id;
		}
	} catch {
		/* tab was closed by user */
	}
	sessionTabs.delete(key);
	return undefined;
}

export async function stopSessionAiChat(sessionId: string, chatId?: AiChatProviderId): Promise<void> {
	for (const [key, tabId] of sessionTabs) {
		if (!key.startsWith(`${sessionId}::`)) continue;
		const id = key.split("::")[1] as AiChatProviderId;
		if (chatId && id !== chatId) continue;
		const adapter = AI_CHAT_ADAPTERS[id];
		if (!adapter) continue;
		await chrome.scripting
			.executeScript({ target: { tabId }, func: clickStopOnPage, args: [adapter.stopSelectors] })
			.catch(() => {});
	}
}

export function closeSessionAiChatTabs(sessionId: string): void {
	for (const [key, tabId] of [...sessionTabs.entries()]) {
		if (!key.startsWith(`${sessionId}::`)) continue;
		sessionTabs.delete(key);
		void chrome.tabs
			.get(tabId)
			.then((t) => {
				// Only auto-close if the tab is still in the background; keep it if the user switched to view it.
				if (!t.active) return chrome.tabs.remove(tabId);
			})
			.catch(() => {});
	}
}

export interface StreamAiChatUpdate {
	thinking: string;
	text: string;
	url: string;
	isStreaming: boolean;
}

export interface StreamAiChatOptions {
	/** Conversation ID for multi-turn tab reuse; omit for one-shot stateless tool calls. */
	sessionId?: string;
	chatId: AiChatProviderId;
	prompt: string;
	/** Prior conversation context prepended ONLY when opening a brand-new tab mid-conversation. */
	priorContext?: string;
	/** Close the tab after finishing (default false when `sessionId` is provided so follow-ups reuse the tab). */
	closeOnFinish?: boolean;
	signal?: AbortSignal;
	onUpdate?: (update: StreamAiChatUpdate) => void;
	/** Optional interactive hook when sign-in or human verification is required; returns true once user confirms. */
	onAuthGate?: (info: { tabId: number; siteName: string; kind: "login" | "challenge"; url: string }) => Promise<boolean>;
	/** Called after returning from an interactive auth gate to bring TokenyTab back to the front. */
	onResumeFocus?: () => void;
	/**
	 * The prompt sat unsent in a background tab (Gemini only sends once the tab renders). Without this hook the tab is
	 * brought to the front on its own; with it the user decides: true shows the tab, false gives up this site's reply.
	 * `dismissed` aborts when the send went through on its own while the user was deciding.
	 */
	onBackgroundStall?: (info: { tabId: number; siteName: string }, dismissed: AbortSignal) => Promise<boolean>;
}

export interface StreamAiChatResult {
	chatId: AiChatProviderId;
	siteName: string;
	thinking: string;
	text: string;
	url: string;
	tabId: number;
	aborted?: boolean;
	/** Waiting for the reply timed out: `text` is what had arrived by then and may be incomplete. */
	truncated?: boolean;
}

export async function streamAiChatTurn(options: StreamAiChatOptions): Promise<StreamAiChatResult> {
	const adapter = AI_CHAT_ADAPTERS[options.chatId];
	if (!adapter) throw new Error(`未知的 AI 对话站点：${options.chatId}`);

	const rawPrompt = options.prompt.trim();
	if (!rawPrompt) {
		throw new Error(bi("请输入要发送的内容", "Please enter a message"));
	}

	const reusableTabId = options.sessionId ? await getReusableTab(options.sessionId, adapter) : undefined;
	const isReusedTab = reusableTabId !== undefined;
	const effectivePrompt = !isReusedTab && options.priorContext ? `${options.priorContext}\n\n${rawPrompt}` : rawPrompt;

	let tabId: number;
	let usedUrlQuery = false;
	let targetUrl: string;

	if (isReusedTab) {
		tabId = reusableTabId;
		const existingTab = await chrome.tabs.get(tabId);
		targetUrl = existingTab.url || adapter.entryUrl(effectivePrompt);
		usedUrlQuery = false;
	} else {
		targetUrl = adapter.entryUrl(effectivePrompt);
		usedUrlQuery = Boolean(adapter.usesUrlQuery && effectivePrompt.length <= 1200);
		const created = await chrome.tabs.create({ url: targetUrl, active: false });
		tabId = created.id!;
		void groupAgentTab(tabId);
		if (options.sessionId) {
			sessionTabs.set(sessionTabKey(options.sessionId, adapter.id), tabId);
		}
	}

	let keepTabOpen = options.closeOnFinish === undefined ? Boolean(options.sessionId) : !options.closeOnFinish;

	const onAbort = () => {
		void chrome.scripting
			.executeScript({ target: { tabId }, func: clickStopOnPage, args: [adapter.stopSelectors] })
			.catch(() => {});
	};
	options.signal?.addEventListener("abort", onAbort, { once: true });

	const probe = async (): Promise<PageProbeState | undefined> => {
		const [res] = await chrome.scripting
			.executeScript({
				target: { tabId },
				func: probeChatPage,
				args: [
					{
						inputSelectors: adapter.inputSelectors,
						stopSelectors: adapter.stopSelectors,
						assistantSelectors: adapter.assistantSelectors,
						thinkSelectors: adapter.thinkSelectors,
						userTurnSelectors: adapter.userTurnSelectors ?? [],
						stripSelectors: adapter.stripSelectors,
						loginUrlPatterns: adapter.loginUrlPatterns,
						loginDomSelectors: adapter.loginDomSelectors,
					},
				],
			})
			.catch((err: Error) => {
				if (/error page/i.test(err.message)) {
					throw new Error(`无法连接 ${adapter.name}（${adapter.domain}），请检查网络环境`);
				}
				return [];
			});
		return res?.result as PageProbeState | undefined;
	};

	const handleGateIfNeeded = async (st: PageProbeState | undefined): Promise<PageProbeState | undefined> => {
		if (!st || (!st.hasChallenge && !st.hasLoginGate)) return st;
		keepTabOpen = true;
		await chrome.tabs.update(tabId, { active: true }).catch(() => {});
		const kind = st.hasChallenge ? "challenge" : "login";
		if (!options.onAuthGate) {
			throw new Error(
				kind === "challenge"
					? bi(
							`已打开 ${adapter.name} 标签页，站点需要完成页面人机验证，请手动完成后再发送。`,
							`Opened ${adapter.name} tab: please complete the verification check on the page and try again.`,
						)
					: bi(
							`已打开 ${adapter.name} 标签页：请先登录，或处理页面上的弹窗（如年龄确认），然后再发送。`,
							`Opened ${adapter.name} tab: please sign in or answer the dialog on the page (e.g. age check), then try again.`,
						),
			);
		}
		const confirmed = await options.onAuthGate({ tabId, siteName: adapter.name, kind, url: st.url || targetUrl });
		if (!confirmed) {
			throw new DOMException("Aborted", "AbortError");
		}
		options.onResumeFocus?.();
		await waitForTabLoad(tabId, 15_000).catch(() => {});
		// Wait up to 8s for chat input to appear after login redirect
		const deadline = Date.now() + 8_000;
		let next = await probe();
		while (Date.now() < deadline && !next?.hasInput && !next?.isStreaming) {
			await sleep(400);
			next = await probe();
		}
		return next;
	};

	let lastThinking = "";
	let lastReply = "";
	let finalUrl = targetUrl;

	const emit = (thinking: string, text: string, isStreaming: boolean) => {
		options.onUpdate?.({
			thinking,
			text: text.slice(0, MAX_REPLY_CHARS),
			url: finalUrl,
			isStreaming,
		});
	};

	try {
		if (!isReusedTab) {
			await waitForTabLoad(tabId, 16_000);
		}
		if (options.signal?.aborted) throw new DOMException("Aborted", "AbortError");
		const loadedTab = await chrome.tabs.get(tabId).catch(() => null);
		if ((loadedTab?.url ?? "").startsWith("chrome-error://")) {
			throw new Error(`无法连接 ${adapter.name}（${adapter.domain}），请检查网络环境`);
		}

		// 1. Wait until input mounts, URL query starts streaming, or login/challenge gate appears.
		const readyDeadline = Date.now() + READY_TIMEOUT_MS;
		let state = await probe();
		while (Date.now() < readyDeadline) {
			if (options.signal?.aborted) throw new DOMException("Aborted", "AbortError");
			if (state?.hasChallenge || state?.hasLoginGate) break;
			if (state?.hasInput || state?.isStreaming || (usedUrlQuery && (state?.assistantCount ?? 0) > 0)) break;
			await sleep(350);
			state = await probe();
		}

		const hadGateBeforeSubmit = Boolean(state?.hasChallenge || state?.hasLoginGate);
		if (hadGateBeforeSubmit) {
			state = await handleGateIfNeeded(state);
			// After signing in, any initial `?q=` parameter was usually stripped by OAuth redirect, so submit explicitly.
			usedUrlQuery = false;
		}

		const startedFromUrl = (st: PageProbeState | undefined) =>
			Boolean(st?.isStreaming || st?.hasUserTurn || ((st?.assistantCount ?? 0) > 0 && st?.latestReply));

		// A `?q=` entry URL can make the site prefill and send the prompt itself: give it a moment before submitting, so
		// the prompt is never sent twice.
		if (usedUrlQuery) {
			const graceDeadline = Date.now() + URL_AUTOSTART_GRACE_MS;
			while (!startedFromUrl(state) && Date.now() < graceDeadline) {
				if (options.signal?.aborted) throw new DOMException("Aborted", "AbortError");
				await sleep(350);
				state = await probe();
			}
		}

		// 2. Capture baseline counts before submitting this turn so multi-turn tabs never echo the previous turn!
		const baselineCount = usedUrlQuery ? 0 : (state?.assistantCount ?? 0);
		const baselineThinkCount = usedUrlQuery ? 0 : (state?.thinkCount ?? 0);
		const baselineReply = usedUrlQuery ? "" : (state?.latestReply ?? "");

		const submitArgs = { prompt: effectivePrompt, inputSelectors: adapter.inputSelectors, sendSelectors: adapter.sendSelectors };
		if (!(usedUrlQuery && startedFromUrl(state))) {
			const [sub] = await chrome.scripting.executeScript({ target: { tabId }, func: fillAndSubmitPrompt, args: [submitArgs] });
			if (!sub?.result?.submitted) {
				keepTabOpen = true;
				await chrome.tabs.update(tabId, { active: true }).catch(() => {});
				throw new Error(
					bi(
						`未能定位到 ${adapter.name} 的对话输入框（可能需要先登录），已为你打开该标签页。`,
						`Could not find the chat input on ${adapter.name} (you may need to sign in). Opened the tab for you.`,
					),
				);
			}
			// The click or Enter can be swallowed (signed-out guest mode, a popup in the way): every supported site empties
			// the box right after sending, so a prompt still sitting there with nothing started means it has not left yet.
			const notSent = (st: PageProbeState | undefined) =>
				Boolean(st?.inputText && !st.isStreaming && st.assistantCount <= baselineCount && !st.hasLoginGate && !st.hasChallenge);
			const waitUntilSent = async (ms: number, stop?: AbortSignal): Promise<boolean> => {
				const deadline = Date.now() + ms;
				let lastSubmitAt = Date.now();
				let st = await probe();
				while (Date.now() < deadline && notSent(st) && !stop?.aborted) {
					if (options.signal?.aborted) throw new DOMException("Aborted", "AbortError");
					if (adapter.resubmitEveryMs && Date.now() - lastSubmitAt >= adapter.resubmitEveryMs) {
						lastSubmitAt = Date.now();
						await chrome.scripting.executeScript({ target: { tabId }, func: fillAndSubmitPrompt, args: [submitArgs] }).catch(() => {});
					}
					await sleep(300);
					st = await probe();
				}
				return !notSent(st);
			};
			if (!(await waitUntilSent(SUBMIT_CONFIRM_MS))) {
				let showTab = true;
				if (options.onBackgroundStall) {
					// Ask, and keep watching meanwhile: the send can still go through in the background.
					const dismissed = new AbortController();
					const decision = options.onBackgroundStall({ tabId, siteName: adapter.name }, dismissed.signal);
					const sentInBackground = waitUntilSent(Number.POSITIVE_INFINITY, dismissed.signal);
					const outcome = await Promise.race([decision.then((ok) => (ok ? "show" : "cancel")), sentInBackground.then(() => "sent")]);
					dismissed.abort();
					void sentInBackground.catch(() => {});
					if (outcome === "cancel") throw new DOMException("Aborted", "AbortError");
					showTab = outcome === "show";
				}
				if (showTab) {
					// Still in the box: show the tab so it renders and the send goes through.
					await chrome.tabs.update(tabId, { active: true }).catch(() => {});
					if (!(await waitUntilSent(SUBMIT_CONFIRM_VISIBLE_MS))) {
						keepTabOpen = true;
						throw new Error(
							bi(
								`${adapter.name} 没有接收这条消息（可能未登录，或页面需要额外操作），已为你打开该标签页。`,
								`${adapter.name} did not take the message (you may need to sign in, or the page needs attention). Opened the tab for you.`,
							),
						);
					}
					options.onResumeFocus?.();
				}
			}
		}

		// 3. Real-time streaming loop (~160ms): emit live thinking & reply deltas as the web DOM updates. The turn keeps
		// going while the reply changes; it ends when the reply is stable, or by a timeout that marks it truncated.
		const loopStartedAt = Date.now();
		let lastActivityAt = loopStartedAt;
		let siteGenerating = false;
		let stablePolls = 0;

		for (;;) {
			if (options.signal?.aborted) {
				return {
					chatId: adapter.id,
					siteName: adapter.name,
					thinking: lastThinking,
					text: lastReply.slice(0, MAX_REPLY_CHARS),
					url: finalUrl,
					tabId,
					aborted: true,
				};
			}
			const now = Date.now();
			const idleLimit = siteGenerating ? STREAM_STALL_TIMEOUT_MS : STREAM_IDLE_TIMEOUT_MS;
			if (now - loopStartedAt > STREAM_MAX_MS || now - lastActivityAt > idleLimit) break;

			await sleep(LIVE_POLL_MS);
			const cur = await probe();
			if (!cur) continue;
			finalUrl = cur.url || finalUrl;
			siteGenerating = cur.isStreaming;

			// Guest-mode fallback: if a signed-out page accepted the submit into a guest composer (e.g. Grok) but produced
			// zero streaming and zero reply after 10s while a sign-in button is visible, surface the login gate immediately
			// rather than idling for STREAM_IDLE_TIMEOUT_MS (120s).
			const guestSilentGate =
				!lastReply && !lastThinking && !siteGenerating && cur.hasSignInLink && now - loopStartedAt > 10_000;

			if (cur.hasChallenge || cur.hasLoginGate || guestSilentGate) {
				const resumed = await handleGateIfNeeded({ ...cur, hasLoginGate: cur.hasLoginGate || guestSilentGate });
				lastActivityAt = Date.now();
				// Resubmit only when the prompt did not get through before the gate appeared.
				const alreadySent = Boolean(resumed?.isStreaming || (resumed?.assistantCount ?? 0) > baselineCount);
				if (resumed?.hasInput && !alreadySent) {
					await chrome.scripting.executeScript({ target: { tabId }, func: fillAndSubmitPrompt, args: [submitArgs] });
				}
				continue;
			}

			const hasNewThinking =
				cur.thinkCount > baselineThinkCount || (baselineThinkCount === 0 && cur.latestThinking.length > 0);
			const hasNewAssistant =
				cur.assistantCount > baselineCount ||
				(baselineCount === 0 && cur.latestReply.length > 0) ||
				(cur.assistantCount === baselineCount && baselineCount > 0 && cur.latestReply !== baselineReply && cur.isStreaming);

			const currentThinking = hasNewThinking ? cur.latestThinking : "";
			const currentReply = hasNewAssistant ? cur.latestReply : "";

			if (!currentThinking && !currentReply) {
				stablePolls = 0;
				continue;
			}

			const changed = currentThinking !== lastThinking || currentReply !== lastReply;
			if (changed) {
				lastActivityAt = Date.now();
				lastThinking = currentThinking;
				lastReply = currentReply;
				emit(lastThinking, lastReply, true);
			}

			if (cur.isStreaming || !currentReply) {
				stablePolls = 0;
				continue;
			}

			if (!changed) {
				stablePolls++;
				if (stablePolls >= STABLE_POLLS_REQUIRED) {
					const trimmed = lastReply.slice(0, MAX_REPLY_CHARS);
					emit(lastThinking, trimmed, false);
					return {
						chatId: adapter.id,
						siteName: adapter.name,
						thinking: lastThinking,
						text: trimmed,
						url: finalUrl,
						tabId,
					};
				}
			} else {
				stablePolls = 1;
			}
		}

		// Timed out: keep the tab so the user can read the rest there.
		keepTabOpen = true;
		if (lastReply) {
			const trimmed = lastReply.slice(0, MAX_REPLY_CHARS);
			emit(lastThinking, trimmed, false);
			return {
				chatId: adapter.id,
				siteName: adapter.name,
				thinking: lastThinking,
				text: trimmed,
				url: finalUrl,
				tabId,
				truncated: true,
			};
		}

		throw new Error(
			bi(
				`等待 ${adapter.name} 回复超时，已保留后台标签页（${finalUrl}）以便查看。`,
				`Timed out waiting for ${adapter.name} to respond. Kept tab (${finalUrl}) open for inspection.`,
			),
		);
	} catch (err) {
		if ((err as Error)?.name === "AbortError" || options.signal?.aborted) {
			return {
				chatId: adapter.id,
				siteName: adapter.name,
				thinking: lastThinking,
				text: lastReply.slice(0, MAX_REPLY_CHARS),
				url: finalUrl,
				tabId,
				aborted: true,
			};
		}
		throw err;
	} finally {
		options.signal?.removeEventListener("abort", onAbort);
		if (!keepTabOpen) {
			await chrome.tabs.remove(tabId).catch(() => {});
			if (options.sessionId) {
				sessionTabs.delete(sessionTabKey(options.sessionId, adapter.id));
			}
		}
	}
}

/** SiteTool wrapper used when an API-mode Agent invokes `site_<id>-ask` as a background research tool. */
export async function runAiChatTool(
	tool: SiteTool,
	args: Record<string, string>,
	signal?: AbortSignal,
): Promise<Omit<SiteToolResult, "toolId" | "durationMs">> {
	const adapter = resolveAiChatAdapter(tool.id);
	if (!adapter) throw new Error(`未知的 AI 对话站点工具：${tool.id}`);

	const prompt = (args.prompt || args.query || "").trim();
	const keepOpen = args.keepOpen === "true" || args.keepOpen === "1";

	const res = await streamAiChatTurn({
		chatId: adapter.id,
		prompt,
		closeOnFinish: !keepOpen,
		signal,
	});

	if (res.aborted && !res.text.trim()) {
		const reason = signal?.reason;
		throw reason instanceof Error ? reason : new Error(bi(`${adapter.name} 对话已取消或等待超时。`, `${adapter.name} chat was cancelled or timed out.`));
	}
	if (!res.text.trim()) {
		throw new Error(
			bi(
				`未能从 ${adapter.name} 读取到有效回复（可能需要先在浏览器中登录 ${adapter.domain}）。`,
				`Received an empty reply from ${adapter.name} (please check if you are signed in to ${adapter.domain}).`,
			),
		);
	}

	return {
		url: res.url,
		title: `${adapter.name} · ${bi("对话回复", "AI Reply")}`,
		items: [],
		...(keepOpen ? { tabId: res.tabId } : {}),
		text: `【${adapter.name} 回复】（${res.url}）：\n\n${res.text}${res.truncated ? `\n\n${bi("（等待超时，以上回复可能不完整）", "(Timed out: this reply may be incomplete.)")}` : ""}`,
	};
}
