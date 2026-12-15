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
import { setActiveLanguage } from "./i18n";
import { isValidNavGroups, NAV_KV_KEY, NAV_LOCAL_KEY, NAV_SEEDED_KEY, syncNavMirrors } from "./nav";
import type { Settings } from "./settings";

const FORMAT = "tokenytab-backup";
const FORMAT_VERSION = 1;
const MAX_ARCHIVE_COMPRESSED_BYTES = 120 * 1024 * 1024; // 120 MiB
const MAX_ARCHIVE_ENTRIES = 500;
const MAX_ARCHIVE_ENTRY_BYTES = 64 * 1024 * 1024; // 64 MiB per entry
const MAX_ARCHIVE_UNCOMPRESSED_BYTES = 150 * 1024 * 1024; // 150 MiB total uncompressed
const SAFE_ARCHIVE_PATH_RE = /^(?:manifest\.json|data\/[A-Za-z0-9_-]+\.json|files\/[A-Za-z0-9._-]+)$/;
/** chrome.storage.local keys that are live state of this browser, not data: the running focus timer, the setup guide. */
const TRANSIENT_KEYS = new Set(["focus", "onboarding", "updateCheck"]);
/** Device-local auth/sync/telemetry keys that must never be exported into backups or cloud snapshots, nor wiped on restore. */
const LOCAL_ONLY_KEYS = new Set(["tokenyCloudAuth", "tokenyCloudSync", "tokenyEcoAppsCache", "ai-telemetry"]);
const NON_BACKUP_KEYS = new Set([...TRANSIENT_KEYS, ...LOCAL_ONLY_KEYS]);

/** True when a chrome.storage.local key is transient or device-local and should not trigger cloud sync. */
export function isCloudIgnoredStorageKey(key: string): boolean {
	return NON_BACKUP_KEYS.has(key);
}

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

function canonicalize(value: unknown): unknown {
	if (Array.isArray(value)) return value.map(canonicalize);
	if (isPlainObject(value)) {
		const out: Record<string, unknown> = {};
		for (const k of Object.keys(value).sort()) {
			const v = canonicalize(value[k]);
			if (v !== undefined) out[k] = v;
		}
		return out;
	}
	return value;
}

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
	const copy = new Uint8Array(bytes.byteLength);
	copy.set(bytes);
	const digest = await crypto.subtle.digest("SHA-256", copy);
	return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

// Standard RFC 1321 MD5 returning base64 for Aliyun OSS Content-MD5 end-to-end upload verification.
const MD5_S = [
	7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 6, 10, 15, 21,
	6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
];
const MD5_K = Uint32Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 0x100000000) >>> 0);

export function md5Base64(input: Uint8Array): string {
	const bitLen = input.length * 8;
	const padLen = ((56 - ((input.length + 1) % 64)) + 64) % 64;
	const msg = new Uint8Array(input.length + 1 + padLen + 8);
	msg.set(input);
	msg[input.length] = 0x80;
	const view = new DataView(msg.buffer);
	view.setUint32(msg.length - 8, bitLen >>> 0, true);
	view.setUint32(msg.length - 4, Math.floor(bitLen / 0x100000000) >>> 0, true);

	let a0 = 0x67452301;
	let b0 = 0xefcdab89;
	let c0 = 0x98badcfe;
	let d0 = 0x10325476;
	const M = new Uint32Array(16);

	for (let off = 0; off < msg.length; off += 64) {
		for (let j = 0; j < 16; j++) M[j] = view.getUint32(off + j * 4, true);
		let A = a0;
		let B = b0;
		let C = c0;
		let D = d0;
		for (let i = 0; i < 64; i++) {
			let f = 0;
			let g = 0;
			if (i < 16) {
				f = (B & C) | (~B & D);
				g = i;
			} else if (i < 32) {
				f = (D & B) | (~D & C);
				g = (5 * i + 1) % 16;
			} else if (i < 48) {
				f = B ^ C ^ D;
				g = (3 * i + 5) % 16;
			} else {
				f = C ^ (B | ~D);
				g = (7 * i) % 16;
			}
			const tmp = D;
			D = C;
			C = B;
			const sum = (A + f + MD5_K[i] + M[g]) >>> 0;
			const rot = ((sum << MD5_S[i]) | (sum >>> (32 - MD5_S[i]))) >>> 0;
			B = (B + rot) >>> 0;
			A = tmp;
		}
		a0 = (a0 + A) >>> 0;
		b0 = (b0 + B) >>> 0;
		c0 = (c0 + C) >>> 0;
		d0 = (d0 + D) >>> 0;
	}

	const out = new Uint8Array(16);
	const outView = new DataView(out.buffer);
	outView.setUint32(0, a0, true);
	outView.setUint32(4, b0, true);
	outView.setUint32(8, c0, true);
	outView.setUint32(12, d0, true);
	let bin = "";
	for (const b of out) bin += String.fromCharCode(b);
	return btoa(bin);
}

