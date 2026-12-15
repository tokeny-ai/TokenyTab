// Tokeny Cloud Sync engine for TokenyTab (MV3 service-worker & page safe; zero pi-ai imports).
// Features:
//   - Tokeny SSO PKCE S256 login via tokenytab-sync microservice (tab.tokeny-ai.com)
//   - Device-scoped access/refresh token auto-rotation serialized via Web Locks
//   - Silent Last-Write-Wins (LWW) zip sync directly to/from Aliyun OSS presigned URLs
//   - Strict secret isolation: local model API keys & third-party OAuth tokens are NEVER uploaded or overwritten
//   - Up to 5 retained cloud snapshots for one-click rollback
import { exportCloudSnapshot, isCloudIgnoredStorageKey, restoreCloudSnapshot, sha256Hex } from "./backup";
import { RECORD_STORES, type StoreName, watchStores } from "./db";
import { bi } from "./i18n";

export const CLOUD_AUTH_KEY = "tokenyCloudAuth";
export const CLOUD_SYNC_KEY = "tokenyCloudSync";
export const DEFAULT_CLOUD_SYNC_URL = "https://tab.tokeny-ai.com";
export const CLOUD_SYNC_PUSH_ALARM = "cloud-sync-push";
export const CLOUD_SYNC_DEBOUNCE_MINUTES = 0.35; // ~21s debounce after local mutations

const CLOUD_APPLYING_SESSION_KEY = "tokenyCloudSyncApplyingUntil";
const TAB_OPEN_THROTTLE_KEY = "tokenyCloudTabSyncAt";
const TAB_OPEN_MIN_INTERVAL_MS = 60_000;
const REFRESH_SKEW_MS = 5 * 60_000;
const REQUEST_TIMEOUT_MS = 30_000;
const TRANSFER_TIMEOUT_MS = 90_000;

export const CLOUD_SYNC_CHANNEL = "tokeny-cloud-sync";

export interface CloudUserProfile {
	memberId: number;
	nickname: string;
	avatarUrl: string;
	mobileMasked?: string;
}

export interface CloudAuthState {
	sessionId: string;
	accessToken: string;
	refreshToken: string;
	accessExpiresAt: number;
	refreshExpiresAt: number;
	user: CloudUserProfile;
	deviceId: string;
	deviceName: string;
}

export interface CloudSnapshotSummary {
	id: string;
	revision: number;
	sha256: string;
	contentHash: string;
	sizeBytes: number;
	clientUpdatedAt: number;
	deviceId: string;
	deviceName: string;
	appVersion: string;
	formatVersion: number;
	counts: Record<string, number>;
	source: string;
	createdAt: number;
}

export interface CloudSyncQuota {
	maxSnapshotBytes: number;
	maxHistoryCount: number;
	usedBytes: number;
}

export type CloudSyncStatus = "idle" | "syncing" | "synced" | "error" | "needs_reauth";

export interface CloudSyncState {
	serverUrl: string;
	autoSync: boolean;
	deviceId: string;
	deviceName: string;
	lastMemberId?: number;
	status: CloudSyncStatus;
	lastSyncedRevision: number;
	lastSyncedContentHash: string;
	lastSyncedAt: number;
	dirtyAt: number;
	lastError?: string;
	latestRemote?: CloudSnapshotSummary | null;
	quota?: CloudSyncQuota;
	historyCount?: number;
}

export interface CloudLoginStep {
	phase: "starting" | "browser_redirect" | "exchanging" | "initial_sync";
	authUrl?: string;
	message: string;
}

export interface CloudSyncResult {
	outcome: "signed_out" | "noop" | "pushed" | "pulled";
	revision?: number;
}

export class CloudApiError extends Error {
	status: number;
	code: string;

	constructor(status: number, code: string, message: string) {
		super(message);
		this.name = "CloudApiError";
		this.status = status;
		this.code = code;
	}
}

let applyingInThisContext = false;
const syncBroadcast = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel(CLOUD_SYNC_CHANNEL) : undefined;

function broadcastCloudEvent(type: "restored" | "synced" | "auth-changed"): void {
	try {
		syncBroadcast?.postMessage({ type, at: Date.now() });
	} catch {
		/* ignore */
	}
}

export function onCloudRestored(fn: () => void): () => void {
	if (!syncBroadcast) return () => {};
	const handler = (e: MessageEvent<{ type?: string }>) => {
		if (e.data?.type === "restored") fn();
	};
	syncBroadcast.addEventListener("message", handler);
	return () => syncBroadcast.removeEventListener("message", handler);
}

export function normalizeSyncServerUrl(raw: string | undefined): string {
	const trimmed = (raw ?? "").trim().replace(/\/+$/, "");
	if (!trimmed) return DEFAULT_CLOUD_SYNC_URL;
	try {
		const u = new URL(trimmed);
		const isLocal = u.hostname === "localhost" || u.hostname === "127.0.0.1";
		if (u.protocol === "https:" || (u.protocol === "http:" && isLocal)) {
			return `${u.origin}${u.pathname.replace(/\/+$/, "")}`;
		}
	} catch {
		/* invalid URL falls back to default */
	}
	return DEFAULT_CLOUD_SYNC_URL;
}

function defaultDeviceName(): string {
	const ua = typeof navigator !== "undefined" ? navigator.userAgent : "";
	const browser = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : "Browser";
	const os = /Windows/.test(ua) ? "Windows" : /Mac OS X/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : "";
	return os ? `${browser} (${os})` : browser;
}

