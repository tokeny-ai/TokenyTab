// Site navigation: user-defined groups of sites plus a live "most visited" group from Chrome.
// Persisted across multiple layers (chrome.storage.local primary + IndexedDB kv mirror +
// chrome.storage.sync & localStorage compact backups) so custom sites survive extension updates,
// IndexedDB/site-data cleanups, multi-tab reload races, and synced-profile reinstalls.
import { kvGet, kvSet, newId, watchStores } from "./db";
import { bi, getLocale, type Locale } from "./i18n";

export interface NavSite {
	id: string;
	title: string;
	url: string;
	/** Optional user-uploaded or scraped icon (data: URL or https: URL); overrides automatic favicon/brand icon. */
	icon?: string;
}

export interface NavGroup {
	id: string;
	name: string;
	sites: NavSite[];
}

export const TOP_SITES_GROUP = "top";
export const TOP_SITES_NAME = "最常访问";
export const topSitesName = (locale: Locale = getLocale()): string => bi("最常访问", "Most Visited", locale);

export const NAV_KV_KEY = "nav-groups";
export const NAV_LOCAL_KEY = "navGroups";
export const NAV_SEEDED_KEY = "navSeeded";
const NAV_LS_BACKUP_KEY = "tokenytab-nav-backup";
const NAV_SYNC_META_KEY = "navGroupsSyncMeta";
const NAV_SYNC_CHUNK_PREFIX = "navGroupsSync_";
/** Keep each sync item well below Chrome's 8,192-byte QUOTA_BYTES_PER_ITEM even with multi-byte CJK JSON. */
const NAV_SYNC_CHUNK_CHARS = 1800;
const NAV_SYNC_MAX_CHUNKS = 12;

interface NavSyncMeta {
	v: 1;
	chunks: number;
	updatedAt: number;
}

const TOP_SITES_PERMISSION: chrome.permissions.Permissions = { permissions: ["topSites"] };

/** "topSites" is optional: ask for it the first time the user opens the most-visited group. */
export function hasTopSitesAccess(): Promise<boolean> {
	return chrome.permissions.contains(TOP_SITES_PERMISSION);
}

/** Must be called from a user gesture (click). */
export function requestTopSitesAccess(): Promise<boolean> {
	return chrome.permissions.request(TOP_SITES_PERMISSION);
}

const site = (title: string, url: string): NavSite => ({ id: newId(), title, url });

const DEFAULT_GROUPS_ZH = (): NavGroup[] => [
	{
		id: newId(),
		name: "常用",
		sites: [
			site("知乎", "https://www.zhihu.com/"),
			site("哔哩哔哩", "https://www.bilibili.com/"),
			site("GitHub", "https://github.com/"),
			site("小红书", "https://www.xiaohongshu.com/"),
			site("DeepSeek", "https://chat.deepseek.com/"),
			site("微博", "https://weibo.com/"),
			site("豆瓣", "https://www.douban.com/"),
			site("掘金", "https://juejin.cn/"),
			site("语雀", "https://www.yuque.com/"),
			site("京东", "https://www.jd.com/"),
			site("淘宝", "https://www.taobao.com/"),
			site("Steam", "https://store.steampowered.com/"),
			site("Photopea", "https://www.photopea.com/"),
			site("Tokeny", "https://tokeny-ai.com/"),
		],
	},
	{
		id: newId(),
		name: "工作",
		sites: [
			site("飞书", "https://www.feishu.cn/"),
			site("腾讯文档", "https://docs.qq.com/"),
			site("Notion", "https://www.notion.so/"),
			site("Figma", "https://www.figma.com/"),
			site("GitHub", "https://github.com/"),
			site("Stack Overflow", "https://stackoverflow.com/"),
		],
	},
	{
		id: newId(),
		name: "学习",
		sites: [
			site("arXiv", "https://arxiv.org/"),
			site("维基百科", "https://zh.wikipedia.org/"),
			site("Hacker News", "https://news.ycombinator.com/"),
			site("少数派", "https://sspai.com/"),
			site("MDN", "https://developer.mozilla.org/"),
		],
	},
];

