// One live conversation, kept outside React so several can run at once: the one on screen and others still working
// in the background after the user went back or opened another conversation (useThread decides which is shown).
// A pi Agent, created lazily on send so settings and website-tool changes apply to the next turn, plus canvas messages
// (cards, user-action events), tool confirmations and messages queued while the AI works.
import type { Agent, AgentMessage } from "@earendil-works/pi-agent-core";
import type { ImageContent, TextContent } from "@earendil-works/pi-ai";
import { createWorkbenchAgent, type Surface, type WorkbenchAgentHandle } from "../../shared/ai/agent";
import { assistantText } from "../../shared/ai/complete";
import { CONTEXT_MARKER, type CardMessage, type EventMessage } from "../../shared/ai/messages";
import { assertConfigured } from "../../shared/ai/models";
import { recordAssistantTurn, recordToolExecution } from "../../shared/ai/telemetry";
import { suggestTitle } from "../../shared/ai/title";
import { type BrowserStepDetails, type ConfirmOptions, endBrowserRuns, forgetBrowserRun } from "../../shared/ai/webTools";
import { newId, put, update } from "../../shared/db";
import { listMemories } from "../../shared/features/memory";
import { listSkills } from "../../shared/features/skills";
import { loadSettings } from "../../shared/settings";
import { enabledTools } from "../../shared/sitetools/store";
import { photopeaSession, runPhotopea } from "../chat/photopea";

/** Something the user @-referenced in the composer; `context` is what the model sees. */
export interface Reference {
	id: string;
	label: string;
	context: string;
}

/** An image attached to a prompt (screenshot, uploaded file): base64 data as pi's ImageContent carries it. */
export interface ImageAttachment {
	data: string;
	mimeType: string;
}

/** A tool asked the user to allow something; the conversation shows it inline until answered. */
export interface PendingConfirmation {
	message: string;
	answer: (ok: boolean) => void;
}

/**
 * A message sent while the AI works. 插话 (`steer`) reaches it as soon as the current step finishes (a tool call or the
 * reply being written); 排队 (`followUp`) waits until it has finished the whole answer. Shown under the conversation
 * until delivered.
 */
export interface QueuedMessage {
	id: string;
	text: string;
	mode: "steer" | "followUp";
	message: AgentMessage;
}

/** What the user wrote, the references attached to it and its images. */
export function userTextOf(m: AgentMessage): { text: string; references: Omit<Reference, "id">[]; images: ImageContent[] } {
	if (m.role !== "user") return { text: "", references: [], images: [] };
	if (typeof m.content === "string") return { text: m.content, references: [], images: [] };
	const texts = m.content.filter((c): c is TextContent => c.type === "text").map((c) => c.text);
	const references: Omit<Reference, "id">[] = [];
	for (const block of texts.filter((t) => t.startsWith(CONTEXT_MARKER))) {
		for (const line of block.slice(CONTEXT_MARKER.length).split("\n")) {
			if (line.startsWith("- ")) {
				const [label, ...context] = line.slice(2).split(" | ");
				references.push({ label, context: context.join(" | ") });
			} else if (line.startsWith("  ") && references.length) {
				references[references.length - 1].context += `\n${line.slice(2)}`;
			}
		}
	}
	return {
		text: texts.filter((t) => !t.startsWith(CONTEXT_MARKER)).join("\n"),
		references,
		images: m.content.filter((c): c is ImageContent => c.type === "image"),
	};
}

/** Context lines are indented so multi-line contexts (files, page text) parse back unambiguously. */
function referenceBlock(references: Reference[]): string {
	return `${CONTEXT_MARKER}\n${references.map((r) => `- ${r.label} | ${r.context.replace(/\n/g, "\n  ")}`).join("\n")}`;
}

function titleOf(messages: AgentMessage[]): string {
	for (const m of messages) {
		const { text } = userTextOf(m);
		if (text) return text.replace(/\s+/g, " ").slice(0, 40);
	}
	return "新对话";
}

function base64ToBlob(data: string, mimeType: string): Blob {
	const bin = atob(data);
	const bytes = new Uint8Array(bin.length);
	for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
	return new Blob([bytes], { type: mimeType });
}

/** Tool results whose image card is a finished picture other image tools can take on (not screenshots or previews). */
const IMAGE_RESULT = /^(site_|photopea_export$)/;

/**
 * A transcript saved mid-run (the tab reloaded, was discarded or closed while a tool ran) can end with tool calls that
 * never got a result; providers reject such a history. Give each one an error result so the conversation continues.
 */