function defaultSyncState(partial?: Partial<CloudSyncState>): CloudSyncState {
	return {
		serverUrl: normalizeSyncServerUrl(partial?.serverUrl),
		autoSync: partial?.autoSync !== false,
		deviceId: partial?.deviceId?.trim() || `tt_${crypto.randomUUID().replaceAll("-", "").slice(0, 16)}`,
		deviceName: partial?.deviceName?.trim() || defaultDeviceName(),
		lastMemberId: partial?.lastMemberId,
		status: partial?.status ?? "idle",
		lastSyncedRevision: typeof partial?.lastSyncedRevision === "number" ? partial.lastSyncedRevision : 0,
		lastSyncedContentHash: typeof partial?.lastSyncedContentHash === "string" ? partial.lastSyncedContentHash : "",
		lastSyncedAt: typeof partial?.lastSyncedAt === "number" ? partial.lastSyncedAt : 0,
		dirtyAt: typeof partial?.dirtyAt === "number" ? partial.dirtyAt : 0,
		lastError: partial?.lastError,
		latestRemote: partial?.latestRemote ?? null,
		quota: partial?.quota,
		historyCount: partial?.historyCount,
	};
}

function isPrivateOrLoopbackHost(hostname: string): boolean {
	const h = hostname.toLowerCase().replace(/^\[|\]$/g, "");
	if (h === "localhost" || h === "::1" || h === "0.0.0.0" || h.endsWith(".localhost") || h.endsWith(".local")) return true;
	const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
	if (!m) return false;
	const a = Number(m[1]);
	const b = Number(m[2]);
	if (a === 10 || a === 127 || a === 0) return true;
	if (a === 169 && b === 254) return true;
	if (a === 172 && b >= 16 && b <= 31) return true;
	if (a === 192 && b === 168) return true;
	if (a === 100 && b >= 64 && b <= 127) return true;
	return false;
}

/** Validate a presigned upload/download URL before browser fetch to block SSRF into local/private services. */
function assertSafeTransferUrl(rawUrl: string, serverUrl: string): string {
	let target: URL;
	let server: URL;
	try {
		target = new URL(rawUrl);
		server = new URL(serverUrl);
	} catch {
		throw new Error(bi("云端存储传输地址格式无效，已拦截", "Invalid cloud storage transfer URL"));
	}
	if (target.username || target.password) {
		throw new Error(bi("云端存储传输地址包含非法认证字段，已拦截", "Unsafe cloud transfer URL rejected"));
	}
	if (target.protocol === "https:") {
		if (isPrivateOrLoopbackHost(target.hostname) && target.origin !== server.origin) {
			throw new Error(bi("云端存储地址指向内网或本机，已安全拦截", "Blocked presigned URL pointing to private/local network"));
		}
		return target.href;
	}
	const serverLoopback = server.hostname === "localhost" || server.hostname === "127.0.0.1";
	if (target.protocol === "http:" && server.protocol === "http:" && serverLoopback && target.origin === server.origin) {
		return target.href;
	}
	throw new Error(bi("云端存储地址未使用安全 HTTPS 协议，已拦截", "Blocked non-HTTPS cloud storage transfer URL"));
}

function safeAvatarUrl(raw: unknown): string {
	if (typeof raw !== "string") return "";
	const trimmed = raw.trim();
	if (!trimmed || trimmed.length > 1024) return "";
	try {
		const u = new URL(trimmed);
		if (u.protocol !== "https:" || !u.hostname || u.username || u.password || isPrivateOrLoopbackHost(u.hostname)) return "";
		return u.href;
	} catch {
		return "";
	}
}

function sanitizeUserProfile(raw: CloudUserProfile): CloudUserProfile {
	return {
		memberId: Number(raw.memberId),
		nickname: typeof raw.nickname === "string" ? raw.nickname : "",
		avatarUrl: safeAvatarUrl(raw.avatarUrl),
		mobileMasked: typeof raw.mobileMasked === "string" ? raw.mobileMasked : undefined,
	};
}

export async function loadCloudAuth(): Promise<CloudAuthState | null> {
	const res = await chrome.storage.local.get(CLOUD_AUTH_KEY);
	const raw = res[CLOUD_AUTH_KEY] as CloudAuthState | undefined;
	if (!raw || typeof raw.accessToken !== "string" || typeof raw.refreshToken !== "string" || !raw.user?.memberId) {
		return null;
	}
	return { ...raw, user: sanitizeUserProfile(raw.user) };
}

export async function saveCloudAuth(auth: CloudAuthState): Promise<void> {
	await chrome.storage.local.set({ [CLOUD_AUTH_KEY]: auth });
	broadcastCloudEvent("auth-changed");
}

export async function clearCloudAuth(): Promise<void> {
	await chrome.storage.local.remove(CLOUD_AUTH_KEY);
	broadcastCloudEvent("auth-changed");
}

export function onCloudAuthChange(fn: (auth: CloudAuthState | null) => void): () => void {
	const listener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
		if (area === "local" && CLOUD_AUTH_KEY in changes) {
			void loadCloudAuth().then(fn);
		}
	};
	chrome.storage.onChanged.addListener(listener);
	return () => chrome.storage.onChanged.removeListener(listener);
}

export async function loadCloudSyncState(): Promise<CloudSyncState> {
	const res = await chrome.storage.local.get(CLOUD_SYNC_KEY);
	const stored = res[CLOUD_SYNC_KEY] as Partial<CloudSyncState> | undefined;
	const state = defaultSyncState(stored);
	if (!stored?.deviceId) {
		await chrome.storage.local.set({ [CLOUD_SYNC_KEY]: state });
	}
	return state;
}

