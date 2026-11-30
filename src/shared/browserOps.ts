// Browser automation over the vendored page bridge (public/content.js): accessibility snapshots with
// [ref=eN] handles, ref-based click / type / scroll, form-field extraction and filling, coordinate clicks
// and Set-of-Mark screenshots. Used by the TokenyTab agent (extension pages, with the visible agent cursor
// overlay) and by 添加网站工具 (which opens the page it reads); each driver keeps its own target tab.

export interface Snapshot {
	url: string;
	title: string;
	snapshot: string;
	refCount?: number;
}

/** What the page observed between an action and the snapshot after it. */
export interface PageEffect {
	mutations: number;
	urlChanged: boolean;
}

/** The element an action hit, as the page bridge describes it. */
export interface ActionTarget {
	tag?: string;
	role?: string;
	type?: string;
	name: string;
	/** A submit button of a form (or an image input). */
	submit?: boolean;
	inForm?: boolean;
}

export type ActionResult = Snapshot & {
	navigated?: boolean;
	/** Set when a click opened a new tab (e.g. target="_blank") and the driver automatically followed it. */
	openedTabId?: number;
	effect?: PageEffect;
	target?: ActionTarget;
	/** Field value read back after typing/selecting (passwords masked). */
	value?: string;
	verified?: boolean;
};

export interface FormFieldOption {
	value: string;
	label: string;
	ref?: string;
	selected?: boolean;
	checked?: boolean;
	disabled?: boolean;
}

export interface FormField {
	ref: string;
	/** Input type (text, email, date, checkbox, radio, file…), textarea, select, multiselect, richtext, combobox, checkbox-aria, radio-aria. */
	kind: string;
	label: string;
	name?: string;
	group?: string;
	value?: string;
	checked?: boolean;
	required?: boolean;
	disabled?: boolean;
	readonly?: boolean;
	placeholder?: string;
	options?: FormFieldOption[];
	min?: string;
	max?: string;
	maxLength?: number;
	pattern?: string;
	/** Index into FormSchema.forms. */
	form?: number;
}

export interface FormInfo {
	index: number;
	ref: string;
	name: string;
	action: string;
	method: string;
	submits: { ref: string; label: string }[];
}

export interface FormSchema {
	url: string;
	title: string;
	fields: FormField[];
	forms: FormInfo[];
	truncated?: boolean;
}

export type FieldValue = string | boolean | string[];

export interface FillResult {
	ref: string;
	label: string;
	/** Value read back from the page (passwords masked, checkboxes as 已勾选/未勾选). */
	value: string;
	verified: boolean;
	error?: string;
}

/** A Set-of-Mark label drawn over an interactive element; x/y is its centre in viewport CSS pixels. */
export interface Mark {
	ref: string;
	role: string;
	name: string;
	x: number;
	y: number;
}

export interface Viewport {
	width: number;
	height: number;
	dpr: number;
}

export interface Screenshot {
	data: string;
	mimeType: "image/png";
	dataUrl: string;
	marks?: Mark[];
	viewport?: Viewport;
}

type ContentResponse = { success?: boolean; error?: string } & Record<string, unknown>;

export function sleep(ms: number): Promise<void> {
	const { promise, resolve } = Promise.withResolvers<void>();
	setTimeout(resolve, ms);
	return promise;
}

async function tabExists(tabId: number | null): Promise<boolean> {
	if (typeof tabId !== "number") return false;
	try {
		await chrome.tabs.get(tabId);
		return true;
	} catch {
		return false;
	}
}

export function waitForTabLoad(tabId: number, timeoutMs = 30000): Promise<void> {
	const { promise, resolve } = Promise.withResolvers<void>();
	let done = false;
	const finish = () => {
		if (done) return;
		done = true;
		chrome.tabs.onUpdated.removeListener(listener);
		setTimeout(resolve, 300);
	};
	const listener = (id: number, info: chrome.tabs.OnUpdatedInfo) => {
		if (id === tabId && info.status === "complete") finish();
	};
	chrome.tabs.onUpdated.addListener(listener);
	// A fast page can finish before the listener attaches; the old page's "complete" status must not
	// end the wait early, so only trust the polled status after a short delay.
	setTimeout(() => {
		void chrome.tabs.get(tabId).then(
			(t) => t.status === "complete" && finish(),
			() => finish(),
		);
	}, 1000);
	setTimeout(finish, timeoutMs);
	return promise;
}

