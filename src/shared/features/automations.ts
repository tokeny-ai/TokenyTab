// Scheduled autonomous Agent workflows: user-configured recurring tasks powered by chrome.alarms
// and executed headlessly in the offscreen document (or on-demand from Settings).
// Background runs always enforce safe mode (confirm = false) so irreversible web actions never run unattended.
import { createWorkbenchAgent } from "../ai/agent";
import { assistantText } from "../ai/complete";
import { recordAssistantTurn, recordToolExecution } from "../ai/telemetry";
import { newId, put } from "../db";
import { createNote } from "../records";
import { loadSettings } from "../settings";
import { enabledTools } from "../sitetools/store";
import { listMemories } from "./memory";
import { listSkills } from "./skills";

export type AutomationSchedule = "daily" | "weekly" | "interval";

export interface AutomationRule {
	id: string;
	name: string;
	/** Prompt / instruction given to the autonomous Agent (can invoke /skills, site_*, tasks, notes, brief…). */
	prompt: string;
	enabled: boolean;
	schedule: AutomationSchedule;
	/** 0–23 for daily / weekly. */
	hour: number;
	/** 0–59 for daily / weekly. */
	minute: number;
	/** 0 (Sun) – 6 (Sat) for weekly; default 5 (Friday). */
	weekday?: number;
	/** Hours between runs for interval schedule (1–24). */
	intervalHours?: number;
	/** Save finished output into 知识库 as a Note. */
	saveToNote?: boolean;
	/** Send a browser notification when finished. */
	notify?: boolean;
	lastRunAt?: number;
	lastStatus?: "ok" | "error";
	lastSummary?: string;
	lastError?: string;
	lastConversationId?: string;
	createdAt: number;
}

const STORAGE_KEY = "automations";
const WEEKDAY_NAMES = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];

export function describeSchedule(rule: Pick<AutomationRule, "schedule" | "hour" | "minute" | "weekday" | "intervalHours">): string {
	const hh = String(rule.hour ?? 9).padStart(2, "0");
	const mm = String(rule.minute ?? 0).padStart(2, "0");
	if (rule.schedule === "interval") return `每隔 ${Math.max(1, rule.intervalHours ?? 6)} 小时`;
	if (rule.schedule === "weekly") return `每${WEEKDAY_NAMES[rule.weekday ?? 5] ?? "周五"} ${hh}:${mm}`;
	return `每天 ${hh}:${mm}`;
}

export async function listAutomations(): Promise<AutomationRule[]> {
	if (!chrome.storage?.local) return [];
	const res = await chrome.storage.local.get(STORAGE_KEY);
	const raw = res[STORAGE_KEY];
	return Array.isArray(raw) ? (raw as AutomationRule[]).sort((a, b) => b.createdAt - a.createdAt) : [];
}

async function writeAutomations(list: AutomationRule[]): Promise<void> {
	if (!chrome.storage?.local) return;
	await chrome.storage.local.set({ [STORAGE_KEY]: list });
}

export async function saveAutomation(
	input: Omit<AutomationRule, "id" | "createdAt"> & { id?: string; createdAt?: number },
): Promise<AutomationRule> {
	const list = await listAutomations();
	const existing = input.id ? list.find((r) => r.id === input.id) : undefined;
	const rule: AutomationRule = {
		...existing,
		...input,
		id: existing?.id ?? input.id ?? newId(),
		hour: Math.min(23, Math.max(0, Math.floor(input.hour ?? 9))),
		minute: Math.min(59, Math.max(0, Math.floor(input.minute ?? 0))),
		weekday: input.schedule === "weekly" ? Math.min(6, Math.max(0, Math.floor(input.weekday ?? 5))) : undefined,
		intervalHours: input.schedule === "interval" ? Math.min(24, Math.max(1, Math.floor(input.intervalHours ?? 6))) : undefined,
		saveToNote: input.saveToNote ?? true,
		notify: input.notify ?? true,
		createdAt: existing?.createdAt ?? input.createdAt ?? Date.now(),
	};
	const next = [rule, ...list.filter((r) => r.id !== rule.id)];
	await writeAutomations(next);
	return rule;
}

export async function deleteAutomation(id: string): Promise<void> {
	const list = await listAutomations();
	await writeAutomations(list.filter((r) => r.id !== id));
}

/**
 * Pure due-check used by the service worker's periodic alarm.
 * Handles sleep/missed ticks cleanly while ensuring a rule never fires twice in the same window.
 */