export async function patchCloudSyncState(patch: Partial<CloudSyncState>): Promise<CloudSyncState> {
	const current = await loadCloudSyncState();
	const next: CloudSyncState = {
		...current,
		...patch,
		serverUrl: patch.serverUrl !== undefined ? normalizeSyncServerUrl(patch.serverUrl) : current.serverUrl,
	};
	await chrome.storage.local.set({ [CLOUD_SYNC_KEY]: next });
	return next;
}

export function onCloudSyncStateChange(fn: (state: CloudSyncState) => void): () => void {
	const listener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
		if (area === "local" && CLOUD_SYNC_KEY in changes) {
			void loadCloudSyncState().then(fn);
		}
	};
	chrome.storage.onChanged.addListener(listener);
	return () => chrome.storage.onChanged.removeListener(listener);
}

export async function updateCloudSyncPrefs(prefs: { autoSync?: boolean; deviceName?: string; serverUrl?: string }): Promise<CloudSyncState> {
	const current = await loadCloudSyncState();
	const patch: Partial<CloudSyncState> = {};
	if (prefs.autoSync !== undefined) patch.autoSync = prefs.autoSync;
	if (prefs.deviceName !== undefined) {
		const trimmed = prefs.deviceName.trim().slice(0, 64);
		patch.deviceName = trimmed || defaultDeviceName();
	}
	if (prefs.serverUrl !== undefined) {
		const nextUrl = normalizeSyncServerUrl(prefs.serverUrl);
		if (nextUrl !== current.serverUrl) {
			await clearCloudAuth();
			patch.serverUrl = nextUrl;
			patch.status = "idle";
			patch.lastError = undefined;
			patch.lastSyncedRevision = 0;
			patch.lastSyncedContentHash = "";
			patch.latestRemote = null;
			patch.historyCount = 0;
		}
	}
	return patchCloudSyncState(patch);
}

async function setCloudRestoreApplying(active: boolean): Promise<void> {
	applyingInThisContext = active;
	try {
		if (chrome.storage?.session) {
			if (active) {
				await chrome.storage.session.set({ [CLOUD_APPLYING_SESSION_KEY]: Date.now() + 20_000 });
			} else {
				// Keep a brief grace window so trailing BroadcastChannel / storage.onChanged callbacks from restore are ignored.
				await chrome.storage.session.set({ [CLOUD_APPLYING_SESSION_KEY]: Date.now() + 1800 });
			}
		}
	} catch {
		/* session storage unavailable */
	}
}

export async function isCloudRestoreApplying(): Promise<boolean> {
	if (applyingInThisContext) return true;
	try {
		if (!chrome.storage?.session) return false;
		const res = await chrome.storage.session.get(CLOUD_APPLYING_SESSION_KEY);
		const until = res[CLOUD_APPLYING_SESSION_KEY];
		return typeof until === "number" && until > Date.now();
	} catch {
		return false;
	}
}

let lastDirtyMarkAt = 0;

/** Mark local workbench data as modified so the next auto-sync pushes a new cloud snapshot. */
export async function markLocalDirty(): Promise<boolean> {
	if (await isCloudRestoreApplying()) return false;
	const [auth, state] = await Promise.all([loadCloudAuth(), loadCloudSyncState()]);
	if (!auth) return false;
	const now = Date.now();
	if (now - lastDirtyMarkAt >= 1500) {
		lastDirtyMarkAt = now;
		await patchCloudSyncState({ dirtyAt: now });
	}
	return state.autoSync;
}

/** Mark local data dirty and schedule a debounced background push alarm (safe in SW & extension pages). */
export function scheduleCloudPushOnMutation(): void {
	void markLocalDirty()
		.then((autoSync) => {
			if (autoSync && chrome.alarms?.create) {
				void chrome.alarms.create(CLOUD_SYNC_PUSH_ALARM, { delayInMinutes: CLOUD_SYNC_DEBOUNCE_MINUTES });
			}
		})
		.catch(() => {});
}

const ALL_WATCHED_STORES: StoreName[] = [...RECORD_STORES, "kv"];

/**
 * Subscribe to local IndexedDB and chrome.storage.local mutations in this context so edits immediately
 * mark dirtyAt and schedule a debounced cloud push even if the MV3 service worker is currently asleep.
 */
export function watchLocalMutationsForCloudSync(): () => void {
	const offDb = watchStores(ALL_WATCHED_STORES, () => {
		scheduleCloudPushOnMutation();
	});
	const onStorage = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
		if (area !== "local") return;
		if (Object.keys(changes).some((k) => !isCloudIgnoredStorageKey(k))) {
			scheduleCloudPushOnMutation();
		}
	};
	chrome.storage.onChanged.addListener(onStorage);
	return () => {
		offDb();
		chrome.storage.onChanged.removeListener(onStorage);
	};
}

// ── locking & crypto helpers ────────────────────────────────────────

async function withLock<T>(name: string, fn: () => Promise<T>): Promise<T> {
	if (typeof navigator !== "undefined" && navigator.locks?.request) {
		return navigator.locks.request(name, fn);
	}
	return fn();
}

