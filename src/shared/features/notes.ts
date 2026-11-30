import { completeJSON, completeText } from "../ai/complete";
import { get, getAll, kvGet, kvSet, latest, update } from "../db";
import { createNote } from "../records";
import { today } from "../settings";
import type { Note } from "../types";
import { rankBm25 } from "./bm25";

const DAY = 86400_000;
const INTERVALS = [1, 3, 7, 14, 30, 60, 120];

/** AI summary, tags and related-note links for a freshly captured note. */
export async function enrichNote(id: string, signal?: AbortSignal): Promise<Note | undefined> {
	const note = await get("notes", id);
	if (!note) return undefined;
	try {
		const existingTags = [...new Set((await getAll("notes")).flatMap((n) => n.tags))].slice(0, 80);
		const r = await completeJSON<{ title: string; summary: string; tags: string[] }>({
			signal,
			tier: "fast",
			system: "你是个人知识库的整理助手。为收藏内容写摘要并打标签，优先复用已有标签以便日后关联。",
			prompt: `已有标签：${existingTags.join("、") || "（无）"}\n\n标题：${note.title}\n来源：${note.url ?? "手动记录"}\n内容：\n${note.content.slice(0, 8000)}\n\n返回 {"title":"简洁标题(≤30字)","summary":"≤80字摘要，说清楚它为什么值得记住","tags":["2-5个标签"]}`,
		});
		const tags = [...new Set([...note.tags, ...(r.tags ?? [])])].slice(0, 6);
		const related = await findRelated(note.id, tags);
		return await update("notes", id, (n) => ({
			...n,
			title: n.kind === "note" && r.title ? r.title : n.title,
			summary: r.summary,
			tags,
			related,
			status: "ready",
			error: undefined,
		}));
	} catch (err) {
		return update("notes", id, (n) => ({ ...n, status: "error", error: (err as Error).message }));
	}
}

async function findRelated(id: string, tags: string[]): Promise<string[]> {
	if (tags.length === 0) return [];
	const scored = (await getAll("notes"))
		.filter((n) => n.id !== id)
		.map((n) => ({ id: n.id, score: n.tags.filter((t) => tags.includes(t)).length }))
		.filter((s) => s.score > 0)
		.sort((a, b) => b.score - a.score);
	return scored.slice(0, 3).map((s) => s.id);
}

export async function addNote(input: { title?: string; content: string; url?: string; tags?: string[] }): Promise<Note> {
	const note = await createNote({ kind: input.url ? "clip" : "note", title: input.title ?? "", content: input.content, url: input.url, tags: input.tags });
	void enrichNote(note.id);
	return note;
}

/** Multi-field BM25 + CJK bigram hybrid search across title, tags, summary, URL and content. */
export async function searchNotes(query: string, limit = 10): Promise<Note[]> {
	const notes = await getAll("notes");
	if (!query.trim()) return notes.sort((a, b) => b.createdAt - a.createdAt).slice(0, limit);
	const hits = rankBm25(
		notes.map((n) => ({
			item: n,
			recency: n.createdAt,
			fields: [
				{ text: n.title, weight: 3.5 },
				{ text: n.tags.join(" "), weight: 3.0 },
				{ text: n.summary ?? "", weight: 2.0 },
				{ text: n.url ?? "", weight: 1.2 },
				{ text: n.content, weight: 1.0 },
			],
		})),
		query,
		limit,
	);
	return hits.map((h) => h.item);
}

/** Notes due for spaced-repetition review today. */
export async function dueForReview(limit = 3): Promise<Note[]> {
	const now = Date.now();
	return (await getAll("notes"))
		.filter((n) => n.status !== "pending" && n.review.due <= now)
		.sort((a, b) => a.review.due - b.review.due)
		.slice(0, limit);
}

export async function markReviewed(id: string, remembered: boolean): Promise<void> {
	await update("notes", id, (n) => {
		const step = INTERVALS.indexOf(n.review.interval);
		const interval = remembered ? INTERVALS[Math.min(step + 1, INTERVALS.length - 1)] : 1;
		return { ...n, review: { interval, due: Date.now() + interval * DAY } };
	});
}

/** Three insights distilled from the last week of notes; cached per day. */
export async function dailyInsights(options: { force?: boolean; signal?: AbortSignal } = {}): Promise<string | undefined> {
	const key = `insights:${today()}`;
	if (!options.force) {
		const cached = await kvGet<string>(key);
		if (cached) return cached;
	}
	const recent = (await latest("notes", 40)).filter((n) => n.createdAt > Date.now() - 7 * DAY);
	if (recent.length < 2) return undefined;
	const text = await completeText({
		signal: options.signal,
		tier: "fast",
		system: "你帮用户从最近的收藏中提炼洞见：找出它们之间的联系、反复出现的主题，以及值得行动的点。",
		prompt: `最近一周的收藏：\n${recent.map((n) => `- ${n.title}：${n.summary ?? n.content.slice(0, 200)}`).join("\n")}\n\n用 Markdown 输出「今日 3 条洞见」，每条一行，≤60字。`,
	});
	await kvSet(key, text);
	return text;
}