export function repairTranscript(messages: AgentMessage[]): AgentMessage[] {
	const out: AgentMessage[] = [];
	let open: { id: string; name: string }[] = [];
	const close = () => {
		for (const call of open) {
			out.push({ role: "toolResult", toolCallId: call.id, toolName: call.name, content: [{ type: "text", text: "这一步没有完成：页面在执行中被关闭或重新加载。" }], isError: true, timestamp: Date.now() });
		}
		open = [];
	};
	for (const m of messages) {
		if (m.role === "toolResult") {
			open = open.filter((c) => c.id !== m.toolCallId);
			out.push(m);
			continue;
		}
		close();
		out.push(m);
		if (m.role === "assistant") open = m.content.flatMap((b) => (b.type === "toolCall" ? [{ id: b.id, name: b.name }] : []));
	}
	close();
	return out;
}

export interface SessionHost {
	surface: Surface;
	/** Anything the conversation shows changed: messages, streaming text, busy, confirmations, queue, title. */
	changed: (session: ChatSession) => void;
	/** Bring the user back to this conversation: its tab to the front, the conversation on screen. */
	returnTo: (session: ChatSession) => void;
}

export class ChatSession {
	messages: AgentMessage[];
	streaming?: AgentMessage;
	pendingToolCalls: ReadonlySet<string> = new Set();
	busy = false;
	error?: string;
	/** The oldest unanswered tool confirmation, if any. */
	confirmation?: PendingConfirmation;
	/** Messages sent while the AI works, not delivered yet. */
	queued: QueuedMessage[] = [];
	/** The model-written title, once it has one. */
	private named?: string;
	private naming = false;
	private agent?: Agent;
	private preparePrompt?: WorkbenchAgentHandle["preparePrompt"];
	private unsubscribe?: () => void;
	/** Messages sent while the agent starts up or winds down wait for their own turn. */
	private heldSends: QueuedMessage[] = [];
	/** Settings or tools changed while a run was going: the agent is rebuilt once the run ends. */
	private stale = false;
	private confirmQueue: PendingConfirmation[] = [];

	constructor(
		readonly id: string,
		messages: AgentMessage[],
		named: string | undefined,
		private readonly host: SessionHost,
	) {
		this.messages = messages;
		this.named = named;
	}

	/** The model-written title once the first answer is in, else the first message. */
	get title(): string {
		return this.named ?? titleOf(this.messages);
	}

	private changed(): void {
		this.host.changed(this);
	}

	private async persist(): Promise<void> {
		if (this.messages.length === 0) return;
		await put("conversations", { id: this.id, title: this.title, named: this.named ? true : undefined, messages: this.messages, updatedAt: Date.now() });
	}

	/**
	 * After an answer, a conversation without a model-written title gets one from its first question and answer (older
	 * conversations too, the next time they are answered). Failures keep the first message as the title.
	 */
	private async autoName(): Promise<void> {
		if (this.named || this.naming) return;
		const question = this.messages.map((m) => userTextOf(m).text.trim()).find(Boolean);
		const answer = this.messages.map((m) => (m.role === "assistant" ? assistantText(m) : "")).find(Boolean);
		if (!question || !answer) return;
		this.naming = true;
		try {
			const title = await suggestTitle(question, answer);
			if (!title) return;
			this.named = title;
			this.changed();
			// The stored record, not this object's messages: the conversation may have finished in the background and
			// been let go, or been deleted (then there is nothing to update).
			await update("conversations", this.id, (c) => ({ ...c, title, named: true }));
		} catch {
			// keep the first message as the title; the next answer tries again
		} finally {
			this.naming = false;
		}
	}

	private confirm = (message: string, options?: ConfirmOptions): Promise<boolean> => {
		const { promise, resolve } = Promise.withResolvers<boolean>();
		let settled = false;
		const answer = (ok: boolean) => {
			if (settled) return;
			settled = true;
			this.confirmQueue = this.confirmQueue.filter((c) => c !== pending);
			this.confirmation = this.confirmQueue[0];
			this.changed();
			resolve(ok);
		};
		const pending: PendingConfirmation = { message, answer };
		this.confirmQueue = [...this.confirmQueue, pending];
		this.confirmation = this.confirmQueue[0];
		this.changed();
		options?.onReady?.(answer);
		// If the agent switched to a web tab while running, bring the user back unless this confirmation expects them to stay on the page (e.g. login / CAPTCHA takeover).
		if (!options?.stayOnPage && this.host.surface === "newtab" && document.hidden) this.host.returnTo(this);
		return promise;
	};

	private denyAll(): void {
		for (const c of this.confirmQueue) c.answer(false);
	}

	/** Forget every queued message (stop, the conversation closing); returns their texts. */
	private dropQueue(): string[] {
		this.agent?.clearAllQueues();
		this.heldSends = [];
		const texts = this.queued.map((q) => q.text);
		if (texts.length) {
			this.queued = [];
			this.changed();
		}
		return texts;
	}