function base64Url(bytes: Uint8Array): string {
	let bin = "";
	for (const b of bytes) bin += String.fromCharCode(b);
	return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

async function generatePKCE(): Promise<{ verifier: string; challenge: string; state: string }> {
	const rawVerifier = new Uint8Array(32);
	const rawState = new Uint8Array(24);
	crypto.getRandomValues(rawVerifier);
	crypto.getRandomValues(rawState);
	const verifier = base64Url(rawVerifier);
	const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
	return {
		verifier,
		challenge: base64Url(new Uint8Array(digest)),
		state: base64Url(rawState),
	};
}

function timeoutSignal(signal?: AbortSignal, ms = REQUEST_TIMEOUT_MS): AbortSignal {
	const timeout = AbortSignal.timeout(ms);
	return signal ? AbortSignal.any([signal, timeout]) : timeout;
}

async function readJsonSafe(response: Response): Promise<Record<string, unknown>> {
	try {
		const parsed: unknown = await response.json();
		return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
	} catch {
		return {};
	}
}

function parseCallbackCode(input: string, expectedState: string): { code?: string; error?: string } | null {
	const trimmed = input.trim();
	if (!trimmed) return null;
	if (/^https?:\/\//i.test(trimmed)) {
		try {
			const u = new URL(trimmed);
			const err = u.searchParams.get("error");
			const code = u.searchParams.get("code");
			const state = u.searchParams.get("state");
			if (err) return { error: err };
			if (code) {
				if (state && expectedState && state !== expectedState) {
					return { error: "state_mismatch" };
				}
				return { code };
			}
		} catch {
			return null;
		}
		return null;
	}
	// Manual paste of raw one-time authorization code from /auth/extension-done.
	if (/^[A-Za-z0-9_-]{32,128}$/.test(trimmed)) {
		return { code: trimmed };
	}
	return null;
}

function describeAuthCallbackError(code: string): string {
	switch (code) {
		case "access_denied":
			return bi("你取消了 Tokeny 授权", "You canceled Tokeny authorization");
		case "expired_state":
		case "invalid_state":
		case "state_mismatch":
			return bi("登录授权已过期或校验失败，请重试", "Authorization expired or failed verification, please try again");
		case "exchange_unreachable":
			return bi("暂时无法连接 Tokeny 登录服务，请稍后重试", "Could not reach Tokeny auth server, please try again later");
		default:
			return bi(`Tokeny 授权失败（${code}），请重试`, `Tokeny authorization failed (${code}), please try again`);
	}
}

async function openAuthTab(url: string): Promise<{ tabId?: number; openerTabId?: number; close: () => void }> {
	let openerTabId: number | undefined;
	let tabId: number | undefined;
	try {
		if (typeof chrome !== "undefined" && chrome.tabs?.create) {
			const [active] = await chrome.tabs.query({ active: true, currentWindow: true }).catch(() => []);
			openerTabId = active?.id;
			const created = await chrome.tabs.create({ url, active: true });
			tabId = created.id;
		} else {
			window.open(url, "_blank", "noopener,noreferrer");
		}
	} catch {
		window.open(url, "_blank", "noopener,noreferrer");
	}
	return {
		tabId,
		openerTabId,
		close: () => {
			if (tabId !== undefined && typeof chrome !== "undefined" && chrome.tabs?.remove) {
				void chrome.tabs.remove(tabId).catch(() => {});
				tabId = undefined;
			}
			if (openerTabId !== undefined && typeof chrome !== "undefined" && chrome.tabs?.update) {
				void chrome.tabs.update(openerTabId, { active: true }).catch(() => {});
			}
		},
	};
}

// ── Tokeny SSO PKCE Login ───────────────────────────────────────────

export async function startTokenyLogin(options?: {
	onStep?: (step: CloudLoginStep) => void;
	signal?: AbortSignal;
	manualInput?: Promise<string>;
}): Promise<{ auth: CloudAuthState; sync?: CloudSyncResult; syncError?: string }> {
	const signal = options?.signal;
	const state = await loadCloudSyncState();
	const serverUrl = normalizeSyncServerUrl(state.serverUrl);
	const serverParsed = new URL(serverUrl);
	const expectedDonePath = `${serverParsed.pathname.replace(/\/+$/, "")}/auth/extension-done`;

	options?.onStep?.({
		phase: "starting",
		message: bi("正在准备 Tokeny 安全授权…", "Preparing secure Tokeny sign-in…"),
	});

	const { verifier, challenge, state: extState } = await generatePKCE();
	const authUrlObj = new URL(`${serverUrl}/api/v1/auth/extension/start`);
	authUrlObj.searchParams.set("code_challenge", challenge);
	authUrlObj.searchParams.set("code_challenge_method", "S256");
	authUrlObj.searchParams.set("state", extState);
	authUrlObj.searchParams.set("device_id", state.deviceId);
	authUrlObj.searchParams.set("device_name", state.deviceName);
	const authUrl = authUrlObj.toString();

	const tab = await openAuthTab(authUrl);
	options?.onStep?.({
		phase: "browser_redirect",
		authUrl,
		message: bi("已打开 Tokeny 授权页，完成确认后将自动返回…", "Tokeny authorization opened. Approve in browser to return automatically…"),
	});

	const code = await new Promise<string>((resolve, reject) => {
		let settled = false;
		const finish = (fn: () => void) => {
			if (settled) return;
			settled = true;
			cleanup();
			fn();
		};
		const onUpdated = (updatedTabId: number, changeInfo: chrome.tabs.OnUpdatedInfo, tabInfo: chrome.tabs.Tab) => {
			if (tab.tabId !== undefined && updatedTabId !== tab.tabId) return;
			const url = changeInfo.url ?? tabInfo.url;
			if (!url) return;
			let parsedUrl: URL;
			try {
				parsedUrl = new URL(url);
			} catch {
				return;
			}
			if (parsedUrl.origin !== serverParsed.origin || parsedUrl.pathname !== expectedDonePath) return;
			const parsed = parseCallbackCode(url, extState);
			if (!parsed) return;
			tab.close();
			if (parsed.error) {
				finish(() => reject(new Error(describeAuthCallbackError(parsed.error!))));
			} else if (parsed.code) {
				finish(() => resolve(parsed.code!));
			}
		};
		const onRemoved = (removedTabId: number) => {
			if (tab.tabId !== undefined && removedTabId === tab.tabId) {
				finish(() => reject(new Error(bi("授权标签页已关闭，登录未完成", "Authorization tab closed before completion"))));
			}
		};
		const onAbort = () => {
			tab.close();
			finish(() => reject(new Error(bi("已取消登录", "Sign-in canceled"))));
		};
		const timer = setTimeout(() => {
			tab.close();
			finish(() => reject(new Error(bi("等待授权超时，请重新点击登录", "Authorization timed out, please try again"))));
		}, 5 * 60_000);

		const cleanup = () => {
			clearTimeout(timer);
			chrome.tabs?.onUpdated?.removeListener(onUpdated);
			chrome.tabs?.onRemoved?.removeListener(onRemoved);
			signal?.removeEventListener("abort", onAbort);
		};

		if (signal?.aborted) {
			onAbort();
			return;
		}
		chrome.tabs?.onUpdated?.addListener(onUpdated);
		chrome.tabs?.onRemoved?.addListener(onRemoved);
		signal?.addEventListener("abort", onAbort, { once: true });

		void options?.manualInput?.then((raw) => {
			const parsed = parseCallbackCode(raw, extState);
			if (!parsed) {
				finish(() => reject(new Error(bi("粘贴的授权码格式不正确", "Invalid authorization code format"))));
				return;
			}
			tab.close();
			if (parsed.error) {
				finish(() => reject(new Error(describeAuthCallbackError(parsed.error!))));
			} else if (parsed.code) {
				finish(() => resolve(parsed.code!));
			}
		});
	});

	options?.onStep?.({
		phase: "exchanging",
		message: bi("正在验证授权凭证…", "Verifying authorization…"),
	});

	const exRes = await fetch(`${serverUrl}/api/v1/auth/extension/exchange`, {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({
			code,
			codeVerifier: verifier,
			deviceName: state.deviceName,
		}),
		signal: timeoutSignal(signal),
	});
	const exBody = await readJsonSafe(exRes);
	if (!exRes.ok) {
		throw new CloudApiError(
			exRes.status,
			String(exBody.code ?? "EXCHANGE_FAILED"),
			String(exBody.message ?? bi("登录凭证换取失败，请重试", "Failed to exchange sign-in code")),
		);
	}

	const auth: CloudAuthState = {
		sessionId: String(exBody.sessionId ?? ""),
		accessToken: String(exBody.accessToken ?? ""),
		refreshToken: String(exBody.refreshToken ?? ""),
		accessExpiresAt: Number(exBody.accessExpiresAt ?? 0),
		refreshExpiresAt: Number(exBody.refreshExpiresAt ?? 0),
		user: sanitizeUserProfile(exBody.user as CloudUserProfile),
		deviceId: String(exBody.deviceId ?? state.deviceId),
		deviceName: String(exBody.deviceName ?? state.deviceName),
	};
	if (!auth.accessToken || !auth.refreshToken || !auth.user?.memberId) {
		throw new Error(bi("服务端返回了不完整的登录会话", "Incomplete session payload from server"));
	}

	await saveCloudAuth(auth);
	const accountChanged = state.lastMemberId !== undefined && state.lastMemberId !== auth.user.memberId;
	await patchCloudSyncState({
		lastMemberId: auth.user.memberId,
		deviceId: auth.deviceId,
		deviceName: auth.deviceName,
		status: "idle",
		lastError: undefined,
		...(accountChanged ? { lastSyncedRevision: 0, lastSyncedContentHash: "", latestRemote: null, dirtyAt: 0 } : {}),
	});

	options?.onStep?.({
		phase: "initial_sync",
		message: bi("登录成功，正在执行首次云同步…", "Signed in! Running initial cloud sync…"),
	});

	try {
		const sync = await syncNow({ source: "manual", initialLogin: true });
		return { auth, sync };
	} catch (err) {
		return { auth, syncError: (err as Error).message };
	}
}

// ── Authenticated API client with Web Lock token refresh ────────────

async function refreshAccessToken(serverUrl: string): Promise<CloudAuthState | null> {
	return withLock("tokenytab-cloud-auth-refresh", async () => {
		const current = await loadCloudAuth();
		if (!current) return null;
		// Another tab may have already rotated tokens while we waited for the lock.
		if (current.accessExpiresAt - Date.now() > REFRESH_SKEW_MS) {
			return current;
		}
		if (current.refreshExpiresAt && current.refreshExpiresAt <= Date.now()) {
			await clearCloudAuth();
			await patchCloudSyncState({
				status: "needs_reauth",
				lastError: bi("Tokeny 登录已过期，请重新登录以恢复云同步", "Tokeny session expired. Sign in again to resume sync."),
			});
			return null;
		}

		const res = await fetch(`${serverUrl}/api/v1/auth/refresh`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ refreshToken: current.refreshToken }),
			signal: timeoutSignal(undefined, REQUEST_TIMEOUT_MS),
		});
		const body = await readJsonSafe(res);
		if (res.status === 401) {
			await clearCloudAuth();
			await patchCloudSyncState({
				status: "needs_reauth",
				lastError: String(body.message ?? bi("Tokeny 登录已失效，请重新登录", "Tokeny session expired. Please sign in again.")),
			});
			return null;
		}
		if (!res.ok) {
			throw new CloudApiError(res.status, String(body.code ?? "REFRESH_FAILED"), String(body.message ?? bi("刷新登录凭证失败", "Failed to refresh session")));
		}
		const refreshed: CloudAuthState = {
			sessionId: String(body.sessionId ?? current.sessionId),
			accessToken: String(body.accessToken ?? ""),
			refreshToken: String(body.refreshToken ?? ""),
			accessExpiresAt: Number(body.accessExpiresAt ?? 0),
			refreshExpiresAt: Number(body.refreshExpiresAt ?? 0),
			user: sanitizeUserProfile((body.user as CloudUserProfile | undefined) ?? current.user),
			deviceId: String(body.deviceId ?? current.deviceId),
			deviceName: String(body.deviceName ?? current.deviceName),
		};
		await saveCloudAuth(refreshed);
		return refreshed;
	});
}