function withoutSecrets(settings: Settings): Settings {
	return {
		...settings,
		apiKeys: {},
		oauth: {},
		custom: settings.custom ? { ...settings.custom, apiKey: "" } : settings.custom,
		customChannels: Array.isArray(settings.customChannels) ? settings.customChannels.map((c) => ({ ...c, apiKey: "" })) : settings.customChannels,
	};
}

/** Strips API keys, OAuth tokens, AND personal form-fill PII (`formProfile`) for cloud sync snapshots. */
function withoutCloudSecrets(settings: Settings): Settings {
	return {
		...withoutSecrets(settings),
		formProfile: "",
	};
}

export function backupFileName(at = new Date()): string {
	const p = (n: number) => String(n).padStart(2, "0");
	return `tokenytab-backup-${at.getFullYear()}-${p(at.getMonth() + 1)}-${p(at.getDate())}-${p(at.getHours())}${p(at.getMinutes())}.zip`;
}

export interface CloudSnapshotPayload {
	zip: Blob;
	manifest: BackupManifest;
	/** Deterministic SHA-256 over canonical data & binary files (excluding exportedAt and boot caches). */
	contentHash: string;
	/** SHA-256 hex digest of the compressed zip archive. */
	sha256: string;
	/** RFC 1321 Base64 MD5 digest of the compressed zip archive (for Aliyun OSS Content-MD5 verification). */
	contentMd5: string;
	sizeBytes: number;
}

/** Everything TokenyTab stores, as a zip. Without `secrets` the API keys & OAuth tokens are left out of settings. */
export async function exportBackup(secrets: boolean): Promise<{ zip: Blob; manifest: BackupManifest }> {
	const [dump, local] = await Promise.all([dumpStores(), chrome.storage.local.get(null)]);
	const storage = Object.fromEntries(Object.entries(local).filter(([k]) => !NON_BACKUP_KEYS.has(k)));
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
	data["localStorage.json"] = json(typeof localStorage !== "undefined" ? { ...localStorage } : {});

	const files: Zippable = {};
	// Images are compressed already: store them as they are.
	for (const [path, blob] of blobs) files[path.slice("files/".length)] = [new Uint8Array(await blob.arrayBuffer()), { level: 0 }];
	counts.files = blobs.size;

	const manifest: BackupManifest = { format: FORMAT, formatVersion: FORMAT_VERSION, appVersion: chrome.runtime.getManifest().version, exportedAt: Date.now(), secrets, counts };
	const bytes = zipSync({ "manifest.json": json(manifest), data, ...(blobs.size ? { files } : {}) }, { level: 6 });
	return { zip: new Blob([bytes as Uint8Array<ArrayBuffer>], { type: "application/zip" }), manifest };
}

/**
 * Deterministic, service-worker-safe cloud sync archive.
 * Strictly strips ALL local API keys and OAuth credentials (secrets is always false) and excludes device-local auth/sync state.
 */