	/** The latest image in this conversation, for image tools: one the user attached or one an image tool produced. */
	private lastImage = (): Blob | undefined => {
		for (let i = this.messages.length - 1; i >= 0; i--) {
			const m = this.messages[i];
			if (m.role === "toolResult") {
				const card = (m.details as BrowserStepDetails | undefined)?.card;
				const [head, data] = card?.kind === "image" && IMAGE_RESULT.test(m.toolName) ? card.src.split(",") : [];
				if (head?.startsWith("data:") && data) return base64ToBlob(data, head.slice(5).split(";")[0]);
				continue;
			}
			const { images } = userTextOf(m);
			const img = images[images.length - 1];
			if (img) return base64ToBlob(img.data, img.mimeType);
		}
		return undefined;
	};

	/** Let go of the agent and its own queued messages; held sends stay, they run as their own turns. */
	private dropAgent(): void {
		this.stale = false;
		this.unsubscribe?.();
		this.unsubscribe = undefined;
		this.agent?.clearAllQueues();
		const held = new Set(this.heldSends.map((h) => h.id));
		if (this.queued.some((q) => !held.has(q.id))) {
			this.queued = this.queued.filter((q) => held.has(q.id));
			this.changed();
		}
		this.agent?.abort();
		this.agent = undefined;
		this.preparePrompt = undefined;
		this.denyAll();
	}

	/** Settings or website tools changed: the conversation builds a new agent on its next send (after a running answer). */
	dropIdleAgent(): void {
		if (this.busy) this.stale = true;
		else this.dropAgent();
	}

	/** The conversation is let go (closed, deleted, the page unloading): stop its run. It is saved as it goes. */
	dispose(): void {
		this.dropQueue();
		this.dropAgent();
		forgetBrowserRun(this.id);
	}

	/** SidePanel zero-roundtrip context: current active web tab title & URL (non-blocking, best-effort). */
	private async sidepanelTabHint(): Promise<string | undefined> {
		if (this.host.surface !== "sidepanel" || !chrome.tabs?.query) return undefined;
		try {
			const [cur] = await chrome.tabs.query({ active: true, currentWindow: true });
			const tab = cur?.url && /^https?:/.test(cur.url)
				? cur
				: (await chrome.tabs.query({ active: true, lastFocusedWindow: true })).find((t) => t.url && /^https?:/.test(t.url));
			if (!tab?.id || !tab.url) return undefined;
			return `[当前正在浏览的网页] 标题：${tab.title || "无标题"} | 网址：${tab.url}（tabId=${tab.id}；如需完整正文可调用 get_active_tab）`;
		} catch {
			return undefined;
		}
	}

	private async ensureAgent(): Promise<Agent> {
		if (this.agent) return this.agent;
		const [settings, siteTools, skills, memories] = await Promise.all([loadSettings(), enabledTools(), listSkills(), listMemories()]);
		assertConfigured(settings);
		const { surface } = this.host;
		const { agent, preparePrompt } = createWorkbenchAgent({
			settings,
			surface,
			sessionId: this.id,
			skills,
			memories,
			// Drop stored system messages so the current prompt (date, settings) leads the transcript.
			messages: this.messages.filter((m) => m.role !== "system"),
			host: {
				confirm: this.confirm,
				siteTools,
				lastImage: this.lastImage,
				photopea: runPhotopea,
				photopeaSession,
				run: {
					id: this.id,
					// The 停止 button on the page's agent status pill stops this run.
					abort: () => {
						this.denyAll();
						this.dropQueue();
						this.agent?.abort();
					},
					returnToChat: surface === "newtab" ? () => this.host.returnTo(this) : undefined,
				},
			},
		});
		this.preparePrompt = preparePrompt;
		this.unsubscribe = agent.subscribe(async (event) => {
			switch (event.type) {
				case "message_update":
					this.streaming = agent.state.streamingMessage;
					this.changed();
					return;
				case "message_end":
					// The finished message is now in state.messages; keeping it as `streaming` would render it twice.
					this.messages = [...agent.state.messages];
					this.streaming = undefined;
					this.pendingToolCalls = new Set(agent.state.pendingToolCalls);
					// A queued message just reached the model: it is part of the conversation now.
					if (event.message.role === "user") this.queued = this.queued.filter((q) => q.message !== event.message);
					if (event.message.role === "assistant") void recordAssistantTurn(event.message);
					else if (event.message.role === "toolResult") void recordToolExecution(event.message);
					this.changed();
					// Saved as the run goes, so a reload, a discarded tab or another new tab never loses the conversation.
					void this.persist();
					return;
				case "message_start":
				case "tool_execution_start":
					this.messages = [...agent.state.messages];
					this.pendingToolCalls = new Set(agent.state.pendingToolCalls);
					this.changed();
					return;
				case "tool_execution_end":
					this.messages = [...agent.state.messages];
					this.pendingToolCalls = new Set(agent.state.pendingToolCalls);
					this.changed();
					void this.persist();
					return;
				case "agent_end": {
					this.messages = [...agent.state.messages];
					this.streaming = undefined;
					this.pendingToolCalls = new Set();
					this.changed();
					const last = agent.state.messages.findLast((m) => m.role === "assistant");
					const finished = last?.role === "assistant" && last.stopReason !== "aborted" && last.stopReason !== "error";
					const aborted = last?.role === "assistant" && last.stopReason === "aborted";
					endBrowserRuns(this.id, finished, !aborted);
					await this.persist();
					if (finished) void this.autoName();
					// A tool saved during the run (save_site_tool) or a setting changed mid-run reaches the next answer.
					if (this.stale) this.dropAgent();
					return;
				}
			}
		});
		this.agent = agent;
		return agent;
	}