const DEFAULT_GROUPS_EN = (): NavGroup[] => [
	{
		id: newId(),
		name: "Quick",
		sites: [
			site("Google", "https://www.google.com/"),
			site("YouTube", "https://www.youtube.com/"),
			site("GitHub", "https://github.com/"),
			site("X", "https://x.com/"),
			site("Reddit", "https://www.reddit.com/"),
			site("ChatGPT", "https://chatgpt.com/"),
			site("Claude", "https://claude.ai/"),
			site("Gmail", "https://mail.google.com/"),
			site("Notion", "https://www.notion.so/"),
			site("Figma", "https://www.figma.com/"),
			site("Amazon", "https://www.amazon.com/"),
			site("Spotify", "https://open.spotify.com/"),
			site("Steam", "https://store.steampowered.com/"),
			site("Photopea", "https://www.photopea.com/"),
			site("Tokeny", "https://tokeny-ai.com/"),
		],
	},
	{
		id: newId(),
		name: "Work",
		sites: [
			site("Gmail", "https://mail.google.com/"),
			site("Google Drive", "https://drive.google.com/"),
			site("Notion", "https://www.notion.so/"),
			site("Linear", "https://linear.app/"),
			site("Figma", "https://www.figma.com/"),
			site("Slack", "https://app.slack.com/"),
			site("GitHub", "https://github.com/"),
			site("Stack Overflow", "https://stackoverflow.com/"),
		],
	},
	{
		id: newId(),
		name: "Learn",
		sites: [
			site("Hacker News", "https://news.ycombinator.com/"),
			site("Wikipedia", "https://en.wikipedia.org/"),
			site("arXiv", "https://arxiv.org/"),
			site("MDN", "https://developer.mozilla.org/"),
			site("Perplexity", "https://www.perplexity.ai/"),
			site("Product Hunt", "https://www.producthunt.com/"),
		],
	},
];

export function defaultGroupsFor(locale: Locale = getLocale()): NavGroup[] {
	return locale === "en" ? DEFAULT_GROUPS_EN() : DEFAULT_GROUPS_ZH();
}

export function isValidNavGroups(value: unknown): value is NavGroup[] {
	if (!Array.isArray(value) || value.length === 0) return false;
	return value.every(
		(g) =>
			!!g &&
			typeof g === "object" &&
			typeof (g as NavGroup).id === "string" &&
			typeof (g as NavGroup).name === "string" &&
			Array.isArray((g as NavGroup).sites) &&
			(g as NavGroup).sites.every(
				(s) =>
					!!s &&
					typeof s === "object" &&
					typeof (s as NavSite).id === "string" &&
					typeof (s as NavSite).title === "string" &&
					typeof (s as NavSite).url === "string" &&
					((s as NavSite).icon === undefined || typeof (s as NavSite).icon === "string"),
			),
	);
}

function canonSiteUrl(raw: string): string {
	try {
		const u = new URL(raw);
		return `${u.hostname.replace(/^www\./, "").toLowerCase()}${u.pathname.replace(/\/+$/, "")}${u.search}`;
	} catch {
		return raw.trim().toLowerCase();
	}
}

function navSignature(groups: NavGroup[]): string {
	return groups
		.map((g) => `${g.name}::${g.sites.map((s) => `${s.title}|${canonSiteUrl(s.url)}|${s.icon ?? ""}`).join(",")}`)
		.join("||");
}

let cachedFactorySigs: Set<string> | undefined;
let cachedFactorySitePairs: Set<string> | undefined;

function getFactorySignatures(): Set<string> {
	if (!cachedFactorySigs) {
		cachedFactorySigs = new Set([navSignature(DEFAULT_GROUPS_ZH()), navSignature(DEFAULT_GROUPS_EN())]);
	}
	return cachedFactorySigs;
}