function rawSend(tabId: number, message: unknown): Promise<ContentResponse | undefined> {
	const { promise, resolve, reject } = Promise.withResolvers<ContentResponse | undefined>();
	chrome.tabs.sendMessage(tabId, message, (response: ContentResponse | undefined) => {
		const err = chrome.runtime.lastError;
		if (err) reject(new Error(err.message || "content script 未就绪"));
		else resolve(response);
	});
	return promise;
}

/** Message the page bridge; injects it once if the tab was opened before the extension loaded. */
export async function sendToPage<T = ContentResponse>(tabId: number, message: Record<string, unknown>): Promise<T> {
	let response: ContentResponse | undefined;
	try {
		response = await rawSend(tabId, message);
	} catch (err) {
		// Only a missing receiver means "not injected yet". A channel that closed mid-action (the page
		// navigated away) must not resend: that would repeat a click or a submit on the next page.
		if (!/Receiving end does not exist|Could not establish connection/i.test((err as Error).message)) throw err;
		await chrome.scripting.executeScript({ target: { tabId }, files: ["content.js"] });
		response = await rawSend(tabId, message);
	}
	if (!response) throw new Error("页面没有响应（可能是浏览器内置页面）");
	if (response.success === false) throw new Error(response.error || "页面操作失败");
	return response as T;
}

/** The page unloaded while answering an action (it navigated): that is the action's effect, not a failure. */
const CLOSED_CHANNEL = /message channel closed|message port closed/i;

async function settle(tabId: number, timeout = 2000, stableMs = 300): Promise<void> {
	try {
		await sendToPage(tabId, { action: "waitForStable", timeout, stableMs });
	} catch {
		/* the page may not accept scripts; continue with what we have */
	}
}

async function resetRefs(tabId: number): Promise<void> {
	try {
		await sendToPage(tabId, { action: "resetRefs" });
	} catch {
		/* ignore */
	}
}

/**
 * Watches for a navigation started by an action. Attach it before sending the action (the cursor animation
 * delays the click, and a fast navigation can begin before the page answers); `done()` waits 500 ms
 * more for one to start, then for it to load, and resolves whether it happened.
 */
function watchNavigation(tabId: number): { done(): Promise<boolean> } {
	let loaded: Promise<void> | undefined;
	const listener = (id: number, info: chrome.tabs.OnUpdatedInfo) => {
		if (id !== tabId || !(info.status === "loading" || info.url) || loaded) return;
		chrome.tabs.onUpdated.removeListener(listener);
		loaded = waitForTabLoad(tabId);
	};
	chrome.tabs.onUpdated.addListener(listener);
	return {
		async done() {
			if (!loaded) await sleep(500);
			chrome.tabs.onUpdated.removeListener(listener);
			if (!loaded) return false;
			await loaded;
			return true;
		},
	};
}

/** Watches for a child tab opened by a click (e.g. target="_blank" or window.open) from `openerTabId`. */
function watchNewTab(openerTabId: number): { take(): number | null; stop(): void } {
	let createdId: number | null = null;
	const listener = (tab: chrome.tabs.Tab) => {
		if (createdId === null && tab.id !== undefined && tab.openerTabId === openerTabId) {
			createdId = tab.id;
		}
	};
	chrome.tabs?.onCreated?.addListener(listener);
	return {
		take() {
			chrome.tabs?.onCreated?.removeListener(listener);
			return createdId;
		},
		stop() {
			chrome.tabs?.onCreated?.removeListener(listener);
		},
	};
}

/** The Chrome tab group every tab TokenyTab's agent opens goes into, so its work stays out of the user's tabs. */
export const AGENT_TAB_GROUP: { title: string; color: chrome.tabGroups.UpdateProperties["color"] } = { title: "Tokeny操作网页组", color: "purple" };

