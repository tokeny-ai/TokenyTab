import { completeJSON } from "../ai/complete";
import { type HistoryHit, hostOf, listTabs, openUrls, searchHistory, type TabInfo, toSavedTab } from "../browser";
import { get, newId, put } from "../db";
import type { SavedTab, Workspace } from "../types";

export async function saveWorkspace(input: { tabs: SavedTab[]; name?: string; summary?: string }): Promise<Workspace> {
	let { name, summary } = input;
	if (!name) {
		try {
			const named = await completeJSON<{ name: string; summary: string }>({
				tier: "fast",
				system: "你为一组浏览器标签页命名，帮助用户日后找回这个工作现场。",
				prompt: `标签页：\n${input.tabs.map((t) => `- ${t.title} (${hostOf(t.url)})`).join("\n")}\n\n返回 {"name": "不超过12字的项目名", "summary": "一句话说明在做什么"}`,
			});
			name = named.name;
			summary = named.summary;
		} catch {
			name = `工作区 ${new Date().toLocaleString()}`;
		}
	}
	const ws: Workspace = { id: newId(), name, summary, tabs: input.tabs, createdAt: Date.now() };
	await put("workspaces", ws);
	return ws;
}

export async function saveCurrentWindow(name?: string): Promise<Workspace> {
	const tabs = await listTabs({ currentWindow: true });
	if (tabs.length === 0) throw new Error("当前窗口没有可保存的网页标签。");
	return saveWorkspace({ tabs: tabs.map(toSavedTab), name });
}

export async function restoreWorkspace(id: string, newWindow = true): Promise<Workspace> {
	const ws = await get("workspaces", id);
	if (!ws) throw new Error(`工作区不存在：${id}`);
	await openUrls(
		ws.tabs.map((t) => t.url),
		{ newWindow },
	);
	return ws;
}

export interface TabClusterPlan {
	groups: { name: string; color?: string; tabIds: number[]; reason?: string }[];
	close: { tabId: number; reason: string }[];
}

/** Ask the model to cluster open tabs into task groups and flag tabs that can be closed. */
export async function planTabClusters(signal?: AbortSignal): Promise<{ plan: TabClusterPlan; tabs: TabInfo[] }> {
	const tabs = await listTabs();
	if (tabs.length === 0) return { plan: { groups: [], close: [] }, tabs };
	const plan = await completeJSON<TabClusterPlan>({
		signal,
		tier: "fast",
		system: "你帮助用户按任务整理浏览器标签页。按用户意图（不是按网站）聚类，并找出重复、已完成或无关紧要可以关闭的标签。",
		prompt: `标签页：\n${tabs.map((t) => `${t.id}\t${t.title}\t${t.url}`).join("\n")}\n\n返回 {"groups":[{"name":"≤8字组名","color":"blue|red|yellow|green|pink|purple|cyan|orange|grey","tabIds":[...],"reason":"..."}],"close":[{"tabId":1,"reason":"重复/已读完/..."}]}。每个标签最多属于一个组；单个无关标签可以不分组。`,
	});
	const valid = new Set(tabs.map((t) => t.id));
	// Models sometimes return ids as strings ("123"); coerce before matching.
	const ids = (list: unknown): number[] => (Array.isArray(list) ? list.map(Number).filter((id) => valid.has(id)) : []);
	return {
		tabs,
		plan: {
			groups: (plan.groups ?? []).map((g) => ({ ...g, tabIds: ids(g.tabIds) })).filter((g) => g.tabIds.length > 0),
			close: (plan.close ?? []).map((c) => ({ ...c, tabId: Number(c.tabId) })).filter((c) => valid.has(c.tabId)),
		},
	};
}

export interface HistoryResult extends HistoryHit {
	reason?: string;
}

/**
 * Natural-language history search: the model expands the question into keywords, Chrome's history
 * index retrieves candidates, and the model reranks them against the original question.
 */
export async function semanticHistorySearch(question: string, options: { days?: number; signal?: AbortSignal } = {}): Promise<HistoryResult[]> {
	const days = options.days ?? 30;
	const { keywords } = await completeJSON<{ keywords: string[] }>({
		signal: options.signal,
		tier: "fast",
		system: "把用户对一段浏览记忆的描述转换成用于搜索浏览历史标题和 URL 的关键词。",
		prompt: `描述：${question}\n返回 {"keywords":["3-6 个关键词，中英文都给，含可能的网站名"]}`,
	});
	const byUrl = new Map<string, HistoryHit>();
	for (const kw of keywords.slice(0, 6)) {
		for (const hit of await searchHistory(kw, { days, maxResults: 40 })) byUrl.set(hit.url, hit);
	}
	const candidates = [...byUrl.values()].slice(0, 120);
	if (candidates.length === 0) return [];
	const { results } = await completeJSON<{ results: { index: number; reason: string }[] }>({
		signal: options.signal,
		tier: "fast",
		system: "你根据用户的描述，从候选浏览记录中挑出最可能是用户要找的页面。",
		prompt: `描述：${question}\n候选：\n${candidates
			.map((c, i) => `${i}\t${new Date(c.lastVisitTime).toLocaleDateString()}\t${c.title}\t${c.url}`)
			.join("\n")}\n\n返回最相关的最多 8 条：{"results":[{"index":0,"reason":"匹配原因"}]}，按相关度排序，不相关就返回空数组。`,
	});
	return (results ?? []).filter((r) => candidates[r.index]).map((r) => ({ ...candidates[r.index], reason: r.reason }));
}