function getFactorySitePairs(): Set<string> {
	if (!cachedFactorySitePairs) {
		const pairs = new Set<string>();
		for (const g of [...DEFAULT_GROUPS_ZH(), ...DEFAULT_GROUPS_EN()]) {
			for (const s of g.sites) pairs.add(`${s.title}\t${canonSiteUrl(s.url)}`);
		}
		cachedFactorySitePairs = pairs;
	}
	return cachedFactorySitePairs;
}

/** True only when `groups` exactly matches an untouched built-in factory preset (ZH or EN) with no custom icons/edits. */
export function isFactoryDefaultNav(groups: NavGroup[]): boolean {
	if (!isValidNavGroups(groups)) return false;
	return getFactorySignatures().has(navSignature(groups));
}

function isUnmodifiedFactorySite(s: NavSite): boolean {
	if (s.icon) return false;
	return getFactorySitePairs().has(`${s.title}\t${canonSiteUrl(s.url)}`);
}

function defaultGroupSlot(name: string): number {
	if (name === "常用" || name === "Quick") return 0;
	if (name === "工作" || name === "Work") return 1;
	if (name === "学习" || name === "Learn") return 2;
	return -1;
}

function compactGroups(groups: NavGroup[], maxDataIconLen: number): NavGroup[] {
	return groups.map((g) => ({
		id: g.id,
		name: g.name,
		sites: g.sites.map((s) => {
			const keepIcon = s.icon && (!s.icon.startsWith("data:") || s.icon.length <= maxDataIconLen);
			return keepIcon ? { id: s.id, title: s.title, url: s.url, icon: s.icon } : { id: s.id, title: s.title, url: s.url };
		}),
	}));
}

async function readNavFromLocal(): Promise<{ groups: NavGroup[] | undefined; seeded: boolean }> {
	try {
		const stored = await chrome.storage.local.get([NAV_LOCAL_KEY, NAV_SEEDED_KEY]);
		const raw = stored[NAV_LOCAL_KEY];
		return {
			groups: isValidNavGroups(raw) ? raw : undefined,
			seeded: Boolean(stored[NAV_SEEDED_KEY]),
		};
	} catch {
		return { groups: undefined, seeded: false };
	}
}

async function writeNavToLocal(groups: NavGroup[]): Promise<void> {
	try {
		await chrome.storage.local.set({ [NAV_LOCAL_KEY]: groups, [NAV_SEEDED_KEY]: true });
	} catch {
		/* ignore quota/context errors */
	}
}

async function safeKvGetNav(): Promise<{ ok: true; value: NavGroup[] | undefined } | { ok: false }> {
	try {
		const raw = await kvGet<unknown>(NAV_KV_KEY);
		return { ok: true, value: isValidNavGroups(raw) ? raw : undefined };
	} catch {
		return { ok: false };
	}
}

async function safeKvSetNav(groups: NavGroup[]): Promise<void> {
	try {
		await kvSet(NAV_KV_KEY, groups);
	} catch {
		/* chrome.storage.local remains authoritative if IndexedDB is transiently unavailable */
	}
}

function readNavFromLocalStorage(): NavGroup[] | undefined {
	try {
		if (typeof localStorage === "undefined") return undefined;
		const raw = localStorage.getItem(NAV_LS_BACKUP_KEY);
		if (!raw) return undefined;
		const parsed: unknown = JSON.parse(raw);
		return isValidNavGroups(parsed) ? parsed : undefined;
	} catch {
		return undefined;
	}
}

function writeNavToLocalStorage(groups: NavGroup[]): void {
	try {
		if (typeof localStorage === "undefined") return;
		localStorage.setItem(NAV_LS_BACKUP_KEY, JSON.stringify(compactGroups(groups, 2048)));
	} catch {
		/* service worker or storage quota */
	}
}