async function cloudRequest<T>(path: string, init?: { method?: string; body?: unknown; timeoutMs?: number }): Promise<T> {
	const state = await loadCloudSyncState();
	const serverUrl = normalizeSyncServerUrl(state.serverUrl);
	let auth = await loadCloudAuth();
	if (!auth) {
		throw new CloudApiError(401, "UNAUTHORIZED", bi("尚未登录 Tokeny 账号", "Not signed in to Tokeny"));
	}
	if (auth.accessExpiresAt - Date.now() <= REFRESH_SKEW_MS) {
		auth = await refreshAccessToken(serverUrl);
		if (!auth) {
			throw new CloudApiError(401, "SESSION_EXPIRED", bi("Tokeny 登录已过期，请重新登录", "Tokeny session expired"));
		}
	}

	const exec = async (token: string) => {
		const headers: Record<string, string> = {
			Authorization: `Bearer ${token}`,
		};
		let bodyStr: string | undefined;
		if (init?.body !== undefined) {
			headers["Content-Type"] = "application/json";
			bodyStr = JSON.stringify(init.body);
		}
		return fetch(`${serverUrl}${path}`, {
			method: init?.method ?? "GET",
			headers,
			body: bodyStr,
			signal: timeoutSignal(undefined, init?.timeoutMs ?? REQUEST_TIMEOUT_MS),
		});
	};

	let res = await exec(auth.accessToken);
	if (res.status === 401) {
		const refreshed = await refreshAccessToken(serverUrl);
		if (!refreshed) {
			throw new CloudApiError(401, "SESSION_EXPIRED", bi("Tokeny 登录已过期，请重新登录", "Tokeny session expired"));
		}
		res = await exec(refreshed.accessToken);
	}

	const body = await readJsonSafe(res);
	if (!res.ok) {
		throw new CloudApiError(
			res.status,
			String(body.code ?? "HTTP_ERROR"),
			String(body.message ?? bi(`云同步请求失败 (${res.status})`, `Cloud sync request failed (${res.status})`)),
		);
	}
	return body as T;
}