/** Put a tab into the agent's group in its window (reusing the group when it exists). Best effort. */
export async function groupAgentTab(tabId: number): Promise<void> {
	if (!chrome.tabs?.group || !chrome.tabGroups) return;
	try {
		const { windowId } = await chrome.tabs.get(tabId);
		const [existing] = await chrome.tabGroups.query({ windowId, title: AGENT_TAB_GROUP.title });
		if (existing) {
			await chrome.tabs.group({ groupId: existing.id, tabIds: [tabId] });
			return;
		}
		const groupId = await chrome.tabs.group({ tabIds: [tabId], createProperties: { windowId } });
		await chrome.tabGroups.update(groupId, { title: AGENT_TAB_GROUP.title, color: AGENT_TAB_GROUP.color, collapsed: false });
	} catch {
		/* the window cannot group tabs (popup, devtools) */
	}
}

export interface BrowserDriverOptions {
	/** Owner id of the visible agent cursor + status pill (its 停止 button reports this id). */
	overlay?: string;
	/** The pill also offers 回到对话 (the owner is a TokenyTab tab the user can switch back to). */
	overlayBack?: boolean;
	/** Put tabs opened by this driver into a dedicated Chrome tab group. */
	group?: { title: string; color?: chrome.tabGroups.UpdateProperties["color"] };
	/** Switch back to the tab the user was on before this run opened/activated tabs when endRun ends. */
	returnOnEnd?: boolean;
	/** Called after returning to the origin tab (e.g. ensure TokenyTab is showing the conversation view). */
	onReturn?: () => void;
}

export class BrowserDriver {
	private tabId: number | null = null;
	private owns = false;
	private groupId: number | null = null;
	/** Active tab before the current run opened or activated a tab, so endRun() can switch back. */
	private returnTabId: number | null = null;
	private returnWindowId: number | null = null;
	/** Tabs created or activated by this driver during the current run. */
	private readonly operatedTabs = new Set<number>();
	/** True when the run closed a tab that was active, so endRun() still returns to the origin tab. */
	private closedActiveTab = false;
	/** Tabs that showed the agent overlay this run, so endRun() can take it down. */
	private readonly overlayTabs = new Set<number>();
	private readonly overlay?: string;
	private readonly overlayBack: boolean;
	private readonly group?: { title: string; color?: chrome.tabGroups.UpdateProperties["color"] };
	private readonly returnOnEnd: boolean;
	private readonly onReturn?: () => void;

	/**
	 * @param activateNewTabs pages the driver opens come to the front (添加网站工具); the agent works in the background
	 * unless `active` is passed.
	 */
	constructor(
		private readonly activateNewTabs: boolean,
		options: BrowserDriverOptions = {},
	) {
		this.overlay = options.overlay;
		this.overlayBack = options.overlayBack ?? false;
		this.group = options.group;
		this.returnOnEnd = options.returnOnEnd ?? false;
		this.onReturn = options.onReturn;
	}

	get currentTabId(): number | null {
		return this.tabId;
	}

	/** True when the agent opened the target tab itself (safe to navigate or close). */
	get ownsTarget(): boolean {
		return this.owns;
	}

	private use(tabId: number | null, owns = false): void {
		this.tabId = tabId;
		this.owns = owns;
	}

	/**
	 * The tab to act on: the one in use, else the active web page, else the most recently used web page. Never an
	 * extension or browser page — from the new tab, "the active tab" is TokenyTab's own conversation.
	 */
	async target(): Promise<chrome.tabs.Tab> {
		if (await tabExists(this.tabId)) return chrome.tabs.get(this.tabId!);
		const web = (t: chrome.tabs.Tab | undefined): t is chrome.tabs.Tab & { id: number } => t?.id !== undefined && /^https?:/.test(t.url ?? "");
		const [active] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
		const tab = web(active) ? active : (await chrome.tabs.query({})).filter(web).sort((a, b) => (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0))[0];
		if (!tab) throw new Error("没有可操作的网页：先用 browser_navigate 打开一个页面");
		this.use(tab.id, false);
		return tab;
	}

	async snapshot(options: { maxDepth?: number; mode?: "accessibility" | "content"; incremental?: boolean } = {}): Promise<Snapshot> {
		const tab = await this.target();
		return this.snapshotOf(tab.id!, { ...options, status: "读取页面" });
	}

