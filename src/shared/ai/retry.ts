// Transient API error retry for both streaming agent turns and one-shot completions.
// Uses pi-ai's built-in isRetryableAssistantError / retryDelayMs / retryAssistantCall and
// extends them with browser fetch/network failure patterns while strictly respecting AbortSignal.
import type { StreamFn } from "@earendil-works/pi-agent-core";
import {
	type AssistantMessage,
	type AssistantMessageEvent,
	createAssistantMessageEventStream,
	isContextOverflow,
	isRetryableAssistantError,
	retryAssistantCall,
	retryDelayMs,
	type RetryPolicy,
} from "@earendil-works/pi-ai";

export const DEFAULT_RETRY_POLICY: RetryPolicy = {
	enabled: true,
	maxRetries: 2,
	baseDelayMs: 1000,
	maxAgentDelayMs: 8000,
};

const EXTRA_TRANSIENT = /failed to fetch|network ?error|load failed|err_network|err_connection|econnreset|etimedout|socket hang up|502|503|504|529|rate.?limit|too many requests|overloaded|temporarily unavailable/i;
const NON_RETRYABLE = /invalid.?api.?key|unauthorized|forbidden|authentication|billing|quota|insufficient.?balance|model.?not.?found|401\b|403\b|404\b/i;

export function isTransientError(message: AssistantMessage, contextWindow?: number): boolean {
	if (message.stopReason !== "error") return false;
	if (isContextOverflow(message, contextWindow)) return false;
	const err = message.errorMessage ?? "";
	if (NON_RETRYABLE.test(err)) return false;
	return isRetryableAssistantError(message) || EXTRA_TRANSIENT.test(err);
}

function abortableSleep(ms: number, signal?: AbortSignal): Promise<boolean> {
	if (signal?.aborted) return Promise.resolve(false);
	return new Promise((resolve) => {
		const timer = setTimeout(() => {
			signal?.removeEventListener("abort", onAbort);
			resolve(true);
		}, ms);
		const onAbort = () => {
			clearTimeout(timer);
			resolve(false);
		};
		signal?.addEventListener("abort", onAbort, { once: true });
	});
}

/** One-shot completion with bounded exponential backoff on transient failures. */
export async function completeWithRetry(
	produce: () => Promise<AssistantMessage>,
	signal?: AbortSignal,
	policy: RetryPolicy = DEFAULT_RETRY_POLICY,
): Promise<AssistantMessage> {
	return retryAssistantCall(produce, policy, signal);
}

/**
 * Wraps a pi-agent-core StreamFn with automatic retry on transient provider/network errors
 * that happen before any assistant content has streamed to the user.
 * Honors the StreamFn contract: never throws, always returns an AssistantMessageEventStream.
 */
export function withRetryStream(base: StreamFn, policy: RetryPolicy = DEFAULT_RETRY_POLICY): StreamFn {
	if (!policy.enabled || policy.maxRetries <= 0) return base;

	return (model, context, options) => {
		const out = createAssistantMessageEventStream();
		const signal = options?.signal;

		void (async () => {
			for (let attempt = 0; attempt <= policy.maxRetries; attempt++) {
				let startedEvent: AssistantMessageEvent | undefined;
				let emittedToCaller = false;
				let shouldRetry = false;
				let terminalEvent: AssistantMessageEvent | undefined;

				try {
					const inner = await base(model, context, options);
					for await (const event of inner) {
						if (event.type === "start") {
							startedEvent = event;
							continue;
						}
						if (event.type === "error") {
							if (
								!emittedToCaller &&
								attempt < policy.maxRetries &&
								!signal?.aborted &&
								isTransientError(event.error, model.contextWindow)
							) {
								shouldRetry = true;
								break;
							}
							if (!emittedToCaller && startedEvent) {
								out.push(startedEvent);
								emittedToCaller = true;
							}
							terminalEvent = event;
							out.push(event);
							out.end(event.error);
							return;
						}
						if (!emittedToCaller) {
							if (startedEvent) out.push(startedEvent);
							emittedToCaller = true;
						}
						out.push(event);
						if (event.type === "done") {
							out.end(event.message);
							return;
						}
					}

					if (!shouldRetry) {
						const finalMsg = await inner.result();
						if (
							!emittedToCaller &&
							attempt < policy.maxRetries &&
							!signal?.aborted &&
							isTransientError(finalMsg, model.contextWindow)
						) {
							shouldRetry = true;
						} else {
							if (!emittedToCaller && startedEvent) out.push(startedEvent);
							if (!terminalEvent) {
								if (finalMsg.stopReason === "error" || finalMsg.stopReason === "aborted") {
									out.push({ type: "error", reason: finalMsg.stopReason, error: finalMsg });
								} else {
									out.push({ type: "done", reason: finalMsg.stopReason === "pending" ? "stop" : finalMsg.stopReason, message: finalMsg });
								}
							}
							out.end(finalMsg);
							return;
						}
					}
				} catch (err) {
					const msg = (err as Error)?.message || String(err);
					const canRetry = !emittedToCaller && attempt < policy.maxRetries && !signal?.aborted && !NON_RETRYABLE.test(msg);
					if (!canRetry) {
						const errorMessage: AssistantMessage = {
							role: "assistant",
							content: [],
							api: model.api,
							provider: model.provider,
							model: model.id,
							usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
							stopReason: signal?.aborted ? "aborted" : "error",
							errorMessage: msg,
							timestamp: Date.now(),
						};
						out.push({ type: "error", reason: errorMessage.stopReason as "error" | "aborted", error: errorMessage });
						out.end(errorMessage);
						return;
					}
					shouldRetry = true;
				}

				if (shouldRetry) {
					const delay = retryDelayMs(policy, attempt + 1);
					const ok = await abortableSleep(delay, signal);
					if (!ok) {
						const aborted: AssistantMessage = {
							role: "assistant",
							content: [],
							api: model.api,
							provider: model.provider,
							model: model.id,
							usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
							stopReason: "aborted",
							errorMessage: "已取消",
							timestamp: Date.now(),
						};
						out.push({ type: "error", reason: "aborted", error: aborted });
						out.end(aborted);
						return;
					}
				}
			}
		})();

		return out;
	};
}
