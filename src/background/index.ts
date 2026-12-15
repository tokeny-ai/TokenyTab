// Service worker: event wiring only. AI jobs are delegated to the offscreen document because
// pi-ai lazy-loads provider SDKs with dynamic import(), which service workers do not allow.
import { hostOf, readTab } from "../shared/browser";
import { CLOUD_SYNC_PUSH_ALARM, loadCloudAuth, loadCloudSyncState, syncNow, watchLocalMutationsForCloudSync } from "../shared/cloudSync";
import { get } from "../shared/db";
import { findDueAutomations } from "../shared/features/automations";
import { createNote, finishFocus } from "../shared/records";
import { migrateNavStorage } from "../shared/nav";
import { loadFocus, loadSettings, type SettingsRequest, saveFocus, startOnboarding, today } from "../shared/settings";
import type { WorkerJob, WorkerMessage } from "../shared/types";
import { installImageRefererRules } from "../shared/imageReferers";

const MENU_SAVE_SELECTION = "tokeny-save-selection";
const MENU_SAVE_PAGE = "tokeny-save-page";
const MENU_ASK = "tokeny-ask";
const NUDGE_INTERVAL = 5 * 60_000;
const CLOUD_SYNC_PERIODIC_ALARM = "cloud-sync-periodic";
const CLOUD_SYNC_PERIODIC_MINUTES = 5;

async function runBackgroundCloudSync(): Promise<void> {
	const [auth, state] = await Promise.all([loadCloudAuth(), loadCloudSyncState()]);
	if (!auth || !state.autoSync) return;
	await syncNow({ source: "auto" }).catch(() => {});
}

chrome.runtime.onInstalled.addListener(({ reason }) => {
	chrome.contextMenus.removeAll(() => {
		chrome.contextMenus.create({ id: MENU_SAVE_SELECTION, title: "保存选中内容到 TokenyTab", contexts: ["selection"] });
		chrome.contextMenus.create({ id: MENU_ASK, title: "问 TokenyTab：「%s」", contexts: ["selection"] });
		chrome.contextMenus.create({ id: MENU_SAVE_PAGE, title: "保存此页面到 TokenyTab", contexts: ["page"] });
	});
	void chrome.alarms.create("brief-check", { periodInMinutes: 30, delayInMinutes: 1 });
	void chrome.alarms.create("automation-check", { periodInMinutes: 1, delayInMinutes: 1 });
	void chrome.alarms.create(CLOUD_SYNC_PERIODIC_ALARM, { periodInMinutes: CLOUD_SYNC_PERIODIC_MINUTES, delayInMinutes: 2 });
	// Installs and updates can reset dynamic rules after the worker's startup call already ran.
	void installImageRefererRules().catch(() => {});
	// Earlier versions cached an AI summary for 工作现场 here; the card now reads browsing history directly.
	void chrome.storage.local.remove(["resume", "desktopEnabled"]);
	// Leftovers of the removed Tokeny desktop connection: its keepalive alarm and the toolbar badge it set.
	void chrome.alarms.clear("desktop-keepalive");
	void chrome.action.setBadgeText({ text: "" });
	// Promote legacy IndexedDB nav-groups into chrome.storage.local / sync on update, or restore synced nav on reinstall.
	const navReady = migrateNavStorage().catch(() => {});
	// First install: open a new tab, where the setup guide (browser permissions, a model) is waiting.
	if (reason === chrome.runtime.OnInstalledReason.INSTALL) {
		void navReady.then(() => startOnboarding()).then(() => chrome.tabs.create({}));
	}
});

// Dynamic rules persist, but re-applying on every worker start keeps them in sync after updates and reloads.
void installImageRefererRules().catch(() => {});
void migrateNavStorage().catch(() => {});
// Ensure the lightweight scheduled-automation and cloud-sync alarms exist even across extension restarts.
void chrome.alarms.get("automation-check").then((a) => {
	if (!a) void chrome.alarms.create("automation-check", { periodInMinutes: 1, delayInMinutes: 1 });
});
void chrome.alarms.get(CLOUD_SYNC_PERIODIC_ALARM).then((a) => {
	if (!a) void chrome.alarms.create(CLOUD_SYNC_PERIODIC_ALARM, { periodInMinutes: CLOUD_SYNC_PERIODIC_MINUTES, delayInMinutes: 2 });
});

// Watch local data mutations (IndexedDB BroadcastChannel + chrome.storage.local) and schedule debounced cloud sync.
watchLocalMutationsForCloudSync();

void chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });

chrome.runtime.onMessage.addListener((message: SettingsRequest, _sender, sendResponse) => {
	if (message?.target !== "background" || message.type !== "get-settings") return false;
	void loadSettings().then(sendResponse);
	return true;
});

async function runInOffscreen(job: WorkerJob): Promise<void> {
	const contexts = await chrome.runtime.getContexts({ contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT] });
	if (contexts.length === 0) {
		await chrome.offscreen.createDocument({
			url: "offscreen.html",
			reasons: [chrome.offscreen.Reason.DOM_PARSER],
			justification: "Run AI jobs (note enrichment, RSS brief parsing, focus review) outside the service worker.",
		});
	}
	const message: WorkerMessage = { target: "offscreen", job };
	await chrome.runtime.sendMessage(message);
}

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
	if (info.menuItemId === MENU_ASK && tab?.windowId !== undefined) {
		// sidePanel.open must be called synchronously within the user gesture.
		const opened = chrome.sidePanel.open({ windowId: tab.windowId });
		await chrome.storage.session.set({ pendingPrompt: `解释并补充背景：\n\n${info.selectionText ?? ""}` });
		await opened;
		return;
	}
	if (info.menuItemId === MENU_SAVE_SELECTION && info.selectionText) {
		const note = await createNote({ kind: "clip", title: tab?.title ?? "", content: info.selectionText, url: info.pageUrl });
		await runInOffscreen({ type: "enrich-note", id: note.id });
		return;
	}
	if (info.menuItemId === MENU_SAVE_PAGE && tab?.id !== undefined) {
		const page = await readTab(tab.id, 20000);
		const note = await createNote({ kind: "clip", title: page.title, content: page.text, url: page.url });
		await runInOffscreen({ type: "enrich-note", id: note.id });
	}
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
	if (alarm.name === "brief-check") {
		const settings = await loadSettings();
		if (new Date().getHours() >= settings.briefHour && settings.feeds.length > 0 && !(await get("briefs", today()))) {
			await runInOffscreen({ type: "build-brief" });
		}
	}
	if (alarm.name === "automation-check") {
		const due = await findDueAutomations();
		for (const rule of due) {
			await runInOffscreen({ type: "run-automation", id: rule.id });
		}
	}
	if (alarm.name === CLOUD_SYNC_PUSH_ALARM || alarm.name === CLOUD_SYNC_PERIODIC_ALARM) {
		await runBackgroundCloudSync();
	}
	if (alarm.name === "focus-end") {
		const session = await finishFocus();
		if (!session) return;
		chrome.notifications.create(`focus-${session.id}`, {
			type: "basic",
			iconUrl: "icons/128.png",
			title: "专注结束 🎉",
			message: `「${session.goal}」完成。打开新标签页查看 AI 复盘。`,
		});
		await runInOffscreen({ type: "focus-review", id: session.id });
	}
});

// Focus mode: count visited hosts and nudge on distracting sites.
const lastNudge = new Map<string, number>();

chrome.tabs.onUpdated.addListener(async (_tabId, change, tab) => {
	if (change.status !== "complete" || !tab.url?.startsWith("http")) return;
	const focus = await loadFocus();
	if (!focus.active) return;
	if (Date.now() > focus.endsAt) {
		// The alarm may have been missed while the browser was closed.
		const session = await finishFocus();
		if (session) await runInOffscreen({ type: "focus-review", id: session.id });
		return;
	}
	const host = hostOf(tab.url);
	const visits = { ...focus.visits, [host]: (focus.visits[host] ?? 0) + 1 };
	const settings = await loadSettings();
	const distracting = settings.distractions.some((d) => host === d || host.endsWith(`.${d}`));
	const shouldNudge = distracting && Date.now() - (lastNudge.get(host) ?? 0) > NUDGE_INTERVAL;
	await saveFocus({ ...focus, visits, interruptions: focus.interruptions + (shouldNudge ? 1 : 0) });
	if (shouldNudge) {
		lastNudge.set(host, Date.now());
		const left = Math.max(1, Math.round((focus.endsAt - Date.now()) / 60_000));
		chrome.notifications.create({
			type: "basic",
			iconUrl: "icons/128.png",
			title: "回到专注 🧭",
			message: `你正在专注「${focus.goal}」，还剩 ${left} 分钟。${host} 可以等等。`,
		});
	}
});

chrome.notifications.onClicked.addListener((id) => {
	if (id.startsWith("focus-") || id.startsWith("auto-")) void chrome.tabs.create({});
});