	private snapshotOf(tabId: number, options: { maxDepth?: number; mode?: string; incremental?: boolean; status?: string } = {}): Promise<Snapshot & { effect?: PageEffect }> {
		return sendToPage<Snapshot & { effect?: PageEffect }>(tabId, this.withOverlay(tabId, {
			action: "snapshot",
			maxDepth: options.maxDepth ?? 20,
			mode: options.mode ?? "accessibility",
			incremental: options.incremental ?? false,
			status: options.status,
		}));
	}

	/** Tag a page message with the overlay owner so the page shows the agent cursor for it. */
	private withOverlay(tabId: number, message: Record<string, unknown>): Record<string, unknown> {
		if (!this.overlay) return message;
		this.overlayTabs.add(tabId);
		return { ...message, overlay: this.overlay, overlayBack: this.overlayBack };
	}

	/** Remember the active tab the user was on before this run switches away, once per run. */
	private async captureOrigin(windowId?: number): Promise<void> {
		if (!this.returnOnEnd || this.returnTabId !== null) return;
		try {
			const [active] = await chrome.tabs.query(
				windowId !== undefined ? { active: true, windowId } : { active: true, lastFocusedWindow: true },
			);
			const origin = active?.id !== undefined ? active : await chrome.tabs.getCurrent?.();
			if (origin?.id !== undefined) {
				this.returnTabId = origin.id;
				this.returnWindowId = origin.windowId ?? null;
			}
		} catch {
			/* ignore */
		}
	}

	/** Place an agent-opened tab into the driver's dedicated Chrome tab group (creating or reusing one in the window). */
	private async ensureGrouped(tabId: number, windowId?: number, expand = false): Promise<void> {
		if (!this.group || !chrome.tabs?.group || !chrome.tabGroups) return;
		try {
			const winId = windowId ?? (await chrome.tabs.get(tabId)).windowId;
			if (this.groupId !== null) {
				try {
					const existing = await chrome.tabGroups.get(this.groupId);
					if (existing.windowId === winId) {
						await chrome.tabs.group({ groupId: this.groupId, tabIds: [tabId] });
						if (expand && existing.collapsed) await chrome.tabGroups.update(this.groupId, { collapsed: false });
						return;
					}
				} catch {
					this.groupId = null;
				}
			}
			const matches = await chrome.tabGroups.query({ windowId: winId, title: this.group.title });
			if (matches.length > 0) {
				this.groupId = matches[0].id;
				await chrome.tabs.group({ groupId: this.groupId, tabIds: [tabId] });
				if (expand && matches[0].collapsed) await chrome.tabGroups.update(this.groupId, { collapsed: false });
				return;
			}
			const groupId = await chrome.tabs.group({ tabIds: [tabId], createProperties: { windowId: winId } });
			await chrome.tabGroups.update(groupId, {
				title: this.group.title,
				color: this.group.color ?? "purple",
				collapsed: false,
			});
			this.groupId = groupId;
		} catch {
			/* browser or window cannot group tabs; keep operating normally */
		}
	}

	private async returnToOrigin(): Promise<void> {
		const targetId = this.returnTabId;
		const targetWindowId = this.returnWindowId;
		const closedActive = this.closedActiveTab;
		const operated = new Set(this.operatedTabs);
		this.returnTabId = null;
		this.returnWindowId = null;
		this.closedActiveTab = false;
		this.operatedTabs.clear();
		if (!this.returnOnEnd || targetId === null) return;
		try {
			const [active] = await chrome.tabs.query(
				targetWindowId !== null ? { active: true, windowId: targetWindowId } : { active: true, lastFocusedWindow: true },
			);
			if (active?.id === targetId) return;
			// Only switch back if the user is still on a tab this run operated on (or the run closed the active tab).
			if (!closedActive && (!active?.id || !operated.has(active.id))) return;
			const origin = await chrome.tabs.get(targetId);
			await chrome.tabs.update(origin.id!, { active: true });
			await chrome.windows.update(origin.windowId, { focused: true });
			const current = await chrome.tabs.getCurrent?.();
			if (current?.id === origin.id) this.onReturn?.();
		} catch {
			/* origin tab or window was closed */
		}
	}

