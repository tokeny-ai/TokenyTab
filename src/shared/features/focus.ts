import { completeText } from "../ai/complete";
import { hasProviderCredentials } from "../ai/models";
import { get, update } from "../db";
import { loadFocus, loadSettings, saveFocus } from "../settings";
import type { FocusSession } from "../types";

export async function startFocus(goal: string, minutes: number): Promise<void> {
	const current = await loadFocus();
	if (current.active) throw new Error(`已有进行中的专注：${current.goal}`);
	const startedAt = Date.now();
	const endsAt = startedAt + minutes * 60_000;
	await saveFocus({ active: true, goal, startedAt, endsAt, interruptions: 0, visits: {} });
	await chrome.alarms.create("focus-end", { when: endsAt });
}

/** AI review of a finished focus session: what went well, where attention leaked, one suggestion. */
export async function reviewFocusSession(id: string, signal?: AbortSignal): Promise<FocusSession | undefined> {
	const session = await get("focusSessions", id);
	if (!session || session.review) return session;
	const settings = await loadSettings();
	if (!hasProviderCredentials(settings, settings.provider)) return session;
	const minutes = Math.round((session.endedAt - session.startedAt) / 60_000);
	const visits = Object.entries(session.visits)
		.sort((a, b) => b[1] - a[1])
		.slice(0, 20)
		.map(([host, n]) => `${host} ×${n}`)
		.join("、");
	const review = await completeText({
		signal,
		system: "你是一位温和的专注教练。根据一次专注会话的数据写简短复盘：肯定进展，指出注意力流失点，给一个具体可执行的建议。",
		prompt: `目标：${session.goal}\n时长：${minutes} 分钟\n被提醒分心次数：${session.interruptions}\n访问过的网站：${visits || "（无记录）"}\n\n用 3 行 Markdown 输出，每行 ≤50 字。`,
	});
	return update("focusSessions", id, (s) => ({ ...s, review }));
}
