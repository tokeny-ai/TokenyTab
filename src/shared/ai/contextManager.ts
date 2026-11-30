// Context window management for long conversations and multi-step browser / Photopea runs:
// 1. Fold older bulky tool outputs (browser snapshots, extracted page text, long web results) and
//    strip older tool-result images (screenshots, Photopea previews) in the LLM view only —
//    the stored transcript in IndexedDB stays intact for the UI.
// 2. Auto-compact older conversation turns into a concise structured summary when estimated
//    tokens cross ~72% of the model's contextWindow, with a deterministic sliding-window fallback
//    so transformContext never throws and never overflows the provider window.
import type { AgentMessage } from "@earendil-works/pi-agent-core";
import type { Api, ImageContent, Model, TextContent, ToolResultMessage } from "@earendil-works/pi-ai";

/** Keep the most recent N tool results with images intact (latest screenshots / Photopea previews). */
const KEEP_RECENT_TOOL_IMAGES = 2;
/** Keep the most recent N bulky tool texts (> FOLD_THRESHOLD_CHARS) intact. */
const KEEP_RECENT_BULKY_TEXTS = 2;
const FOLD_THRESHOLD_CHARS = 1600;
/** Keep at least this many recent non-system messages untouched during auto-compaction. */
const COMPACT_KEEP_TAIL = 6;
/** Estimated token overhead per base64 image block. */
const IMAGE_TOKEN_ESTIMATE = 1200;

/** Heuristic token count (fast, browser-safe, handles CJK + Latin + images). */
export function estimateTextTokens(text: string): number {
	if (!text) return 0;
	let cjk = 0;
	for (let i = 0; i < text.length; i++) {
		const code = text.charCodeAt(i);
		if (code >= 0x4e00 && code <= 0x9fff) cjk++;
	}
	const other = text.length - cjk;
	return Math.ceil(cjk * 0.72 + other * 0.28);
}

export function estimateMessageTokens(m: AgentMessage): number {
	switch (m.role) {
		case "card":
			return 60;
		case "event":
			return estimateTextTokens(m.text) + 12;
		case "user": {
			if (typeof m.content === "string") return estimateTextTokens(m.content) + 12;
			let total = 12;
			for (const b of m.content) {
				total += b.type === "text" ? estimateTextTokens(b.text) : IMAGE_TOKEN_ESTIMATE;
			}
			return total;
		}
		case "assistant": {
			let total = 16;
			for (const b of m.content) {
				if (b.type === "text") total += estimateTextTokens(b.text);
				else if (b.type === "thinking") total += estimateTextTokens(b.thinking);
				else if (b.type === "toolCall") total += estimateTextTokens(b.name) + estimateTextTokens(JSON.stringify(b.arguments)) + 16;
			}
			return total;
		}
		case "toolResult": {
			let total = 20;
			for (const b of m.content) {
				total += b.type === "text" ? estimateTextTokens(b.text) : IMAGE_TOKEN_ESTIMATE;
			}
			return total;
		}
		case "system":
			return estimateTextTokens(typeof m.content === "string" ? m.content : "") + 32;
		default:
			return 32;
	}
}

export function estimateContextTokens(messages: AgentMessage[], activeToolCount = 35): number {
	let total = activeToolCount * 115;
	for (const m of messages) total += estimateMessageTokens(m);
	return total;
}

/** Build a compact 1–2 line summary for an older bulky toolResult text. */
function foldToolText(toolName: string, text: string): string {
	const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
	const pageLine = lines.find((l) => l.startsWith("页面："));
	const effectLine = [...lines].reverse().find((l) => l.includes("效果："));
	if (pageLine) {
		const parts = [pageLine];
		if (effectLine && effectLine !== pageLine) parts.push(effectLine);
		parts.push(`[较早的 ${toolName} 快照已折叠，原长 ${text.length} 字；如需查看请重新读取]`);
		return parts.join("\n");
	}
	const preview = text.slice(0, 260).replace(/\s+/g, " ").trim();
	return `${preview}…\n[较早的 ${toolName} 输出已折叠，原长 ${text.length} 字]`;
}