export async function exportCloudSnapshot(): Promise<CloudSnapshotPayload> {
	const [dump, local] = await Promise.all([dumpStores(), chrome.storage.local.get(null)]);
	const storage: Record<string, unknown> = {};
	for (const k of Object.keys(local).sort()) {
		if (!NON_BACKUP_KEYS.has(k)) storage[k] = local[k];
	}
	if (isPlainObject(storage.settings)) {
		storage.settings = withoutCloudSecrets(storage.settings as unknown as Settings);
	}

	const blobs = new Map<string, Blob>();
	const data: Zippable = {};
	const counts: Record<string, number> = {};
	const hashParts: Uint8Array[] = [];
	const pushHashPart = (label: string, payload: Uint8Array) => {
		const header = strToU8(`${label}:${payload.byteLength}\n`);
		hashParts.push(header, payload);
	};

	for (const store of RECORD_STORES) {
		const sortedRows = [...dump.records[store]].sort((a, b) => {
			const aid = isPlainObject(a) && typeof a.id === "string" ? a.id : "";
			const bid = isPlainObject(b) && typeof b.id === "string" ? b.id : "";
			return aid < bid ? -1 : aid > bid ? 1 : 0;
		});
		const encoded = json(canonicalize(encode(sortedRows, blobs)));
		data[`${store}.json`] = encoded;
		counts[store] = sortedRows.length;
		pushHashPart(`data/${store}.json`, encoded);
	}

	const sortedKv = [...dump.kv].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
	const kv = sortedKv.map(([k, v]) => [k, canonicalize(encode(v, blobs))] as const).filter(([, v]) => v !== undefined);
	const kvBytes = json(kv);
	data["kv.json"] = kvBytes;
	counts.kv = kv.length;
	pushHashPart("data/kv.json", kvBytes);

	const storageBytes = json(canonicalize(encode(storage, blobs)));
	data["storage.json"] = storageBytes;
	pushHashPart("data/storage.json", storageBytes);

	// Omit browser-local boot caches so Service Worker and New Tab produce identical deterministic snapshots.
	data["localStorage.json"] = json({});

	const files: Zippable = {};
	for (const [path, blob] of blobs) {
		const raw = new Uint8Array(await blob.arrayBuffer());
		files[path.slice("files/".length)] = [raw, { level: 0 }];
		pushHashPart(path, raw);
	}
	counts.files = blobs.size;

	let totalHashBytes = 0;
	for (const p of hashParts) totalHashBytes += p.byteLength;
	const combined = new Uint8Array(totalHashBytes);
	let offset = 0;
	for (const p of hashParts) {
		combined.set(p, offset);
		offset += p.byteLength;
	}
	const contentHash = await sha256Hex(combined);

	const manifest: BackupManifest = {
		format: FORMAT,
		formatVersion: FORMAT_VERSION,
		appVersion: chrome.runtime.getManifest().version,
		exportedAt: Date.now(),
		secrets: false,
		counts,
	};
	const bytes = zipSync({ "manifest.json": json(manifest), data, ...(blobs.size ? { files } : {}) }, { level: 6 });
	const [sha256, contentMd5] = await Promise.all([sha256Hex(bytes), Promise.resolve(md5Base64(bytes))]);
	return {
		zip: new Blob([bytes as Uint8Array<ArrayBuffer>], { type: "application/zip" }),
		manifest,
		contentHash,
		sha256,
		contentMd5,
		sizeBytes: bytes.byteLength,
	};
}

/** Read and check a backup zip without changing anything; throws a readable error for anything that is not one. */
export async function readBackup(file: Blob): Promise<ParsedBackup> {
	if (file.size > MAX_ARCHIVE_COMPRESSED_BYTES) {
		throw new Error("备份文件体积过大，已中止读取");
	}
	let entries: Record<string, Uint8Array>;
	let guardError: string | undefined;
	let entryCount = 0;
	let declaredTotal = 0;
	try {
		entries = unzipSync(new Uint8Array(await file.arrayBuffer()), {
			filter(info) {
				if (guardError) return false;
				if (!SAFE_ARCHIVE_PATH_RE.test(info.name) || info.name.includes("..")) {
					return false;
				}
				entryCount += 1;
				if (entryCount > MAX_ARCHIVE_ENTRIES) {
					guardError = "备份包含过多文件条目，已中止解压";
					return false;
				}
				if (info.originalSize < 0 || info.originalSize > MAX_ARCHIVE_ENTRY_BYTES) {
					guardError = "备份内存在超出安全限制的超大文件，已中止解压";
					return false;
				}
				declaredTotal += info.originalSize;
				if (declaredTotal > MAX_ARCHIVE_UNCOMPRESSED_BYTES) {
					guardError = "备份解压体积超出安全限制，已中止解压";
					return false;
				}
				return true;
			},
		});
	} catch {
		throw new Error("无法读取：这不是有效的 zip 文件");
	}
	if (guardError) throw new Error(guardError);
	let actualTotal = 0;
	for (const bytes of Object.values(entries)) {
		actualTotal += bytes.byteLength;
		if (actualTotal > MAX_ARCHIVE_UNCOMPRESSED_BYTES) {
			throw new Error("备份解压体积超出安全限制，已中止解压");
		}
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
		storage: Object.fromEntries(Object.entries(storage).filter(([k]) => !NON_BACKUP_KEYS.has(k))),
		localStorage: Object.fromEntries(Object.entries(ls).map(([k, v]) => [k, String(v)])),
	};
}