export function isAutomationDue(rule: AutomationRule, nowMs = Date.now()): boolean {
	if (!rule.enabled) return false;
	const last = rule.lastRunAt ?? 0;

	if (rule.schedule === "interval") {
		const intervalMs = Math.max(1, rule.intervalHours ?? 6) * 3600_000;
		return nowMs - last >= intervalMs;
	}

	const now = new Date(nowMs);
	const slot = new Date(now.getFullYear(), now.getMonth(), now.getDate(), rule.hour, rule.minute, 0, 0);

	if (rule.schedule === "daily") {
		return nowMs >= slot.getTime() && last < slot.getTime();
	}

	// weekly
	const targetDay = rule.weekday ?? 5;
	if (now.getDay() !== targetDay) return false;
	return nowMs >= slot.getTime() && last < slot.getTime();
}

export async function findDueAutomations(nowMs = Date.now()): Promise<AutomationRule[]> {
	const list = await listAutomations();
	return list.filter((r) => isAutomationDue(r, nowMs));
}

/** Execute one automation headlessly with safe-mode guardrails, saving conversation + optional note. */
export async function runAutomation(id: string): Promise<AutomationRule | undefined> {
	const list = await listAutomations();
	const rule = list.find((r) => r.id === id);
	if (!rule) return undefined;

	const runStarted = Date.now();
	const convId = newId();

	// Mark lastRunAt immediately so overlapping alarm ticks do not double-fire this rule.
	await writeAutomations(list.map((r) => (r.id === id ? { ...r, lastRunAt: runStarted } : r)));

	try {
		const [settings, siteTools, skills, memories] = await Promise.all([
			loadSettings(),
			enabledTools(),
			listSkills(),
			listMemories(),
		]);
		const { agent, preparePrompt } = createWorkbenchAgent({
			settings,
			surface: "newtab",
			sessionId: convId,
			skills,
			memories,
			host: {
				// Autonomous unattended runs NEVER confirm destructive or form-submitting actions.
				confirm: async () => false,
				siteTools,
			},
		});

		const unsub = agent.subscribe((event) => {
			if (event.type === "message_end") {
				if (event.message.role === "assistant") void recordAssistantTurn(event.message);
				else if (event.message.role === "toolResult") void recordToolExecution(event.message);
			}
		});

		const promptMsg = {
			role: "user" as const,
			content: `【定时自动任务：${rule.name}】\n${rule.prompt}\n\n（注意：当前为后台定时运行，请直接完成整理并输出清晰、可阅读的 Markdown 结果。）`,
			timestamp: runStarted,
		};
		preparePrompt(promptMsg);

		try {
			await agent.prompt(promptMsg);
		} finally {
			unsub();
		}

		const finalAssistant = [...agent.state.messages].reverse().find((m) => m.role === "assistant");
		const answer = finalAssistant && finalAssistant.role === "assistant" ? assistantText(finalAssistant) : "";
		if (!answer) {
			const errMsg =
				finalAssistant && finalAssistant.role === "assistant" && finalAssistant.errorMessage
					? finalAssistant.errorMessage
					: "模型未返回有效内容";
			throw new Error(errMsg);
		}

		const dateLabel = new Date(runStarted).toLocaleDateString("zh-CN", { month: "numeric", day: "numeric" });
		const title = `⏰ ${rule.name} (${dateLabel})`;
		await put("conversations", {
			id: convId,
			title,
			named: true,
			messages: agent.state.messages,
			updatedAt: Date.now(),
		});

		if (rule.saveToNote !== false) {
			await createNote({
				kind: "note",
				title,
				content: answer,
				tags: ["定时任务", rule.name],
			});
		}

		const summary = answer.replace(/\s+/g, " ").slice(0, 140);
		const updated: AutomationRule = {
			...rule,
			lastRunAt: runStarted,
			lastStatus: "ok",
			lastSummary: summary,
			lastError: undefined,
			lastConversationId: convId,
		};
		const latestList = await listAutomations();
		await writeAutomations(latestList.map((r) => (r.id === id ? updated : r)));

		if (rule.notify !== false && chrome.notifications?.create) {
			chrome.notifications.create(`auto-${rule.id}-${runStarted}`, {
				type: "basic",
				iconUrl: "icons/128.png",
				title: `定时任务已完成 · ${rule.name}`,
				message: summary.slice(0, 100),
			});
		}
		return updated;
	} catch (err) {
		const message = (err as Error)?.message || String(err);
		const updated: AutomationRule = {
			...rule,
			lastRunAt: runStarted,
			lastStatus: "error",
			lastError: message.slice(0, 200),
		};
		const latestList = await listAutomations();
		await writeAutomations(latestList.map((r) => (r.id === id ? updated : r)));
		return updated;
	}
}