// ── Snapshot Pull / Push & Silent LWW Engine ────────────────────────

interface RemoteSyncStateResponse {
	hasSnapshot: boolean;
	latest: CloudSnapshotSummary | null;
	historyCount: number;
	quota: CloudSyncQuota;
}

interface UploadURLResponse {
	action: "already_synced" | "pull_required" | "upload";
	latest?: CloudSnapshotSummary;
	uploadId?: string;
	snapshotId?: string;
	upload?: {
		method: string;
		url: string;
		headers: Record<string, string>;
		expiresInSec: number;
	};
}

interface CommitResponse {
	snapshot: CloudSnapshotSummary;
	prunedCount: number;
}

interface DownloadURLResponse {
	snapshot: CloudSnapshotSummary;
	downloadUrl: string;
	expiresInSec: number;
}

async function downloadAndApplySnapshot(downloadUrl: string, snapshot: CloudSnapshotSummary, serverUrl: string): Promise<void> {
	const safeUrl = assertSafeTransferUrl(downloadUrl, serverUrl);
	const dlRes = await fetch(safeUrl, {
		method: "GET",
		signal: timeoutSignal(undefined, TRANSFER_TIMEOUT_MS),
	});
	if (!dlRes.ok) {
		throw new Error(bi(`下载云端快照失败（HTTP ${dlRes.status}）`, `Failed to download cloud snapshot (HTTP ${dlRes.status})`));
	}
	const buf = new Uint8Array(await dlRes.arrayBuffer());
	const actualHash = await sha256Hex(buf);
	if (snapshot.sha256 && actualHash !== snapshot.sha256.toLowerCase()) {
		throw new Error(bi("云端数据包校验失败，已中止恢复以保护本地数据", "Cloud archive integrity check failed; restore aborted"));
	}

	const blob = new Blob([buf], { type: "application/zip" });
	await setCloudRestoreApplying(true);
	try {
		await restoreCloudSnapshot(blob);
		await patchCloudSyncState({
			status: "synced",
			lastError: undefined,
			lastSyncedRevision: snapshot.revision,
			lastSyncedContentHash: snapshot.contentHash || "",
			lastSyncedAt: Date.now(),
			dirtyAt: 0,
			latestRemote: snapshot,
		});
		broadcastCloudEvent("restored");
	} finally {
		await setCloudRestoreApplying(false);
	}
}