async function readNavFromSync(): Promise<NavGroup[] | undefined> {
	try {
		if (!chrome.storage?.sync) return undefined;
		const metaRes = await chrome.storage.sync.get(NAV_SYNC_META_KEY);
		const meta = metaRes[NAV_SYNC_META_KEY] as NavSyncMeta | undefined;
		if (!meta || meta.v !== 1 || typeof meta.chunks !== "number" || meta.chunks <= 0 || meta.chunks > NAV_SYNC_MAX_CHUNKS) {
			return undefined;
		}
		const keys = Array.from({ length: meta.chunks }, (_, i) => `${NAV_SYNC_CHUNK_PREFIX}${i}`);
		const chunksRes = await chrome.storage.sync.get(keys);
		let raw = "";
		for (const k of keys) {
			const part = chunksRes[k];
			if (typeof part !== "string") return undefined;
			raw += part;
		}
		const parsed: unknown = JSON.parse(raw);
		return isValidNavGroups(parsed) ? parsed : undefined;
	} catch {
		return undefined;
	}
}

export async function syncNavMirrors(groups: NavGroup[]): Promise<void> {
	writeNavToLocalStorage(groups);
	try {
		if (!chrome.storage?.sync) return;
		const serialized = JSON.stringify(compactGroups(groups, 512));
		const chunks: string[] = [];
		for (let i = 0; i < serialized.length; i += NAV_SYNC_CHUNK_CHARS) {
			chunks.push(serialized.slice(i, i + NAV_SYNC_CHUNK_CHARS));
		}
		if (chunks.length === 0 || chunks.length > NAV_SYNC_MAX_CHUNKS) return;
		const prevMetaRes = await chrome.storage.sync.get(NAV_SYNC_META_KEY);
		const prevChunks = (prevMetaRes[NAV_SYNC_META_KEY] as NavSyncMeta | undefined)?.chunks ?? 0;
		const payload: Record<string, unknown> = {
			[NAV_SYNC_META_KEY]: { v: 1, chunks: chunks.length, updatedAt: Date.now() } satisfies NavSyncMeta,
		};
		for (let i = 0; i < chunks.length; i++) payload[`${NAV_SYNC_CHUNK_PREFIX}${i}`] = chunks[i];
		await chrome.storage.sync.set(payload);
		if (prevChunks > chunks.length) {
			const stale = Array.from({ length: prevChunks - chunks.length }, (_, i) => `${NAV_SYNC_CHUNK_PREFIX}${chunks.length + i}`);
			await chrome.storage.sync.remove(stale);
		}
	} catch {
		/* sync quota or throttling must never block local persistence */
	}
}

let inFlightLoad: Promise<NavGroup[] | undefined> | undefined;
let mutationChain: Promise<unknown> = Promise.resolve();

