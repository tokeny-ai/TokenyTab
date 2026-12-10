// 数据备份: everything TokenyTab keeps in this browser as one zip, and back. The zip holds
//   manifest.json            what this is, when and from which version, record counts
//   data/<store>.json        every IndexedDB record store (conversations, notes, tasks, board, siteTools, …)
//   data/kv.json             the IndexedDB kv entries as [key, value] pairs (nav groups, enabled tools, seed flags, caches)
//   data/storage.json        chrome.storage.local (settings, appearance)
//   data/localStorage.json   small UI preferences
//   files/<n>.<ext>          binary values (a custom wallpaper), referenced from the JSON as { "$blob": path, "type": mime }
// A restore replaces all of it in place; what a zip cannot carry (the local folder's permission handle, granted browser
// permissions) stays as it is.
import { strFromU8, strToU8, unzipSync, type Zippable, zipSync } from "fflate";
import { dumpStores, RECORD_STORES, replaceStores, type StoreDump } from "./db";
import { isValidNavGroups, NAV_KV_KEY, NAV_LOCAL_KEY, NAV_SEEDED_KEY, syncNavMirrors } from "./nav";
import type { Settings } from "./settings";

const FORMAT = "tokenytab-backup";
const FORMAT_VERSION = 1;
/** chrome.storage.local keys that are live state of this browser, not data: the running focus timer, the setup guide. */
const TRANSIENT_KEYS = new Set(["focus", "onboarding", "updateCheck"]);

export interface BackupManifest {
	format: typeof FORMAT;
	formatVersion: number;
	appVersion: string;
	exportedAt: number;
	/** API keys are in the settings (else a restore keeps the keys already on this computer). */
	secrets: boolean;
	/** Records per store, plus kv entries and files. */
	counts: Record<string, number>;
}

export interface ParsedBackup {
	manifest: BackupManifest;
	dump: StoreDump;
	storage: Record<string, unknown>;
	localStorage: Record<string, string>;
}

interface BlobRef {
	$blob: string;
	type: string;
}

const EXT: Record<string, string> = { "image/webp": "webp", "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/svg+xml": "svg", "image/avif": "avif" };

const isPlainObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && [Object.prototype, null].includes(Object.getPrototypeOf(v));

const isBlobRef = (v: unknown): v is BlobRef => isPlainObject(v) && typeof v.$blob === "string" && typeof v.type === "string" && Object.keys(v).length === 2;

/** Things that only mean something in this browser profile (a folder permission); dropped from backups, kept on restore. */
const isLocalHandle = (v: unknown): boolean => typeof FileSystemHandle !== "undefined" && v instanceof FileSystemHandle;

/** JSON-ready copy of `value`: blobs become file references (collected in `blobs`), local handles are dropped. */
function encode(value: unknown, blobs: Map<string, Blob>): unknown {
	if (value instanceof Blob) {
		const path = `files/${blobs.size + 1}.${EXT[value.type] ?? "bin"}`;
		blobs.set(path, value);
		return { $blob: path, type: value.type } satisfies BlobRef;
	}
	if (isLocalHandle(value)) return undefined;
	if (Array.isArray(value)) return value.map((v) => encode(v, blobs));
	if (isPlainObject(value)) {
		const out: Record<string, unknown> = {};
		for (const [k, v] of Object.entries(value)) {
			const e = encode(v, blobs);
			if (e !== undefined) out[k] = e;
		}
		return out;
	}
	return value;
}

function decode(value: unknown, files: Record<string, Uint8Array>): unknown {
	if (isBlobRef(value)) {
		const bytes = files[value.$blob];
		if (!bytes) throw new Error(`备份不完整：缺少 ${value.$blob}`);
		return new Blob([bytes as Uint8Array<ArrayBuffer>], { type: value.type });
	}
	if (Array.isArray(value)) return value.map((v) => decode(v, files));
	if (isPlainObject(value)) return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, decode(v, files)]));
	return value;
}

const json = (value: unknown) => strToU8(JSON.stringify(value, null, 2));

function withoutSecrets(settings: Settings): Settings {
	return {
		...settings,
		apiKeys: {},
		oauth: {},
		custom: settings.custom ? { ...settings.custom, apiKey: "" } : settings.custom,
		customChannels: Array.isArray(settings.customChannels) ? settings.customChannels.map((c) => ({ ...c, apiKey: "" })) : settings.customChannels,
	};
}

export function backupFileName(at = new Date()): string {
	const p = (n: number) => String(n).padStart(2, "0");
	return `tokenytab-backup-${at.getFullYear()}-${p(at.getMonth() + 1)}-${p(at.getDate())}-${p(at.getHours())}${p(at.getMinutes())}.zip`;
}