	/**
	 * The run ended. A finished run leaves a short "已完成 · 回到对话" pill on the pages it operated; a stopped or failed
	 * run takes the cursor and pill down at once. When `returnToOrigin` is true, switches back to the tab the user started from.
	 */
	endRun(finished = false, returnToOrigin = finished): void {
		for (const tabId of this.overlayTabs) {
			void rawSend(tabId, { action: "agentOverlay", op: finished ? "done" : "hide", overlay: this.overlay, overlayBack: this.overlayBack }).catch(() => undefined);
		}
		this.overlayTabs.clear();
		if (returnToOrigin) {
			void this.returnToOrigin();
		} else {
			this.returnTabId = null;
			this.returnWindowId = null;
			this.closedActiveTab = false;
			this.operatedTabs.clear();
		}
	}

	/** Send an element action, then wait for its effect: a new tab, a navigation, or the DOM settling. */
	private async act(tabId: number, message: Record<string, unknown>, followNewTab = false): Promise<ActionResult> {
		const nav = watchNavigation(tabId);
		const childTab = followNewTab ? watchNewTab(tabId) : undefined;
		let response: ContentResponse = {};
		try {
			response = await sendToPage(tabId, this.withOverlay(tabId, message));
		} catch (err) {
			if (!CLOSED_CHANNEL.test((err as Error).message)) {
				childTab?.stop();
				void nav.done();
				throw err;
			}
		}
		const { target, value, verified } = response as Pick<ActionResult, "target" | "value" | "verified">;
		return this.afterInteraction(tabId, nav, { target, value, verified }, childTab);
	}

	/** Navigate the owned tab, or open a new one: never overwrite a page the user is reading. */
	async navigate(url: string, options: { waitUntil?: "load" | "none"; active?: boolean } = {}): Promise<Snapshot & { tabId: number }> {
		const activate = options.active ?? this.activateNewTabs;
		let tabId: number;
		if (this.owns && (await tabExists(this.tabId))) {
			tabId = this.tabId!;
			if (activate) await this.captureOrigin();
			await chrome.tabs.update(tabId, activate ? { url, active: true } : { url });
			if (activate) this.operatedTabs.add(tabId);
		} else {
			if (activate) await this.captureOrigin();
			const tab = await chrome.tabs.create({
				url,
				active: activate,
				...(this.returnWindowId !== null ? { windowId: this.returnWindowId } : {}),
			});
			tabId = tab.id!;
			this.use(tabId, true);
			if (activate) this.operatedTabs.add(tabId);
			await this.ensureGrouped(tabId, tab.windowId, activate);
		}
		if (options.waitUntil === "none") return { tabId, url, title: "", snapshot: "" };
		await waitForTabLoad(tabId);
		await resetRefs(tabId);
		await settle(tabId, 5000, 500);
		for (let i = 0; i < 3; i++) {
			try {
				const snap = await this.snapshotOf(tabId, { status: "打开页面" });
				if (snap.snapshot && snap.snapshot !== "(empty page)") return { tabId, ...snap };
			} catch {
				/* retry */
			}
			await sleep(1200);
			await settle(tabId, 3000, 800);
		}
		const tab = await chrome.tabs.get(tabId);
		return { tabId, url: tab.url ?? url, title: tab.title ?? "", snapshot: "(empty page)" };
	}

	private async afterInteraction(
		tabId: number,
		nav: { done(): Promise<boolean> },
		extra: Partial<ActionResult> = {},
		childTab?: { take(): number | null; stop(): void },
	): Promise<ActionResult> {
		const navigated = await nav.done();
		const openedTabId = childTab?.take() ?? null;
		if (openedTabId !== null && (await tabExists(openedTabId))) {
			const created = await chrome.tabs.get(openedTabId).catch(() => undefined);
			if (created && (!created.url || /^https?:|^about:blank/.test(created.url))) {
				this.use(openedTabId, true);
				this.operatedTabs.add(openedTabId);
				await this.ensureGrouped(openedTabId, created.windowId, true);
				await waitForTabLoad(openedTabId);
				await resetRefs(openedTabId);
				await settle(openedTabId, 4000, 500);
				return { ...extra, ...(await this.snapshotOf(openedTabId, { status: "切换至新标签页" })), navigated: true, openedTabId };
			}
		}
		if (navigated) {
			await resetRefs(tabId);
			await settle(tabId, 3000, 500);
		} else {
			await settle(tabId);
		}
		return { ...extra, ...(await this.snapshotOf(tabId, { incremental: !navigated })), navigated };
	}