/**
 * Replace all of TokenyTab's data with the backup. The IndexedDB part applies in one transaction (all or nothing);
 * then settings and appearance. A backup without API keys keeps the keys already on this computer.
 */
export async function restoreBackup(backup: ParsedBackup, options?: { preserveFormProfile?: boolean }): Promise<void> {
	await replaceStores(backup.dump, isLocalHandle);

	const current = await chrome.storage.local.get(null);
	const next = Object.fromEntries(Object.entries(backup.storage).filter(([k]) => !NON_BACKUP_KEYS.has(k)));
	// Keep durable chrome.storage.local mirrors aligned even when restoring backups exported by <= v0.6.19.
	for (const [k, v] of backup.dump.kv) {
		if (k === NAV_KV_KEY && isValidNavGroups(v)) {
			next[NAV_LOCAL_KEY] = v;
			next[NAV_SEEDED_KEY] = true;
		} else if (k.startsWith("card:") && v !== undefined && !(`kv:${k}` in next)) {
			next[`kv:${k}`] = v;
		}
	}
	if (!backup.manifest.secrets && current.settings) {
		const own = current.settings as Settings;
		if (isPlainObject(next.settings)) {
			const restored = next.settings as unknown as Settings;
			const ownChannels = new Map((own.customChannels ?? []).map((c) => [c.id, c.apiKey]));
			next.settings = {
				...restored,
				apiKeys: own.apiKeys ?? {},
				oauth: own.oauth ?? {},
				...(options?.preserveFormProfile ? { formProfile: own.formProfile ?? "" } : {}),
				custom: restored.custom ? { ...restored.custom, apiKey: own.custom?.apiKey ?? "" } : restored.custom,
				customChannels: Array.isArray(restored.customChannels)
					? restored.customChannels.map((c) => ({ ...c, apiKey: ownChannels.get(c.id) ?? (c.id === "custom" ? (own.custom?.apiKey ?? "") : "") }))
					: restored.customChannels,
			};
		} else {
			next.settings = own;
		}
	}
	// Remove only what the backup does not set: a remove-then-set would flash default settings in open views.
	const stale = Object.keys(current).filter((k) => !NON_BACKUP_KEYS.has(k) && !(k in next));
	if (stale.length) await chrome.storage.local.remove(stale);
	await chrome.storage.local.set(next);

	if (typeof localStorage !== "undefined") {
		localStorage.clear();
		for (const [k, v] of Object.entries(backup.localStorage)) localStorage.setItem(k, v);
	}
	if (isPlainObject(next.settings)) {
		setActiveLanguage((next.settings as Partial<Settings>).language);
	}
	if (isValidNavGroups(next[NAV_LOCAL_KEY])) {
		await syncNavMirrors(next[NAV_LOCAL_KEY]);
	}
}

/**
 * Restore a cloud sync zip snapshot while strictly enforcing that local API keys, OAuth credentials,
 * personal form-fill profile (`formProfile`), Tokeny cloud session tokens, and local folder handles are never overwritten.
 */
export async function restoreCloudSnapshot(file: Blob): Promise<BackupManifest> {
	const parsed = await readBackup(file);
	parsed.manifest = { ...parsed.manifest, secrets: false };
	if (isPlainObject(parsed.storage.settings)) {
		parsed.storage.settings = withoutCloudSecrets(parsed.storage.settings as unknown as Settings);
	}
	await restoreBackup(parsed, { preserveFormProfile: true });
	return parsed.manifest;
}