/** Everything TokenyTab stores, as a zip. Without `secrets` the API keys are left out of the settings. */
export async function exportBackup(secrets: boolean): Promise<{ zip: Blob; manifest: BackupManifest }> {
	const [dump, local] = await Promise.all([dumpStores(), chrome.storage.local.get(null)]);
	const storage = Object.fromEntries(Object.entries(local).filter(([k]) => !TRANSIENT_KEYS.has(k)));
	if (!secrets && storage.settings) storage.settings = withoutSecrets(storage.settings as Settings);

	const blobs = new Map<string, Blob>();
	const data: Zippable = {};
	const counts: Record<string, number> = {};
	for (const store of RECORD_STORES) {
		data[`${store}.json`] = json(encode(dump.records[store], blobs));
		counts[store] = dump.records[store].length;
	}
	const kv = dump.kv.map(([k, v]) => [k, encode(v, blobs)] as const).filter(([, v]) => v !== undefined);
	data["kv.json"] = json(kv);
	counts.kv = kv.length;
	data["storage.json"] = json(encode(storage, blobs));
	data["localStorage.json"] = json({ ...localStorage });

	const files: Zippable = {};
	// Images are compressed already: store them as they are.
	for (const [path, blob] of blobs) files[path.slice("files/".length)] = [new Uint8Array(await blob.arrayBuffer()), { level: 0 }];
	counts.files = blobs.size;

	const manifest: BackupManifest = { format: FORMAT, formatVersion: FORMAT_VERSION, appVersion: chrome.runtime.getManifest().version, exportedAt: Date.now(), secrets, counts };
	const bytes = zipSync({ "manifest.json": json(manifest), data, ...(blobs.size ? { files } : {}) }, { level: 6 });
	return { zip: new Blob([bytes as Uint8Array<ArrayBuffer>], { type: "application/zip" }), manifest };
}

/** Read and check a backup zip without changing anything; throws a readable error for anything that is not one. */
export async function readBackup(file: Blob): Promise<ParsedBackup> {
	let entries: Record<string, Uint8Array>;
	try {
		entries = unzipSync(new Uint8Array(await file.arrayBuffer()));
	} catch {
		throw new Error("无法读取：这不是有效的 zip 文件");
	}
	const read = (path: string): unknown => {
		const bytes = entries[path];
		if (!bytes) return undefined;
		try {
			return JSON.parse(strFromU8(bytes));
		} catch {
			throw new Error(`备份已损坏：${path} 不是有效的 JSON`);
		}
	};

	const manifest = read("manifest.json") as BackupManifest | undefined;
	if (!manifest || manifest.format !== FORMAT) throw new Error("这不是 TokenyTab 的备份文件");
	if (manifest.formatVersion > FORMAT_VERSION) throw new Error(`这个备份来自更新版本的 TokenyTab（${manifest.appVersion}），请先升级扩展再恢复`);

	const records = {} as StoreDump["records"];
	for (const store of RECORD_STORES) {
		const rows = decode(read(`data/${store}.json`) ?? [], entries);
		if (!Array.isArray(rows) || rows.some((r) => !isPlainObject(r) || typeof r.id !== "string")) throw new Error(`备份已损坏：data/${store}.json 的格式不对`);
		records[store] = rows;
	}
	const kv = decode(read("data/kv.json") ?? [], entries);
	if (!Array.isArray(kv) || kv.some((e) => !Array.isArray(e) || e.length !== 2 || typeof e[0] !== "string")) throw new Error("备份已损坏：data/kv.json 的格式不对");
	const storage = decode(read("data/storage.json") ?? {}, entries);
	const ls = read("data/localStorage.json") ?? {};
	if (!isPlainObject(storage) || !isPlainObject(ls)) throw new Error("备份已损坏：设置数据的格式不对");

	return {
		manifest,
		dump: { records, kv: kv as [string, unknown][] },
		storage: Object.fromEntries(Object.entries(storage).filter(([k]) => !TRANSIENT_KEYS.has(k))),
		localStorage: Object.fromEntries(Object.entries(ls).map(([k, v]) => [k, String(v)])),
	};
}

/**
 * Replace all of TokenyTab's data with the backup. The IndexedDB part applies in one transaction (all or nothing);
 * then settings and appearance. A backup without API keys keeps the keys already on this computer.
 */
export async function restoreBackup(backup: ParsedBackup): Promise<void> {
	await replaceStores(backup.dump, isLocalHandle);

	const current = await chrome.storage.local.get(null);
	const next = { ...backup.storage };
	// Keep durable chrome.storage.local mirrors aligned even when restoring backups exported by <= v0.6.19.
	for (const [k, v] of backup.dump.kv) {
		if (k === NAV_KV_KEY && isValidNavGroups(v)) {
			next[NAV_LOCAL_KEY] = v;
			next[NAV_SEEDED_KEY] = true;
		} else if (k.startsWith("card:") && v !== undefined && !(`kv:${k}` in next)) {
			next[`kv:${k}`] = v;
		}
	}
	if (!backup.manifest.secrets && isPlainObject(next.settings) && current.settings) {
		const own = current.settings as Settings;
		const restored = next.settings as unknown as Settings;
		const ownChannels = new Map((own.customChannels ?? []).map((c) => [c.id, c.apiKey]));
		next.settings = {
			...restored,
			apiKeys: own.apiKeys ?? {},
			oauth: own.oauth ?? {},
			custom: restored.custom ? { ...restored.custom, apiKey: own.custom?.apiKey ?? "" } : restored.custom,
			customChannels: Array.isArray(restored.customChannels)
				? restored.customChannels.map((c) => ({ ...c, apiKey: ownChannels.get(c.id) ?? (c.id === "custom" ? (own.custom?.apiKey ?? "") : "") }))
				: restored.customChannels,
		};
	}
	// Remove only what the backup does not set: a remove-then-set would flash default settings in open views.
	const stale = Object.keys(current).filter((k) => !TRANSIENT_KEYS.has(k) && !(k in next));
	if (stale.length) await chrome.storage.local.remove(stale);
	await chrome.storage.local.set(next);

	localStorage.clear();
	for (const [k, v] of Object.entries(backup.localStorage)) localStorage.setItem(k, v);
	if (isValidNavGroups(next[NAV_LOCAL_KEY])) {
		await syncNavMirrors(next[NAV_LOCAL_KEY]);
	}
}
