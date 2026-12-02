// Version checker against GitHub Releases (`GET /repos/tokeny-ai/TokenyTab/releases/latest`).
// Runs ONLY when a New Tab page opens (throttled per browser session) or when manually triggered in Settings.
import { bi } from "./i18n";

export const GITHUB_REPO_URL = "https://github.com/tokeny-ai/TokenyTab";
export const GITHUB_RELEASES_URL = "https://github.com/tokeny-ai/TokenyTab/releases";
export const GITHUB_LATEST_RELEASE_API = "https://api.github.com/repos/tokeny-ai/TokenyTab/releases/latest";

const STORAGE_KEY = "updateCheck";
const SESSION_CHECK_KEY = "updateCheckedAt";
/** Within a single browser session, re-check at most once every 30 minutes across New Tab opens. */
const TAB_OPEN_COOLDOWN_MS = 30 * 60_000;
const REQUEST_TIMEOUT_MS = 12_000;

export interface ReleaseAssetInfo {
	name: string;
	downloadUrl: string;
	size: number;
}

export interface UpdateCheckRecord {
	/** Tag name as published on GitHub, e.g. "v0.6.6". */
	latestTag: string;
	/** Normalized version without leading "v", e.g. "0.6.6". */
	latestVersion: string;
	releaseName?: string;
	releaseUrl: string;
	publishedAt?: string;
	notes?: string;
	zipAsset?: ReleaseAssetInfo;
	checkedAt: number;
	/** Tag name dismissed from the topbar pill by the user, if any. */
	dismissedTag?: string;
}

export interface UpdateStatus extends UpdateCheckRecord {
	currentVersion: string;
	hasUpdate: boolean;
}

export function normalizeVersion(raw: string): string {
	return raw.trim().replace(/^[vV]/, "");
}

export function formatTag(versionOrTag: string): string {
	const clean = normalizeVersion(versionOrTag);
	return clean ? `v${clean}` : versionOrTag.trim();
}

/**
 * Compare two semver-like version strings (with or without leading `v`).
 * Returns `1` when `a > b`, `-1` when `a < b`, and `0` when equal.
 */
export function compareVersions(a: string, b: string): number {
	const cleanA = normalizeVersion(a);
	const cleanB = normalizeVersion(b);
	if (cleanA === cleanB) return 0;

	const [coreA, preA] = cleanA.split("-", 2);
	const [coreB, preB] = cleanB.split("-", 2);
	const partsA = coreA.split(".").map((n) => Number.parseInt(n, 10) || 0);
	const partsB = coreB.split(".").map((n) => Number.parseInt(n, 10) || 0);
	const len = Math.max(partsA.length, partsB.length);
	for (let i = 0; i < len; i++) {
		const diff = (partsA[i] ?? 0) - (partsB[i] ?? 0);
		if (diff !== 0) return diff > 0 ? 1 : -1;
	}
	if (!preA && preB) return 1;
	if (preA && !preB) return -1;
	if (preA && preB) return preA.localeCompare(preB, undefined, { numeric: true });
	return 0;
}

export function currentAppVersion(): string {
	try {
		if (typeof chrome !== "undefined" && chrome.runtime?.getManifest) {
			return chrome.runtime.getManifest().version;
		}
	} catch {
		/* non-extension test context */
	}
	return "0.0.0";
}

function toUpdateStatus(record: UpdateCheckRecord | undefined): UpdateStatus | undefined {
	if (!record?.latestVersion) return undefined;
	const currentVersion = currentAppVersion();
	return {
		...record,
		currentVersion,
		hasUpdate: compareVersions(record.latestVersion, currentVersion) > 0,
	};
}

export async function loadUpdateStatus(): Promise<UpdateStatus | undefined> {
	if (typeof chrome === "undefined" || !chrome.storage?.local) return undefined;
	const data = await chrome.storage.local.get(STORAGE_KEY);
	return toUpdateStatus(data[STORAGE_KEY] as UpdateCheckRecord | undefined);
}

export function onUpdateStatusChange(fn: (status: UpdateStatus | undefined) => void): () => void {
	if (typeof chrome === "undefined" || !chrome.storage?.onChanged) return () => {};
	const listener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
		if (area === "local" && STORAGE_KEY in changes) {
			fn(toUpdateStatus(changes[STORAGE_KEY].newValue as UpdateCheckRecord | undefined));
		}
	};
	chrome.storage.onChanged.addListener(listener);
	return () => chrome.storage.onChanged.removeListener(listener);
}

export async function dismissUpdateBanner(tag: string): Promise<void> {
	if (typeof chrome === "undefined" || !chrome.storage?.local) return;
	const data = await chrome.storage.local.get(STORAGE_KEY);
	const prev = data[STORAGE_KEY] as UpdateCheckRecord | undefined;
	if (!prev) return;
	await chrome.storage.local.set({ [STORAGE_KEY]: { ...prev, dismissedTag: tag } satisfies UpdateCheckRecord });
}

