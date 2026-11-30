// Runtime guardrails for the Agent loop:
// 1. Soft step budget per user turn (asks the user to continue after 25 tool calls).
// 2. Loop detector: blocks identical repeated tool calls (3+ consecutive identical calls, or 2+
//    identical calls after an error / unverified browser action) and injects corrective steering
//    after repeated failures or no-effect browser actions.
import type {
	AfterToolCallContext,
	AfterToolCallResult,
	AgentMessage,
	BeforeToolCallContext,
	BeforeToolCallResult,
} from "@earendil-works/pi-agent-core";
import type { BrowserStepDetails } from "./webTools";

export interface GuardrailsOptions {
	confirm: (message: string) => Promise<boolean>;
	/** Initial tool-call budget per user turn before asking the user to continue. */
	stepBudget?: number;
	/** Extra steps granted each time the user confirms continuing. */
	stepExtension?: number;
}

function stableJson(value: unknown): string {
	if (value === null || typeof value !== "object") return JSON.stringify(value);
	if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
	const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b));
	return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableJson(v)}`).join(",")}}`;
}

function lastUserMarker(messages: AgentMessage[]): number {
	for (let i = messages.length - 1; i >= 0; i--) {
		const m = messages[i];
		if (m.role === "user") return m.timestamp;
	}
	return 0;
}

/** Read-only / polling tools where 2 consecutive identical calls are occasionally legitimate. */
const RETRY_TOLERANT = new Set(["browser_snapshot", "browser_scroll", "list_tabs", "list_tasks"]);

export function createAgentGuardrails(options: GuardrailsOptions): {
	beforeToolCall: (ctx: BeforeToolCallContext) => Promise<BeforeToolCallResult | undefined>;
	afterToolCall: (ctx: AfterToolCallContext) => Promise<AfterToolCallResult | undefined>;
} {
	const baseBudget = options.stepBudget ?? 25;
	const extension = options.stepExtension ?? 15;

	let turnMarker = -1;
	let stepCount = 0;
	let currentBudget = baseBudget;
	let lastSig = "";
	let identicalStreak = 0;
	let lastOutcomeBad = false;
	let badStreak = 0;
	let badToolName = "";

	const syncTurn = (messages: AgentMessage[]) => {
		const marker = lastUserMarker(messages);
		if (marker !== turnMarker) {
			turnMarker = marker;
			stepCount = 0;
			currentBudget = baseBudget;
			lastSig = "";
			identicalStreak = 0;
			lastOutcomeBad = false;
			badStreak = 0;
			badToolName = "";
		}
	};

	const beforeToolCall = async (ctx: BeforeToolCallContext): Promise<BeforeToolCallResult | undefined> => {
		syncTurn(ctx.context.messages);

		// 1. Soft step budget check
		if (stepCount >= currentBudget) {
			const ok = await options.confirm(`AI 已连续执行 ${stepCount} 步工具操作，是否允许继续执行？`);
			if (!ok) {
				return {
					block: true,
					terminate: true,
					reason: "用户已暂停后续工具调用。请立即根据目前已获取的信息直接汇总并答复用户。",
				};
			}
			currentBudget += extension;
		}

		// 2. Identical-call loop guard
		const sig = `${ctx.toolCall.name}:${stableJson(ctx.args)}`;
		if (sig === lastSig) {
			const limit = lastOutcomeBad ? 2 : RETRY_TOLERANT.has(ctx.toolCall.name) ? 4 : 3;
			if (identicalStreak >= limit) {
				return {
					block: true,
					reason:
						`检测到重复循环：你已连续 ${identicalStreak} 次用完全相同的参数调用 ${ctx.toolCall.name}` +
						`${lastOutcomeBad ? "且前几次未成功或页面无变化" : ""}。请停止重复尝试，改换思路` +
						"（例如：用 browser_screenshot(marks=true) 观察页面实际状态、换用其他工具，或直接向用户说明卡点并询问下一步）。",
				};
			}
		}

		stepCount++;
		return undefined;
	};

	const afterToolCall = async (ctx: AfterToolCallContext): Promise<AfterToolCallResult | undefined> => {
		syncTurn(ctx.context.messages);

		const sig = `${ctx.toolCall.name}:${stableJson(ctx.args)}`;
		if (sig === lastSig) identicalStreak++;
		else {
			lastSig = sig;
			identicalStreak = 1;
		}

		const details = ctx.result.details as BrowserStepDetails | undefined;
		const noEffect = details?.effect === "unverifiable" || details?.effect === "failed";
		const bad = ctx.isError || noEffect;
		lastOutcomeBad = bad;

		if (bad) {
			if (ctx.toolCall.name === badToolName) badStreak++;
			else {
				badToolName = ctx.toolCall.name;
				badStreak = 1;
			}
		} else {
			badStreak = 0;
			badToolName = "";
		}

		// Inject a non-destructive steering hint when the same tool fails or has no effect twice in a row.
		if (bad && badStreak >= 2) {
			const hint = ctx.toolCall.name.startsWith("browser_")
				? `\n\n[系统纠偏] ${ctx.toolCall.name} 已连续 ${badStreak} 次失败或未能观察到页面变化。请不要继续用相同方式重复尝试：建议先调用 browser_screenshot(marks=true) 查看页面真实状态（是否存在遮挡弹窗、iframe 或需要滚动），或换一种方式操作，必要时直接请用户协助。`
				: `\n\n[系统纠偏] ${ctx.toolCall.name} 已连续 ${badStreak} 次出错。请检查参数、改用其他工具，或直接向用户说明失败原因。`;
			return {
				content: [...ctx.result.content, { type: "text", text: hint }],
				details: ctx.result.details,
				isError: ctx.isError,
			};
		}

		return undefined;
	};

	return { beforeToolCall, afterToolCall };
}
