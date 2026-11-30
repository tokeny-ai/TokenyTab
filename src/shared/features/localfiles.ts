// Local folder via the File System Access API: one folder the user picked (an Obsidian vault, a documents folder).
// The AI searches and reads its text files, and files it generates can be saved into it. The directory handle lives
// in IndexedDB. Chrome grants read and edit access per session: after a browser restart, or the first time a file is
// saved, access is asked for again, which needs a click.
import { kvGet, kvSet } from "../db";
import { extractSnippet, rankBm25 } from "./bm25";

declare global {
	interface Window {
		showDirectoryPicker(options?: { id?: string; mode?: "read" | "readwrite" }): Promise<FileSystemDirectoryHandle>;
	}
	interface FileSystemHandle {
		queryPermission(descriptor?: { mode?: "read" | "readwrite" }): Promise<PermissionState>;
		requestPermission(descriptor?: { mode?: "read" | "readwrite" }): Promise<PermissionState>;
	}
}

const HANDLE_KEY = "notes-folder";
/** Text files search looks into (generated files included). */
const TEXT_FILE = /\.(md|markdown|txt|csv|tsv|html?|json)$/i;
const MAX_FILES = 3000;
const NO_FOLDER = "还没有连接本地文件夹：在设置 →「隐私与权限」中选择。";

export interface FolderStatus {
	name: string;
	/** Reading is allowed right now. */
	readable: boolean;
	/** Saving files is allowed right now. */
	writable: boolean;
}

const folderHandle = () => kvGet<FileSystemDirectoryHandle>(HANDLE_KEY);

export async function getFolderStatus(): Promise<FolderStatus | undefined> {
	const handle = await folderHandle();
	if (!handle) return undefined;
	const [read, write] = await Promise.all([handle.queryPermission({ mode: "read" }), handle.queryPermission({ mode: "readwrite" })]);
	return { name: handle.name, readable: read === "granted", writable: write === "granted" };
}

/** Must run from a click handler in an extension page. Asks for edit access too, so files can be saved there. */
export async function pickFolder(): Promise<FolderStatus> {
	const handle = await window.showDirectoryPicker({ id: "tokeny-notes", mode: "readwrite" });
	await kvSet(HANDLE_KEY, handle);
	return (await getFolderStatus()) ?? { name: handle.name, readable: true, writable: true };
}

/** Must run from a click handler in an extension page. */
export async function grantFolderAccess(mode: "read" | "readwrite" = "read"): Promise<boolean> {
	const handle = await folderHandle();
	if (!handle) throw new Error(NO_FOLDER);
	return (await handle.requestPermission({ mode })) === "granted";
}

async function readableRoot(): Promise<FileSystemDirectoryHandle> {
	const handle = await folderHandle();
	if (!handle) throw new Error(NO_FOLDER);
	if ((await handle.queryPermission({ mode: "read" })) !== "granted") {
		throw new Error(`本地文件夹「${handle.name}」需要重新授权：在设置或知识库里点击「重新授权」。`);
	}
	return handle;
}

async function* walk(dir: FileSystemDirectoryHandle, prefix: string): AsyncGenerator<{ path: string; handle: FileSystemFileHandle }> {
	for await (const entry of dir.values()) {
		if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
		const path = prefix ? `${prefix}/${entry.name}` : entry.name;
		if (entry.kind === "directory") yield* walk(entry as FileSystemDirectoryHandle, path);
		else if (TEXT_FILE.test(entry.name)) yield { path, handle: entry as FileSystemFileHandle };
	}
}

export interface LocalHit {
	path: string;
	score: number;
	snippet: string;
}

/** BM25 + CJK bigram hybrid search across the folder's text files; returns best files with dense matching snippets. */
export async function searchLocalFiles(query: string, limit = 8): Promise<LocalHit[]> {
	const root = await readableRoot();
	if (!query.trim()) return [];
	const docs: { item: { path: string; text: string }; recency: number; fields: { text: string; weight: number }[] }[] = [];
	let count = 0;
	for await (const { path, handle } of walk(root, "")) {
		if (++count > MAX_FILES) break;
		const file = await handle.getFile();
		if (file.size > 512_000) continue;
		const text = await file.text();
		docs.push({
			item: { path, text },
			recency: file.lastModified,
			fields: [
				{ text: path, weight: 3.0 },
				{ text, weight: 1.0 },
			],
		});
	}
	const hits = rankBm25(docs, query, limit);
	return hits.map((h) => ({
		path: h.item.path,
		score: Math.round(h.score * 100) / 100,
		snippet: extractSnippet(h.item.text, h.matchedTerms, 240),
	}));
}

export async function readLocalFile(path: string, maxChars = 20000): Promise<string> {
	let dir = await readableRoot();
	const parts = path.split("/").filter(Boolean);
	const name = parts.pop();
	if (!name) throw new Error("文件路径为空");
	for (const part of parts) dir = await dir.getDirectoryHandle(part);
	const file = await (await dir.getFileHandle(name)).getFile();
	return (await file.text()).slice(0, maxChars);
}

/** `name`, or "name (2).ext", "name (3).ext"… — the first that does not exist yet in `dir`. */
async function freeName(dir: FileSystemDirectoryHandle, name: string): Promise<string> {
	const dot = name.lastIndexOf(".");
	const [base, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ""];
	for (let n = 1; ; n++) {
		const candidate = n === 1 ? name : `${base} (${n})${ext}`;
		try {
			await dir.getFileHandle(candidate);
		} catch {
			return candidate;
		}
	}
}

/**
 * Save `blob` at the folder's top level under a name that is free (an existing file is never replaced). Without edit
 * access Chrome is asked for it, which only works from a click; `prompt: false` fails instead of asking.
 */
export async function saveToFolder(name: string, blob: Blob, options: { prompt?: boolean } = {}): Promise<{ folder: string; name: string }> {
	const handle = await folderHandle();
	if (!handle) throw new Error(NO_FOLDER);
	let access = await handle.queryPermission({ mode: "readwrite" });
	if (access !== "granted" && options.prompt !== false) access = await handle.requestPermission({ mode: "readwrite" });
	if (access !== "granted") throw new Error(`没有保存到「${handle.name}」的权限`);
	const saved = await freeName(handle, name);
	const writable = await (await handle.getFileHandle(saved, { create: true })).createWritable();
	await writable.write(blob);
	await writable.close();
	return { folder: handle.name, name: saved };
}