let inflight: Promise<UpdateStatus> | undefined;

/**
 * Fetch the latest published release from GitHub API and persist the check result locally.
 */
export async function checkLatestRelease(options?: { signal?: AbortSignal }): Promise<UpdateStatus> {
	if (inflight && !options?.signal) return inflight;

	const run = async (): Promise<UpdateStatus> => {
		const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
		const signal = options?.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
		const res = await fetch(GITHUB_LATEST_RELEASE_API, {
			headers: { Accept: "application/vnd.github+json" },
			cache: "no-store",
			signal,
		});
		if (!res.ok) {
			if (res.status === 403 || res.status === 429) {
				throw new Error(bi("GitHub 接口请求过于频繁，请稍后再试", "GitHub API rate limit reached, please try again later"));
			}
			if (res.status === 404) {
				throw new Error(bi("未找到已发布的 GitHub Release 版本", "No published GitHub release found"));
			}
			throw new Error(bi(`获取最新版本失败（HTTP ${res.status}）`, `Failed to check latest release (HTTP ${res.status})`));
		}

		const body = (await res.json()) as Record<string, unknown>;
		const rawTag = typeof body.tag_name === "string" ? body.tag_name.trim() : "";
		const latestVersion = normalizeVersion(rawTag);
		if (!latestVersion) {
			throw new Error(bi("GitHub Release 返回的版本号无效", "Invalid tag_name in GitHub release response"));
		}

		const assets = Array.isArray(body.assets) ? body.assets : [];
		let zipAsset: ReleaseAssetInfo | undefined;
		for (const item of assets) {
			if (!item || typeof item !== "object") continue;
			const a = item as Record<string, unknown>;
			const name = typeof a.name === "string" ? a.name : "";
			const downloadUrl = typeof a.browser_download_url === "string" ? a.browser_download_url : "";
			const size = typeof a.size === "number" ? a.size : 0;
			if (name.endsWith(".zip") && downloadUrl.startsWith("https://")) {
				zipAsset = { name, downloadUrl, size };
				break;
			}
		}

		const prevData = typeof chrome !== "undefined" && chrome.storage?.local ? await chrome.storage.local.get(STORAGE_KEY) : {};
		const prev = prevData[STORAGE_KEY] as UpdateCheckRecord | undefined;

		const record: UpdateCheckRecord = {
			latestTag: rawTag || formatTag(latestVersion),
			latestVersion,
			releaseName: typeof body.name === "string" && body.name.trim() ? body.name.trim() : undefined,
			releaseUrl: typeof body.html_url === "string" && body.html_url.startsWith("https://") ? body.html_url : GITHUB_RELEASES_URL,
			publishedAt: typeof body.published_at === "string" ? body.published_at : undefined,
			notes: typeof body.body === "string" && body.body.trim() ? body.body.trim() : undefined,
			zipAsset,
			checkedAt: Date.now(),
			dismissedTag: prev?.dismissedTag,
		};

		if (typeof chrome !== "undefined" && chrome.storage?.local) {
			await chrome.storage.local.set({ [STORAGE_KEY]: record });
		}
		if (typeof chrome !== "undefined" && chrome.storage?.session) {
			await chrome.storage.session.set({ [SESSION_CHECK_KEY]: record.checkedAt }).catch(() => {});
		}

		return toUpdateStatus(record)!;
	};

	if (options?.signal) return run();
	inflight = run().finally(() => {
		inflight = undefined;
	});
	return inflight;
}

/**
 * Triggered ONLY when a New Tab page mounts:
 * - Always checks on the first New Tab opened after browser startup (`chrome.storage.session` is fresh).
 * - Subsequently throttles automatic checks to once every 30 minutes within the same browser session.
 * - Silently ignores network/offline errors so opening a New Tab never shows error noise.
 */
export async function checkUpdateOnTabOpen(): Promise<UpdateStatus | undefined> {
	try {
		if (typeof chrome !== "undefined" && chrome.storage?.session) {
			const sessionData = await chrome.storage.session.get(SESSION_CHECK_KEY);
			const lastAt = typeof sessionData[SESSION_CHECK_KEY] === "number" ? sessionData[SESSION_CHECK_KEY] : 0;
			if (lastAt > 0 && Date.now() - lastAt < TAB_OPEN_COOLDOWN_MS) {
				return loadUpdateStatus();
			}
			// Stamp optimistically so opening multiple tabs concurrently only fires one network request.
			await chrome.storage.session.set({ [SESSION_CHECK_KEY]: Date.now() });
		}
		return await checkLatestRelease();
	} catch {
		return loadUpdateStatus();
	}
}