	async click(params: { ref?: string; selector?: string }): Promise<ActionResult> {
		const tab = await this.target();
		if (params.ref) return this.act(tab.id!, { action: "clickRef", ref: params.ref }, true);
		const nav = watchNavigation(tab.id!);
		const childTab = watchNewTab(tab.id!);
		const [r] = await chrome.scripting.executeScript({
			target: { tabId: tab.id! },
			func: (selector: string) => {
				const el = document.querySelector<HTMLElement>(selector);
				if (!el) return false;
				el.scrollIntoView({ block: "center", behavior: "instant" });
				el.click();
				return true;
			},
			args: [params.selector ?? ""],
		});
		if (!r?.result) {
			childTab.stop();
			void nav.done();
			throw new Error(`元素未找到: ${params.selector}`);
		}
		return this.afterInteraction(tab.id!, nav, {}, childTab);
	}

	/** Click at viewport CSS-pixel coordinates (canvas apps, elements without a ref). */
	async clickAt(params: { x: number; y: number; double?: boolean }): Promise<ActionResult> {
		const tab = await this.target();
		return this.act(tab.id!, { action: "clickAt", x: params.x, y: params.y, double: params.double }, true);
	}

	/** Hover over an element (reveals hover menus, dropdowns, tooltips) and return the updated snapshot. */
	async hover(params: { ref: string }): Promise<ActionResult> {
		const tab = await this.target();
		return this.act(tab.id!, { action: "hoverRef", ref: params.ref });
	}

	/** Wait for text, a CSS selector, or a bounded delay (<= 10s), then return a fresh page snapshot. */
	async wait(params: { text?: string; selector?: string; timeoutMs?: number } = {}): Promise<Snapshot & { matched: boolean }> {
		const tab = await this.target();
		const tabId = tab.id!;
		const timeout = Math.min(Math.max(params.timeoutMs ?? (params.text || params.selector ? 6000 : 2000), 200), 10000);
		let matched = true;
		try {
			const res = await sendToPage<{ matched?: boolean }>(
				tabId,
				this.withOverlay(tabId, {
					action: "waitForCondition",
					text: params.text,
					selector: params.selector,
					timeout,
				}),
			);
			matched = res.matched !== false;
		} catch {
			await sleep(Math.min(timeout, 2000));
			matched = false;
		}
		await settle(tabId, 1500, 250);
		const snap = await this.snapshotOf(tabId, { status: "读取页面" });
		return { ...snap, matched };
	}

	/** List still-open tabs operated by this driver in the current run. */
	async listRunTabs(): Promise<{ id: number; title: string; url: string; current: boolean }[]> {
		const ids = new Set<number>(this.operatedTabs);
		if (this.tabId !== null) ids.add(this.tabId);
		const out: { id: number; title: string; url: string; current: boolean }[] = [];
		for (const id of ids) {
			const tab = await chrome.tabs.get(id).catch(() => undefined);
			if (!tab?.id) continue;
			out.push({ id: tab.id, title: tab.title ?? "", url: tab.url ?? "", current: tab.id === this.tabId });
		}
		return out;
	}

	/** Bring the target tab to the front and display the human-takeover pill so the user can log in / verify. */
	async focusForTakeover(reason: string): Promise<number> {
		const tab = await this.target();
		const tabId = tab.id!;
		await this.captureOrigin(tab.windowId);
		await chrome.tabs.update(tabId, { active: true });
		if (tab.windowId !== undefined) await chrome.windows.update(tab.windowId, { focused: true });
		this.operatedTabs.add(tabId);
		if (this.overlay) {
			this.overlayTabs.add(tabId);
			await sendToPage(tabId, {
				action: "agentOverlay",
				op: "takeover",
				overlay: this.overlay,
				overlayBack: this.overlayBack,
				status: reason,
			}).catch(() => undefined);
		}
		return tabId;
	}