	/** Send a prompt. While the agent works it becomes a 插话 (`steer`), or with `followUp` waits for the answer to finish. */
	async send(text: string, references: Reference[], images: ImageAttachment[], followUp: boolean): Promise<void> {
		const prompt = text.trim() || (images.length ? "请看这张图片。" : "");
		if (!prompt) return;
		this.error = undefined;
		const content: (TextContent | ImageContent)[] = [{ type: "text", text: prompt }];
		if (references.length) content.push({ type: "text", text: referenceBlock(references) });
		for (const img of images) content.push({ type: "image", data: img.data, mimeType: img.mimeType });
		const message: AgentMessage = { role: "user", content, timestamp: Date.now() };

		const working = this.agent?.state.isStreaming ? this.agent : undefined;
		if (working) {
			const mode = followUp ? "followUp" : "steer";
			this.queued = [...this.queued, { id: newId(), text: prompt, mode, message }];
			this.changed();
			if (mode === "steer") working.steer(message);
			else working.followUp(message);
			return;
		}

		if (this.busy) {
			const held: QueuedMessage = { id: newId(), text: prompt, mode: "followUp", message };
			this.queued = [...this.queued, held];
			this.heldSends.push(held);
			this.changed();
			return;
		}

		// Busy from the start, before the agent is built, so leaving right after sending keeps it running.
		this.busy = true;
		this.changed();
		let next: AgentMessage | undefined = message;
		while (next) {
			await this.runTurn(next);
			if (this.stale) this.dropAgent();
			const held = this.heldSends.shift();
			if (held) this.queued = this.queued.filter((q) => q !== held);
			next = held?.message;
		}
		this.busy = false;
		this.changed();
	}

	private async runTurn(message: AgentMessage): Promise<void> {
		this.error = undefined;
		this.changed();
		try {
			const [agent, tabHint] = await Promise.all([this.ensureAgent(), this.sidepanelTabHint()]);
			this.preparePrompt?.(message, tabHint);
			await agent.prompt(message);
			// A message queued just as the run wound down misses its last poll; run it now. Stop clears the queues.
			while (this.agent === agent && agent.hasQueuedMessages()) await agent.continue();
			if (agent.state.errorMessage) this.error = agent.state.errorMessage;
		} catch (err) {
			this.error = (err as Error).message;
			this.streaming = undefined;
			this.changed();
		}
	}

	/** Take back a queued message before the AI sees it. */
	unqueue(id: string): void {
		this.queued = this.queued.filter((q) => q.id !== id);
		this.heldSends = this.heldSends.filter((q) => q.id !== id);
		this.changed();
		const agent = this.agent;
		if (!agent) return;
		// pi's queues cannot drop one entry: rebuild them from what is left, in order.
		agent.clearAllQueues();
		for (const q of this.queued) {
			if (q.mode === "steer") agent.steer(q.message);
			else agent.followUp(q.message);
		}
	}

	/** Add a card or a user-action event; with a run going, after it settles so the transcript stays well-formed. */
	async append(message: CardMessage | EventMessage): Promise<void> {
		const agent = this.agent;
		if (agent) {
			await agent.waitForIdle();
			agent.state.messages = [...agent.state.messages, message];
			this.messages = [...agent.state.messages];
		} else {
			this.messages = [...this.messages, message];
		}
		this.changed();
		await this.persist();
	}

	/** Stop the run; returns the texts of queued messages it dropped, so they can go back into the composer. */
	abort(): string[] {
		this.denyAll();
		const dropped = this.dropQueue();
		this.agent?.abort();
		return dropped;
	}
}
