// Long-term user memories: lightweight, user-transparent facts and preferences persisted in
// IndexedDB kv ("user-memories") so the agent remembers stable preferences (writing style,
// city, tech stack, habits, favorite sites) across conversations, while the user can view,
// add, or delete any entry at any time in 设置 → 个人与偏好.
import { kvGet, kvSet, newId } from "../db";

export type MemoryCategory = "preference" | "profile" | "workflow" | "fact";

export interface MemoryItem {
	id: string;
	text: string;
	category: MemoryCategory;
	createdAt: number;
	updatedAt: number;
}

const MEMORIES_KEY = "user-memories";
const MAX_MEMORIES = 60;
const MAX_PROMPT_MEMORIES = 30;
const MAX_PROMPT_CHARS = 1800;

export const MEMORY_CATEGORY_LABELS: Record<MemoryCategory, string> = {
	preference: "偏好",
	profile: "个人信息",
	workflow: "工作习惯",
	fact: "常用事实",
};

function normalizeMemoryText(text: string): string {
	return text.replace(/\s+/g, " ").trim().slice(0, 240);
}

export async function listMemories(): Promise<MemoryItem[]> {
	const list = await kvGet<MemoryItem[]>(MEMORIES_KEY);
	if (!Array.isArray(list)) return [];
	return list.filter((m) => m && typeof m.text === "string" && m.text.trim().length > 0).sort((a, b) => b.updatedAt - a.updatedAt);
}

/** Add or update a memory (deduplicates exact or near-identical entries). */
export async function saveMemory(rawText: string, category: MemoryCategory = "preference"): Promise<{ item: MemoryItem; updated: boolean }> {
	const text = normalizeMemoryText(rawText);
	if (!text) throw new Error("记忆内容不能为空");
	const list = await listMemories();
	const key = text.toLowerCase();
	const now = Date.now();
	const existing = list.find((m) => {
		const mk = m.text.toLowerCase();
		return mk === key || (mk.length >= 6 && (mk.includes(key) || key.includes(mk)));
	});
	if (existing) {
		const updated: MemoryItem = { ...existing, text, category, updatedAt: now };
		const next = [updated, ...list.filter((m) => m.id !== existing.id)].slice(0, MAX_MEMORIES);
		await kvSet(MEMORIES_KEY, next);
		return { item: updated, updated: true };
	}
	const item: MemoryItem = { id: newId(), text, category, createdAt: now, updatedAt: now };
	const next = [item, ...list].slice(0, MAX_MEMORIES);
	await kvSet(MEMORIES_KEY, next);
	return { item, updated: false };
}

export async function deleteMemoryById(id: string): Promise<boolean> {
	const list = await listMemories();
	const next = list.filter((m) => m.id !== id);
	if (next.length === list.length) return false;
	await kvSet(MEMORIES_KEY, next);
	return true;
}

/** Delete memories matching an id or keyword phrase; returns removed items. */
export async function forgetMemory(queryOrId: string): Promise<MemoryItem[]> {
	const q = queryOrId.trim().toLowerCase();
	if (!q) return [];
	const list = await listMemories();
	const byId = list.find((m) => m.id === queryOrId.trim());
	if (byId) {
		await kvSet(MEMORIES_KEY, list.filter((m) => m.id !== byId.id));
		return [byId];
	}
	const removed = list.filter((m) => m.text.toLowerCase().includes(q));
	if (removed.length === 0) return [];
	const removedIds = new Set(removed.map((r) => r.id));
	await kvSet(MEMORIES_KEY, list.filter((m) => !removedIds.has(m.id)));
	return removed;
}

export async function clearMemories(): Promise<void> {
	await kvSet(MEMORIES_KEY, []);
}

/** Compact memory block injected into the agent's system prompt. */
export function formatMemoriesForPrompt(items: MemoryItem[]): string {
	if (!items.length) return "";
	const lines: string[] = [];
	let chars = 0;
	for (const m of items.slice(0, MAX_PROMPT_MEMORIES)) {
		const line = `- [${MEMORY_CATEGORY_LABELS[m.category] ?? "偏好"}] ${m.text} (id:${m.id})`;
		if (chars + line.length > MAX_PROMPT_CHARS) break;
		lines.push(line);
		chars += line.length + 1;
	}
	return lines.length ? `用户长期记忆（跨会话记住的偏好与习惯，可在对话中自然遵循；用户说「记住…」用 save_memory，说「忘掉…」用 delete_memory）：\n${lines.join("\n")}` : "";
}