	/** Restore the normal overlay pill after human takeover completes. */
	async clearTakeover(tabId: number): Promise<void> {
		if (!this.overlay) return;
		await rawSend(tabId, {
			action: "agentOverlay",
			op: "show",
			overlay: this.overlay,
			overlayBack: this.overlayBack,
			status: "继续执行",
		}).catch(() => undefined);
	}

	/** What a click on a ref or at a point would hit, without clicking (null when nothing is there). */
	async describeTarget(params: { ref?: string; x?: number; y?: number }): Promise<ActionTarget | null> {
		const tab = await this.target();
		try {
			return (await sendToPage<{ target: ActionTarget | null }>(tab.id!, { action: "describeTarget", ...params })).target;
		} catch {
			return null;
		}
	}

	/** Structured schema of the page's form fields (or those inside `ref`), with refs usable by fillForm. */
	async formFields(params: { ref?: string } = {}): Promise<FormSchema> {
		const tab = await this.target();
		return sendToPage<FormSchema>(tab.id!, this.withOverlay(tab.id!, { action: "formFields", ref: params.ref }));
	}

	/** Set many fields in one pass (React/Vue-safe); every result is read back from the page. Never submits. */
	async fillForm(fields: { ref: string; value: FieldValue }[]): Promise<{ url: string; title: string; results: FillResult[] }> {
		const tab = await this.target();
		const result = await sendToPage<{ url: string; title: string; results: FillResult[] }>(tab.id!, this.withOverlay(tab.id!, { action: "fillFields", fields }));
		await settle(tab.id!, 1500, 250);
		return result;
	}

	async type(params: { ref?: string; selector?: string; text: string; clearFirst?: boolean; submit?: boolean }): Promise<ActionResult> {
		const tab = await this.target();
		const tabId = tab.id!;
		if (params.ref) {
			const message = { action: "typeRef", ref: params.ref, text: params.text, clearFirst: params.clearFirst };
			if (!params.submit) return this.act(tabId, message);
			const typed = await sendToPage<Pick<ActionResult, "value" | "verified">>(tabId, this.withOverlay(tabId, message));
			const sent = await this.act(tabId, { action: "pressKey", ref: params.ref, key: "Enter" });
			return { ...sent, value: typed.value, verified: typed.verified };
		}
		const nav = watchNavigation(tabId);
		const [r] = await chrome.scripting.executeScript({
			target: { tabId },
			func: (selector: string, text: string, clearFirst: boolean, submit: boolean) => {
				const el = document.querySelector<HTMLInputElement>(selector);
				if (!el) return false;
				el.focus();
				const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value")?.set;
				const next = clearFirst ? text : `${el.value ?? ""}${text}`;
				if (setter) setter.call(el, next);
				else el.value = next;
				el.dispatchEvent(new Event("input", { bubbles: true }));
				el.dispatchEvent(new Event("change", { bubbles: true }));
				if (submit) {
					const opts = { key: "Enter", code: "Enter", keyCode: 13, bubbles: true, cancelable: true };
					el.dispatchEvent(new KeyboardEvent("keydown", opts));
					el.dispatchEvent(new KeyboardEvent("keyup", opts));
					el.form?.requestSubmit?.();
				}
				return true;
			},
			args: [params.selector ?? "", params.text, params.clearFirst ?? false, params.submit ?? false],
		});
		if (!r?.result) {
			void nav.done();
			throw new Error(`元素未找到: ${params.selector}`);
		}
		return this.afterInteraction(tabId, nav);
	}

	async pressKey(params: { ref?: string; key: string; modifiers?: string[] }): Promise<ActionResult> {
		const tab = await this.target();
		return this.act(tab.id!, { action: "pressKey", ref: params.ref, key: params.key, modifiers: params.modifiers });
	}

