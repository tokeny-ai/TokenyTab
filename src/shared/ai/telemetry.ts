// Lightweight local AI observability & diagnostics: tracks per-turn token usage, prompt cache
// hits, estimated cost, latency, and per-tool success/failure/duration aggregates in chrome.storage.local.
// 100% local — never sent anywhere; can be viewed or cleared in 设置 → 运行诊断.
import type { AssistantMessage, ToolResultMessage } from "@earendil-works/pi-ai";
import { today } from "../settings";

const STORAGE_KEY = "ai-telemetry";
const MAX_RECENT_TURNS = 120;

export interface TurnMetric {
	ts: number;
	day: string;
	provider: string;
	model: string;
	input: number;
	output: number;
	cacheRead: number;
	cacheWrite: number;
	totalTokens: number;
	cost: number;
	durationMs: number;
	stopReason: string;
}

export interface ToolStat {
	calls: number;
	errors: number;
	totalMs: number;
	lastError?: string;
	lastUsed: number;
}

export interface TelemetryData {
	turns: TurnMetric[];
	totals: {
		turns: number;
		input: number;
		output: number;
		cacheRead: number;
		cacheWrite: number;
		totalTokens: number;
		cost: number;
	};
	tools: Record<string, ToolStat>;
}

const EMPTY_TELEMETRY: TelemetryData = {
	turns: [],
	totals: { turns: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: 0 },
	tools: {},
};

export async function loadTelemetry(): Promise<TelemetryData> {
	if (!chrome.storage?.local) return structuredClone(EMPTY_TELEMETRY);
	const res = await chrome.storage.local.get(STORAGE_KEY);
	const raw = res[STORAGE_KEY] as Partial<TelemetryData> | undefined;
	return {
		turns: Array.isArray(raw?.turns) ? raw.turns : [],
		totals: { ...EMPTY_TELEMETRY.totals, ...(raw?.totals ?? {}) },
		tools: raw?.tools && typeof raw.tools === "object" ? raw.tools : {},
	};
}

export async function clearTelemetry(): Promise<void> {
	if (!chrome.storage?.local) return;
	await chrome.storage.local.remove(STORAGE_KEY);
}

/** Record one completed assistant turn's token/cost/latency metrics. Best-effort, never throws. */
export async function recordAssistantTurn(message: AssistantMessage): Promise<void> {
	if (!chrome.storage?.local) return;
	try {
		const data = await loadTelemetry();
		const u = message.usage;
		const input = u?.input ?? 0;
		const output = u?.output ?? 0;
		const cacheRead = u?.cacheRead ?? 0;
		const cacheWrite = u?.cacheWrite ?? 0;
		const totalTokens = u?.totalTokens ?? input + output + cacheRead + cacheWrite;
		const cost = u?.cost?.total ?? 0;
		const metric: TurnMetric = {
			ts: message.timestamp || Date.now(),
			day: today(new Date(message.timestamp || Date.now())),
			provider: message.provider || "unknown",
			model: message.model || "unknown",
			input,
			output,
			cacheRead,
			cacheWrite,
			totalTokens,
			cost,
			durationMs: message.durationMs ?? 0,
			stopReason: message.stopReason,
		};
		data.turns = [...data.turns, metric].slice(-MAX_RECENT_TURNS);
		data.totals.turns += 1;
		data.totals.input += input;
		data.totals.output += output;
		data.totals.cacheRead += cacheRead;
		data.totals.cacheWrite += cacheWrite;
		data.totals.totalTokens += totalTokens;
		data.totals.cost += cost;
		await chrome.storage.local.set({ [STORAGE_KEY]: data });
	} catch {
		/* best effort */
	}
}

/** Record one finished tool execution's duration and error status. Best-effort, never throws. */
export async function recordToolExecution(result: ToolResultMessage): Promise<void> {
	if (!chrome.storage?.local) return;
	try {
		const data = await loadTelemetry();
		const prev = data.tools[result.toolName] ?? { calls: 0, errors: 0, totalMs: 0, lastUsed: 0 };
		const errText = result.isError
			? result.content
					.filter((c) => c.type === "text")
					.map((c) => c.text)
					.join(" ")
					.slice(0, 120)
			: undefined;
		data.tools[result.toolName] = {
			calls: prev.calls + 1,
			errors: prev.errors + (result.isError ? 1 : 0),
			totalMs: prev.totalMs + (result.durationMs ?? 0),
			lastError: errText ?? prev.lastError,
			lastUsed: result.timestamp || Date.now(),
		};
		await chrome.storage.local.set({ [STORAGE_KEY]: data });
	} catch {
		/* best effort */
	}
}

export interface TelemetrySummary {
	todayTurns: number;
	todayTokens: number;
	todayCost: number;
	totalTurns: number;
	totalTokens: number;
	totalInput: number;
	totalOutput: number;
	totalCacheRead: number;
	cacheHitRate: number;
	totalCost: number;
	avgDurationMs: number;
	topTools: { name: string; calls: number; errors: number; successRate: number; avgMs: number; lastError?: string }[];
	byModel: { key: string; turns: number; tokens: number; cost: number }[];
}

export function summarizeTelemetry(data: TelemetryData): TelemetrySummary {
	const d = today();
	let todayTurns = 0;
	let todayTokens = 0;
	let todayCost = 0;
	let durSum = 0;
	let durCount = 0;
	const modelMap = new Map<string, { turns: number; tokens: number; cost: number }>();

	for (const t of data.turns) {
		if (t.day === d) {
			todayTurns++;
			todayTokens += t.totalTokens;
			todayCost += t.cost;
		}
		if (t.durationMs > 0) {
			durSum += t.durationMs;
			durCount++;
		}
		const mk = `${t.provider}/${t.model}`;
		const cur = modelMap.get(mk) ?? { turns: 0, tokens: 0, cost: 0 };
		cur.turns += 1;
		cur.tokens += t.totalTokens;
		cur.cost += t.cost;
		modelMap.set(mk, cur);
	}

	const inputBase = data.totals.input + data.totals.cacheRead;
	const cacheHitRate = inputBase > 0 ? data.totals.cacheRead / inputBase : 0;

	const topTools = Object.entries(data.tools)
		.map(([name, s]) => ({
			name,
			calls: s.calls,
			errors: s.errors,
			successRate: s.calls > 0 ? (s.calls - s.errors) / s.calls : 1,
			avgMs: s.calls > 0 ? Math.round(s.totalMs / s.calls) : 0,
			lastError: s.lastError,
		}))
		.sort((a, b) => b.calls - a.calls)
		.slice(0, 20);

	const byModel = [...modelMap.entries()]
		.map(([key, v]) => ({ key, ...v }))
		.sort((a, b) => b.tokens - a.tokens)
		.slice(0, 8);

	return {
		todayTurns,
		todayTokens,
		todayCost,
		totalTurns: data.totals.turns,
		totalTokens: data.totals.totalTokens,
		totalInput: data.totals.input,
		totalOutput: data.totals.output,
		totalCacheRead: data.totals.cacheRead,
		cacheHitRate,
		totalCost: data.totals.cost,
		avgDurationMs: durCount > 0 ? Math.round(durSum / durCount) : 0,
		topTools,
		byModel,
	};
}