/**
 * Pure view-layer pruning: preserves recent tool images & snapshots while folding older bulky
 * tool results so multi-step browser / Photopea runs do not bloat every subsequent LLM call.
 */
export function pruneOldToolResults(
	messages: AgentMessage[],
	options: { keepImages?: number; keepBulkyTexts?: number } = {},
): AgentMessage[] {
	const keepImages = options.keepImages ?? KEEP_RECENT_TOOL_IMAGES;
	const keepBulky = options.keepBulkyTexts ?? KEEP_RECENT_BULKY_TEXTS;

	const keepImageIndices = new Set<number>();
	const keepBulkyIndices = new Set<number>();

	for (let i = messages.length - 1; i >= 0; i--) {
		const m = messages[i];
		if (m.role !== "toolResult") continue;
		const hasImg = m.content.some((b) => b.type === "image");
		if (hasImg && keepImageIndices.size < keepImages) keepImageIndices.add(i);
		const textLen = m.content.reduce((sum, b) => sum + (b.type === "text" ? b.text.length : 0), 0);
		if (textLen > FOLD_THRESHOLD_CHARS && keepBulkyIndices.size < keepBulky) keepBulkyIndices.add(i);
		if (keepImageIndices.size >= keepImages && keepBulkyIndices.size >= keepBulky) break;
	}

	return messages.map((m, i) => {
		if (m.role !== "toolResult") return m;
		const stripImg = !keepImageIndices.has(i) && m.content.some((b) => b.type === "image");
		const totalText = m.content.reduce((sum, b) => sum + (b.type === "text" ? b.text.length : 0), 0);
		const foldText = !keepBulkyIndices.has(i) && totalText > FOLD_THRESHOLD_CHARS;
		if (!stripImg && !foldText) return m;

		const nextContent: (TextContent | ImageContent)[] = [];
		for (const b of m.content) {
			if (b.type === "image") {
				if (stripImg) nextContent.push({ type: "text", text: `[已省略较早的 ${m.toolName} 截图/预览图以节省上下文]` });
				else nextContent.push(b);
			} else if (b.type === "text") {
				nextContent.push({ type: "text", text: foldText && b.text.length > FOLD_THRESHOLD_CHARS ? foldToolText(m.toolName, b.text) : b.text });
			}
		}
		return { ...m, content: nextContent } as ToolResultMessage;
	});
}

/**
 * Find a safe split index >= targetStart that never cuts between an assistant toolCall message
 * and its following toolResult messages.
 */
function findSafeSplitIndex(messages: AgentMessage[], desiredSplit: number): number {
	let idx = Math.max(0, Math.min(desiredSplit, messages.length - 1));
	// Never start the tail on a toolResult (would orphan it from its assistant toolCall).
	while (idx < messages.length && messages[idx].role === "toolResult") idx++;
	// Prefer starting the tail on a user message when one is nearby, for clean alternation.
	if (idx < messages.length && messages[idx].role !== "user") {
		for (let back = idx; back > Math.max(0, desiredSplit - 4); back--) {
			if (messages[back].role === "user") return back;
		}
	}
	return idx;
}

/** Render a compact plain-text transcript of messages to feed into the summarizer. */
function renderTranscriptForSummary(messages: AgentMessage[], maxChars = 16000): string {
	const lines: string[] = [];
	for (const m of messages) {
		if (m.role === "user") {
			const txt =
				typeof m.content === "string"
					? m.content
					: m.content.map((b) => (b.type === "text" ? b.text : "[用户附图]")).join(" ");
			lines.push(`用户：${txt.slice(0, 600)}`);
		} else if (m.role === "assistant") {
			const parts: string[] = [];
			for (const b of m.content) {
				if (b.type === "text" && b.text.trim()) parts.push(b.text.trim().slice(0, 500));
				else if (b.type === "toolCall") parts.push(`[调用 ${b.name}]`);
			}
			if (parts.length) lines.push(`助手：${parts.join(" ")}`);
		} else if (m.role === "toolResult") {
			const txt = m.content.map((b) => (b.type === "text" ? b.text : "[图片]")).join(" ");
			lines.push(`工具(${m.toolName})：${txt.slice(0, 260).replace(/\s+/g, " ")}`);
		} else if (m.role === "event") {
			lines.push(`[用户操作] ${m.text}`);
		}
	}
	const joined = lines.join("\n");
	return joined.length > maxChars ? `${joined.slice(0, maxChars)}\n…（中间记录过长已截断）` : joined;
}