	async scroll(params: { ref?: string; direction?: "up" | "down" | "left" | "right"; amount?: number }): Promise<Snapshot> {
		const tab = await this.target();
		const tabId = tab.id!;
		if (params.ref || this.overlay) {
			await sendToPage(tabId, this.withOverlay(tabId, { action: "scrollRef", ref: params.ref, direction: params.direction, amount: params.amount ?? 600 }));
		} else {
			await chrome.scripting.executeScript({
				target: { tabId },
				func: (direction: string, amount: number) => {
					const map: Record<string, [number, number]> = { up: [0, -amount], down: [0, amount], left: [-amount, 0], right: [amount, 0] };
					const [x, y] = map[direction] ?? [0, amount];
					window.scrollBy(x, y);
				},
				args: [params.direction ?? "down", params.amount ?? 600],
			});
		}
		await settle(tabId);
		return this.snapshotOf(tabId, { incremental: true });
	}

	async select(params: { ref: string; value?: string; values?: string[] }): Promise<ActionResult> {
		const tab = await this.target();
		return this.act(tab.id!, { action: "selectRef", ref: params.ref, value: params.value, values: params.values });
	}

	/**
	 * captureVisibleTab only sees the active tab of a window: activate the target first. With `marks`,
	 * numbered Set-of-Mark boxes (labelled with their refs) are drawn over the visible interactive elements
	 * for the capture and removed right after; the agent cursor and status pill are always hidden for it.
	 */
	async screenshot(options: { marks?: boolean } = {}): Promise<Screenshot> {
		const tab = await this.target();
		const tabId = tab.id!;
		if (!tab.active) {
			await this.captureOrigin(tab.windowId);
			await chrome.tabs.update(tabId, { active: true });
			this.operatedTabs.add(tabId);
			await sleep(250);
		}
		let prepared: { marks: Mark[]; viewport: Viewport } | undefined;
		if (options.marks || this.overlay) {
			try {
				// A full snapshot refreshes the refs the marks are labelled with.
				if (options.marks) await this.snapshotOf(tabId);
				prepared = await sendToPage<{ marks: Mark[]; viewport: Viewport }>(tabId, { action: "marks", op: "show", labels: !!options.marks });
				await sleep(80);
			} catch {
				/* pages that refuse scripts (chrome://, the Web Store) are captured as they are */
			}
		}
		try {
			const dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, { format: "png" });
			return { data: dataUrl.split(",")[1], mimeType: "image/png", dataUrl, marks: options.marks ? prepared?.marks : undefined, viewport: prepared?.viewport };
		} finally {
			if (prepared) await sendToPage(tabId, { action: "marks", op: "hide" }).catch(() => undefined);
		}
	}

	async extractText(params: { ref?: string; selector?: string } = {}): Promise<string> {
		const tab = await this.target();
		if (params.ref) return (await sendToPage<{ text: string }>(tab.id!, { action: "extractTextRef", ref: params.ref })).text;
		const [r] = await chrome.scripting.executeScript({
			target: { tabId: tab.id! },
			func: (selector: string | null) => (selector ? document.querySelector<HTMLElement>(selector) : document.body)?.innerText ?? null,
			args: [params.selector ?? null],
		});
		if (r?.result == null) throw new Error(`元素未找到: ${params.selector}`);
		return r.result;
	}

	async goBack(): Promise<Snapshot> {
		const tab = await this.target();
		await chrome.tabs.goBack(tab.id!);
		await waitForTabLoad(tab.id!);
		await resetRefs(tab.id!);
		await settle(tab.id!, 3000, 500);
		return this.snapshotOf(tab.id!);
	}

	async tabSwitch(tabId: number): Promise<Snapshot> {
		await this.captureOrigin();
		const tab = await chrome.tabs.update(tabId, { active: true });
		if (tab?.windowId !== undefined) await chrome.windows.update(tab.windowId, { focused: true });
		this.use(tabId, true);
		this.operatedTabs.add(tabId);
		await resetRefs(tabId);
		return this.snapshotOf(tabId);
	}

	async tabClose(tabId?: number): Promise<void> {
		const id = tabId ?? (await this.target()).id!;
		const closing = await chrome.tabs.get(id).catch(() => undefined);
		if (closing?.active && this.operatedTabs.has(id)) this.closedActiveTab = true;
		await chrome.tabs.remove(id);
		if (id === this.tabId) this.use(null);
	}
}