async function pullRemoteSnapshot(serverUrl: string, snapshotId?: string): Promise<CloudSnapshotSummary> {
	const query = snapshotId ? `?snapshotId=${encodeURIComponent(snapshotId)}` : "";
	const dl = await cloudRequest<DownloadURLResponse>(`/api/v1/sync/download-url${query}`);
	await downloadAndApplySnapshot(dl.downloadUrl, dl.snapshot, serverUrl);
	return dl.snapshot;
}

/**
 * Run silent Last-Write-Wins (LWW) synchronization across devices.
 * Serialized across Service Worker and all open extension pages via Web Locks.
 */
export async function syncNow(options?: {
	source?: "auto" | "manual";
	force?: boolean;
	initialLogin?: boolean;
}): Promise<CloudSyncResult> {
	return withLock("tokenytab-cloud-sync", async () => {
		const auth = await loadCloudAuth();
		if (!auth) return { outcome: "signed_out" };

		const state = await loadCloudSyncState();
		const source = options?.source ?? "auto";
		const force = Boolean(options?.force);
		const initialLogin = Boolean(options?.initialLogin);

		await patchCloudSyncState({ status: "syncing", lastError: undefined });

		try {
			const remote = await cloudRequest<RemoteSyncStateResponse>("/api/v1/sync/state");
			const local = await exportCloudSnapshot();
			const latest = remote.latest;

			await patchCloudSyncState({
				latestRemote: latest ?? null,
				quota: remote.quota,
				historyCount: remote.historyCount,
			});

			// 1. Identical content already in cloud → no-op.
			if (remote.hasSnapshot && latest && (latest.contentHash === local.contentHash || latest.sha256 === local.sha256)) {
				await patchCloudSyncState({
					status: "synced",
					lastError: undefined,
					lastSyncedRevision: latest.revision,
					lastSyncedContentHash: local.contentHash,
					lastSyncedAt: Date.now(),
					dirtyAt: 0,
					latestRemote: latest,
				});
				broadcastCloudEvent("synced");
				return { outcome: "noop", revision: latest.revision };
			}

			// 2. Decide Pull vs Push using silent Last-Write-Wins (LWW).
			const hasRemoteNewerRevision = Boolean(remote.hasSnapshot && latest && latest.revision > state.lastSyncedRevision);
			const shouldPull =
				hasRemoteNewerRevision &&
				!force &&
				(initialLogin || state.lastSyncedRevision === 0 || state.dirtyAt === 0 || state.dirtyAt <= (latest?.clientUpdatedAt ?? 0));

			if (shouldPull && latest) {
				const applied = await pullRemoteSnapshot(state.serverUrl, latest.id);
				return { outcome: "pulled", revision: applied.revision };
			}

			const localChanged =
				!remote.hasSnapshot ||
				force ||
				state.dirtyAt > 0 ||
				!state.lastSyncedContentHash ||
				local.contentHash !== state.lastSyncedContentHash;

			if (!localChanged) {
				await patchCloudSyncState({
					status: "synced",
					lastError: undefined,
					lastSyncedAt: Date.now(),
				});
				return { outcome: "noop", revision: latest?.revision ?? state.lastSyncedRevision };
			}

			// 3. Push: check quota locally before requesting a presigned OSS upload URL.
			if (remote.quota?.maxSnapshotBytes && local.sizeBytes > remote.quota.maxSnapshotBytes) {
				const maxMb = Math.round(remote.quota.maxSnapshotBytes / (1024 * 1024));
				throw new Error(
					bi(
						`当前数据打包后为 ${(local.sizeBytes / (1024 * 1024)).toFixed(1)} MB，超过云同步上限（${maxMb} MB），请清理自定义壁纸或旧对话后重试`,
						`Snapshot size (${(local.sizeBytes / (1024 * 1024)).toFixed(1)} MB) exceeds cloud limit (${maxMb} MB).`,
					),
				);
			}

			const clientUpdatedAt = force ? Date.now() : state.dirtyAt > 0 ? state.dirtyAt : Date.now();
			const uploadResp = await cloudRequest<UploadURLResponse>("/api/v1/sync/upload-url", {
				method: "POST",
				body: {
					sha256: local.sha256,
					contentHash: local.contentHash,
					contentMd5: local.contentMd5,
					sizeBytes: local.sizeBytes,
					baseRevision: state.lastSyncedRevision,
					clientUpdatedAt,
					deviceId: state.deviceId,
					deviceName: state.deviceName,
					appVersion: local.manifest.appVersion,
					formatVersion: local.manifest.formatVersion,
					counts: local.manifest.counts,
					source,
					force,
				},
			});

			if (uploadResp.action === "already_synced" && uploadResp.latest) {
				await patchCloudSyncState({
					status: "synced",
					lastError: undefined,
					lastSyncedRevision: uploadResp.latest.revision,
					lastSyncedContentHash: local.contentHash,
					lastSyncedAt: Date.now(),
					dirtyAt: 0,
					latestRemote: uploadResp.latest,
				});
				broadcastCloudEvent("synced");
				return { outcome: "noop", revision: uploadResp.latest.revision };
			}

			if (uploadResp.action === "pull_required" && uploadResp.latest) {
				const applied = await pullRemoteSnapshot(state.serverUrl, uploadResp.latest.id);
				return { outcome: "pulled", revision: applied.revision };
			}

			if (uploadResp.action !== "upload" || !uploadResp.upload?.url || !uploadResp.uploadId) {
				throw new Error(bi("云同步上传凭证响应无效", "Invalid cloud upload ticket response"));
			}

			// Direct browser-to-OSS PUT upload (zip archive never passes through application server RAM).
			const safePutUrl = assertSafeTransferUrl(uploadResp.upload.url, state.serverUrl);
			const putRes = await fetch(safePutUrl, {
				method: uploadResp.upload.method || "PUT",
				headers: uploadResp.upload.headers,
				body: local.zip,
				signal: timeoutSignal(undefined, TRANSFER_TIMEOUT_MS),
			});
			if (!putRes.ok) {
				throw new Error(bi(`上传压缩包到云端存储失败（HTTP ${putRes.status}）`, `Failed to upload archive to cloud storage (HTTP ${putRes.status})`));
			}

			const commit = await cloudRequest<CommitResponse>("/api/v1/sync/commit", {
				method: "POST",
				body: { uploadId: uploadResp.uploadId },
			});

			await patchCloudSyncState({
				status: "synced",
				lastError: undefined,
				lastSyncedRevision: commit.snapshot.revision,
				lastSyncedContentHash: local.contentHash,
				lastSyncedAt: Date.now(),
				dirtyAt: 0,
				latestRemote: commit.snapshot,
				historyCount: Math.min((remote.historyCount ?? 0) + 1, remote.quota?.maxHistoryCount ?? 5),
			});
			broadcastCloudEvent("synced");
			return { outcome: "pushed", revision: commit.snapshot.revision };
		} catch (err) {
			const isAuthExpired = err instanceof CloudApiError && (err.code === "SESSION_EXPIRED" || err.code === "UNAUTHORIZED");
			const message = (err as Error).message || bi("云同步失败，请稍后重试", "Cloud sync failed");
			await patchCloudSyncState({
				status: isAuthExpired ? "needs_reauth" : "error",
				lastError: message,
			});
			throw err;
		}
	});
}