async function resolveAndHealNav(seedIfEmpty: boolean): Promise<NavGroup[] | undefined> {
	const [localRes, kvRes] = await Promise.all([readNavFromLocal(), safeKvGetNav()]);
	const localGroups = localRes.groups;
	const kvGroups = kvRes.ok ? kvRes.value : undefined;

	if (localGroups && kvGroups) {
		const localDefault = isFactoryDefaultNav(localGroups);
		const kvDefault = isFactoryDefaultNav(kvGroups);
		// Never let an accidental factory-default reset in one store clobber user customizations in the other.
		if (!localDefault && kvDefault) {
			await safeKvSetNav(localGroups);
			writeNavToLocalStorage(localGroups);
			return localGroups;
		}
		if (localDefault && !kvDefault) {
			await writeNavToLocal(kvGroups);
			void syncNavMirrors(kvGroups);
			return kvGroups;
		}
		if (!localRes.seeded) await writeNavToLocal(localGroups);
		if (JSON.stringify(localGroups) !== JSON.stringify(kvGroups)) await safeKvSetNav(localGroups);
		writeNavToLocalStorage(localGroups);
		return localGroups;
	}

	if (localGroups) {
		if (!localRes.seeded) await writeNavToLocal(localGroups);
		if (kvRes.ok) await safeKvSetNav(localGroups);
		writeNavToLocalStorage(localGroups);
		return localGroups;
	}

	if (kvGroups) {
		// Seamless upgrade migration from <= v0.6.19 (where nav-groups lived only in IndexedDB kv).
		await writeNavToLocal(kvGroups);
		void syncNavMirrors(kvGroups);
		return kvGroups;
	}

	const syncGroups = await readNavFromSync();
	if (syncGroups) {
		await Promise.all([writeNavToLocal(syncGroups), kvRes.ok ? safeKvSetNav(syncGroups) : Promise.resolve()]);
		writeNavToLocalStorage(syncGroups);
		return syncGroups;
	}

	const lsGroups = readNavFromLocalStorage();
	if (lsGroups) {
		await Promise.all([writeNavToLocal(lsGroups), kvRes.ok ? safeKvSetNav(lsGroups) : Promise.resolve()]);
		void syncNavMirrors(lsGroups);
		return lsGroups;
	}

	if (!seedIfEmpty) return undefined;

	const defaults = defaultGroupsFor(getLocale());
	// If IndexedDB failed transiently (e.g. mid-reload lock), return defaults in memory without overwriting storage.
	if (!kvRes.ok) return defaults;

	await Promise.all([writeNavToLocal(defaults), safeKvSetNav(defaults)]);
	writeNavToLocalStorage(defaults);
	return defaults;
}

/**
 * Background / startup migration hook: promotes legacy IndexedDB `nav-groups` into `chrome.storage.local`
 * (and `chrome.storage.sync`) or self-heals missing stores without prematurely seeding factory defaults.
 */
export async function migrateNavStorage(): Promise<void> {
	await mutationChain;
	await resolveAndHealNav(false);
}

export async function loadNav(): Promise<NavGroup[]> {
	await mutationChain;
	if (!inFlightLoad) {
		inFlightLoad = resolveAndHealNav(true).finally(() => {
			inFlightLoad = undefined;
		});
	}
	return (await inFlightLoad) ?? defaultGroupsFor(getLocale());
}

async function persistAllNavLayers(groups: NavGroup[]): Promise<void> {
	await Promise.all([writeNavToLocal(groups), safeKvSetNav(groups)]);
	void syncNavMirrors(groups);
}

export async function saveNav(groups: NavGroup[]): Promise<void> {
	if (!isValidNavGroups(groups)) return;
	const run = mutationChain.then(() => persistAllNavLayers(groups));
	mutationChain = run.catch(() => {});
	await run;
}

/** Serialized read-modify-write helper so rapid or concurrent edits never drop changes. */
export async function updateNav(updater: (current: NavGroup[]) => NavGroup[]): Promise<NavGroup[]> {
	const run = mutationChain.then(async () => {
		const current = (await resolveAndHealNav(true)) ?? defaultGroupsFor(getLocale());
		const next = updater(current);
		if (!isValidNavGroups(next)) return current;
		await persistAllNavLayers(next);
		return next;
	});
	mutationChain = run.catch(() => {});
	return run;
}

export async function resetNavToLocale(locale: Locale = getLocale()): Promise<NavGroup[]> {
	const groups = defaultGroupsFor(locale);
	await saveNav(groups);
	return groups;
}

/**
 * Onboarding language toggle: switches default sites ONLY when the user has not customized navigation yet.
 */
export async function switchNavLocaleIfDefault(locale: Locale = getLocale()): Promise<NavGroup[]> {
	return updateNav((current) => (isFactoryDefaultNav(current) ? defaultGroupsFor(locale) : current));
}

/**
 * Regional defaults switcher in Settings: updates built-in preset sites for `locale` while preserving
 * all user-added/edited sites (including custom icons/titles) and user-created navigation groups.
 */