export interface ContextTransformerOptions {
	model: Model<Api>;
	getActiveToolCount?: () => number;
	summarize: (transcript: string, signal?: AbortSignal) => Promise<string>;
}

/**
 * Builds a `transformContext` hook for pi-agent-core:
 * 1) Always folds old snapshots/screenshots (zero latency).
 * 2) When estimated tokens exceed ~72% of contextWindow, compacts older turns with a cached
 *    LLM summary (falling back safely to sliding-window trimming if summarization fails).
 * Contract: never throws.
 */
export function createContextTransformer(options: ContextTransformerOptions): (messages: AgentMessage[], signal?: AbortSignal) => Promise<AgentMessage[]> {
	const contextWindow = Math.max(8192, options.model.contextWindow || 32768);
	const budget = Math.max(6000, Math.floor(contextWindow * 0.72));

	/** Cache the latest summary so consecutive tool turns in the same run don't re-summarize. */
	let cached: { key: string; summary: string } | undefined;

	return async (messages: AgentMessage[], signal?: AbortSignal): Promise<AgentMessage[]> => {
		try {
			const pruned = pruneOldToolResults(messages);
			const toolCount = options.getActiveToolCount?.() ?? 35;
			if (estimateContextTokens(pruned, toolCount) <= budget) return pruned;

			// Separate leading system messages (system prompt & tool declarations) from conversation body.
			let bodyStart = 0;
			while (bodyStart < pruned.length && pruned[bodyStart].role === "system") bodyStart++;
			const leadingSystem = pruned.slice(0, bodyStart);
			const body = pruned.slice(bodyStart);

			if (body.length <= COMPACT_KEEP_TAIL) {
				// Even the tail alone is large: aggressively fold everything except the very last tool result.
				return pruneOldToolResults(messages, { keepImages: 1, keepBulkyTexts: 1 });
			}

			// Keep recent tail messages, ensuring we don't split a toolCall/toolResult pair.
			const desiredSplit = Math.max(2, body.length - COMPACT_KEEP_TAIL);
			const splitAt = findSafeSplitIndex(body, desiredSplit);
			if (splitAt <= 1 || splitAt >= body.length) {
				return pruneOldToolResults(messages, { keepImages: 1, keepBulkyTexts: 1 });
			}

			const older = body.slice(0, splitAt);
			const recent = body.slice(splitAt);
			const lastOlder = older[older.length - 1];
			const cacheKey = `${older.length}:${"timestamp" in lastOlder ? lastOlder.timestamp : 0}`;

			let summary = cached?.key === cacheKey ? cached.summary : undefined;
			if (!summary && !signal?.aborted) {
				try {
					const transcript = renderTranscriptForSummary(older);
					const generated = await options.summarize(transcript, signal);
					if (generated.trim()) {
						summary = generated.trim();
						cached = { key: cacheKey, summary };
					}
				} catch {
					/* fall back cleanly to deterministic sliding-window truncation below */
				}
			}

			const summaryMsg: AgentMessage = {
				role: "user",
				content: summary
					? `[系统自动压缩了较早的 ${older.length} 条对话记录以适配模型上下文窗口]\n${summary}`
					: `[系统省略了较早的 ${older.length} 条对话记录以适配模型上下文窗口]`,
				timestamp: Date.now(),
			};

			// Keep any mid-transcript system messages (tool-declaration deltas from pi-agent-core) intact!
			const midSystems = older.filter((m) => m.role === "system");
			const compacted = [...leadingSystem, ...midSystems, summaryMsg, ...recent];

			// Final safety guard: if still over budget (e.g. tiny local 8K window), aggressively prune images & texts.
			if (estimateContextTokens(compacted, toolCount) > budget) {
				return pruneOldToolResults(compacted, { keepImages: 1, keepBulkyTexts: 1 });
			}
			return compacted;
		} catch {
			return messages;
		}
	};
}