/** Silent sync triggered when opening a New Tab page (throttled across tabs via chrome.storage.session). */
export async function syncOnTabOpen(): Promise<void> {
	const [auth, state] = await Promise.all([loadCloudAuth(), loadCloudSyncState()]);
	if (!auth || !state.autoSync) return;
	try {
		if (chrome.storage?.session) {
			const res = await chrome.storage.session.get(TAB_OPEN_THROTTLE_KEY);
			const last = typeof res[TAB_OPEN_THROTTLE_KEY] === "number" ? res[TAB_OPEN_THROTTLE_KEY] : 0;
			if (Date.now() - last < TAB_OPEN_MIN_INTERVAL_MS) return;
			await chrome.storage.session.set({ [TAB_OPEN_THROTTLE_KEY]: Date.now() });
		}
	} catch {
		/* ignore session throttle errors */
	}
	await syncNow({ source: "auto" }).catch(() => {});
}

export async function listCloudSnapshots(): Promise<{ items: CloudSnapshotSummary[]; maxHistoryCount: number }> {
	const data = await cloudRequest<{ items?: CloudSnapshotSummary[]; maxHistoryCount?: number }>("/api/v1/sync/snapshots");
	return {
		items: Array.isArray(data.items) ? data.items : [],
		maxHistoryCount: typeof data.maxHistoryCount === "number" ? data.maxHistoryCount : 5,
	};
}

/** Promote a retained cloud snapshot as the new latest revision and restore it locally (preserving local API keys & OAuth). */
export async function rollbackCloudSnapshot(snapshotId: string): Promise<CloudSnapshotSummary> {
	return withLock("tokenytab-cloud-sync", async () => {
		const state = await loadCloudSyncState();
		await patchCloudSyncState({ status: "syncing", lastError: undefined });
		try {
			const res = await cloudRequest<DownloadURLResponse>(`/api/v1/sync/snapshots/${encodeURIComponent(snapshotId)}/rollback`, {
				method: "POST",
			});
			await downloadAndApplySnapshot(res.downloadUrl, res.snapshot, state.serverUrl);
			return res.snapshot;
		} catch (err) {
			const message = (err as Error).message || bi("历史版本恢复失败", "Rollback failed");
			await patchCloudSyncState({ status: "error", lastError: message });
			throw err;
		}
	});
}

/** Permanently remove all cloud sync archives for this Tokeny account (local data stays intact). */
export async function deleteAllCloudData(): Promise<void> {
	return withLock("tokenytab-cloud-sync", async () => {
		await cloudRequest("/api/v1/sync/data", { method: "DELETE" });
		const state = await loadCloudSyncState();
		await patchCloudSyncState({
			status: "idle",
			lastError: undefined,
			lastSyncedRevision: 0,
			lastSyncedContentHash: "",
			dirtyAt: 0,
			latestRemote: null,
			historyCount: 0,
			quota: state.quota ? { ...state.quota, usedBytes: 0 } : undefined,
		});
	});
}

export async function logoutCloud(): Promise<void> {
	try {
		await cloudRequest("/api/v1/auth/logout", { method: "POST" });
	} catch {
		/* best effort revoke */
	}
	await clearCloudAuth();
	await patchCloudSyncState({
		status: "idle",
		lastError: undefined,
		latestRemote: null,
	});
}