export async function applyLocaleNavDefaults(locale: Locale = getLocale()): Promise<NavGroup[]> {
	return updateNav((current) => {
		if (isFactoryDefaultNav(current)) return defaultGroupsFor(locale);

		const targetDefaults = defaultGroupsFor(locale);
		const claimedSlots = new Set<number>();
		const extraGroups: NavGroup[] = [];

		for (const g of current) {
			const slot = defaultGroupSlot(g.name);
			if (slot >= 0 && !claimedSlots.has(slot) && targetDefaults[slot]) {
				claimedSlots.add(slot);
				const customSites = g.sites.filter((s) => !isUnmodifiedFactorySite(s));
				if (customSites.length > 0) {
					const customByUrl = new Map(customSites.map((s) => [canonSiteUrl(s.url), s]));
					const replacedUrls = new Set<string>();
					const mergedSites = targetDefaults[slot].sites.map((preset) => {
						const key = canonSiteUrl(preset.url);
						const custom = customByUrl.get(key);
						if (!custom) return preset;
						replacedUrls.add(key);
						return custom;
					});
					for (const custom of customSites) {
						const key = canonSiteUrl(custom.url);
						if (!replacedUrls.has(key)) {
							replacedUrls.add(key);
							mergedSites.push(custom);
						}
					}
					targetDefaults[slot] = { ...targetDefaults[slot], id: g.id, sites: mergedSites };
				} else {
					targetDefaults[slot] = { ...targetDefaults[slot], id: g.id };
				}
			} else {
				extraGroups.push(g);
			}
		}

		return [...targetDefaults, ...extraGroups];
	});
}

/** Subscribe to navigation changes across tabs, background migrations, and backup restores. */
export function onNavChange(fn: () => void): () => void {
	const offKv = watchStores(["kv"], fn);
	const onStorage = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
		if (area === "local" && NAV_LOCAL_KEY in changes && changes[NAV_LOCAL_KEY]?.newValue !== undefined) fn();
	};
	chrome.storage.onChanged.addListener(onStorage);
	return () => {
		offKv();
		chrome.storage.onChanged.removeListener(onStorage);
	};
}

export async function topSites(limit = 20): Promise<NavSite[]> {
	const sites = await chrome.topSites.get();
	return sites.slice(0, limit).map((s) => ({ id: `top-${s.url}`, title: s.title || hostname(s.url), url: s.url }));
}

export function hostname(url: string): string {
	try {
		return new URL(url).hostname.replace(/^www\./, "");
	} catch {
		return url;
	}
}

/** Chrome's favicon cache for any page (needs the "favicon" permission). */
export function faviconUrl(pageUrl: string, size = 64): string {
	const u = new URL(chrome.runtime.getURL("/_favicon/"));
	u.searchParams.set("pageUrl", pageUrl);
	u.searchParams.set("size", String(size));
	return u.toString();
}

/** Accept "zhihu.com", "https://…"; returns a normalized https URL or undefined. */
export function normalizeUrl(input: string): string | undefined {
	const t = input.trim();
	if (!t) return undefined;
	try {
		return new URL(/^[a-z]+:\/\//i.test(t) ? t : `https://${t}`).toString();
	} catch {
		return undefined;
	}
}

const TILE_COLORS = ["#5b55f0", "#1772f6", "#0f9a94", "#2e963d", "#e6862d", "#e6162d", "#fb7299", "#8c5cf6", "#24292f", "#00a3c4"];

/** Stable tile colour for a site without a brand colour (hash of its hostname). */
export function siteColor(url: string): string {
	let h = 0;
	for (const ch of hostname(url)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
	return TILE_COLORS[h % TILE_COLORS.length];
}

/** Letter shown on the tile when the favicon is missing: first CJK character or first latin letter. */
export function siteLetter(title: string, url: string): string {
	const ch = [...(title.trim() || hostname(url))][0] ?? "?";
	return ch.toUpperCase();
}
