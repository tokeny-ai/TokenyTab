import { type DBSchema, type IDBPDatabase, openDB } from "idb";
import type { SiteTool } from "./sitetools/types";
import type { BoardItem, Brief, Conversation, FocusSession, Note, Skill, Task, Widget, Workspace } from "./types";

interface TokenyDB extends DBSchema {
	notes: { key: string; value: Note; indexes: { createdAt: number } };
	tasks: { key: string; value: Task; indexes: { createdAt: number } };
	workspaces: { key: string; value: Workspace; indexes: { createdAt: number } };
	briefs: { key: string; value: Brief };
	widgets: { key: string; value: Widget };
	skills: { key: string; value: Skill };
	conversations: { key: string; value: Conversation; indexes: { updatedAt: number } };
	focusSessions: { key: string; value: FocusSession };
	/** Cards on the home board (navigation page when pinned, cards page otherwise). */
	board: { key: string; value: BoardItem };
	/** User-created website tools; built-in tools ship in code. */
	siteTools: { key: string; value: SiteTool };
	/** Misc values that are not JSON-serializable for chrome.storage (e.g. FileSystemDirectoryHandle, Blob). */
	kv: { key: string; value: unknown };
}

/** "kv" is notify-only: kvSet broadcasts it so views bound to kv-backed state refresh. */
export type StoreName =
	| "notes"
	| "tasks"
	| "workspaces"
	| "briefs"
	| "widgets"
	| "skills"
	| "conversations"
	| "focusSessions"
	| "board"
	| "siteTools"
	| "kv";
type RecordStore = Exclude<StoreName, "kv">;
/** Every record store (keyPath "id"); "kv" is keyed separately. */
export const RECORD_STORES: readonly RecordStore[] = ["notes", "tasks", "workspaces", "briefs", "widgets", "skills", "conversations", "focusSessions", "board", "siteTools"];
const ALL_STORES: StoreName[] = [...RECORD_STORES, "kv"];
type StoreValue<S extends RecordStore> = TokenyDB[S]["value"];

let dbPromise: Promise<IDBPDatabase<TokenyDB>> | undefined;

function db(): Promise<IDBPDatabase<TokenyDB>> {
	dbPromise ??= openDB<TokenyDB>("tokeny", 3, {
		upgrade(d, oldVersion) {
			if (oldVersion < 1) {
				d.createObjectStore("notes", { keyPath: "id" }).createIndex("createdAt", "createdAt");
				d.createObjectStore("tasks", { keyPath: "id" }).createIndex("createdAt", "createdAt");
				d.createObjectStore("workspaces", { keyPath: "id" }).createIndex("createdAt", "createdAt");
				d.createObjectStore("briefs", { keyPath: "id" });
				d.createObjectStore("widgets", { keyPath: "id" });
				d.createObjectStore("skills", { keyPath: "id" });
				d.createObjectStore("conversations", { keyPath: "id" }).createIndex("updatedAt", "updatedAt");
				d.createObjectStore("focusSessions", { keyPath: "id" });
				d.createObjectStore("kv");
			}
			if (oldVersion < 3) {
				// v2 had a "pins" store; the board replaces it.
				if ((d.objectStoreNames as DOMStringList).contains("pins")) d.deleteObjectStore("pins" as never);
				d.createObjectStore("board", { keyPath: "id" });
				d.createObjectStore("siteTools", { keyPath: "id" });
			}
		},
	});
	return dbPromise;
}

// Cross-context change notifications: newtab, side panel, offscreen document and service worker
// share the extension origin, so a BroadcastChannel reaches all of them.
const channel = new BroadcastChannel("tokeny-db");

function notify(store: StoreName): void {
	channel.postMessage(store);
}

function onStoreChange(stores: StoreName[], fn: () => void): () => void {
	const handler = (e: MessageEvent<StoreName>) => {
		if (stores.includes(e.data)) fn();
	};
	channel.addEventListener("message", handler);
	return () => channel.removeEventListener("message", handler);
}

export const newId = (): string => crypto.randomUUID();

export async function getAll<S extends RecordStore>(store: S): Promise<StoreValue<S>[]> {
	return (await db()).getAll(store) as Promise<StoreValue<S>[]>;
}

export async function get<S extends RecordStore>(store: S, id: string): Promise<StoreValue<S> | undefined> {
	return (await db()).get(store, id) as Promise<StoreValue<S> | undefined>;
}

export async function put<S extends RecordStore>(store: S, value: StoreValue<S>): Promise<void> {
	await (await db()).put(store, value as never);
	notify(store);
	// The writing context does not receive its own BroadcastChannel messages.
	localListeners.get(store)?.forEach((fn) => fn());
}

/** Put several records in one transaction with a single change notification. */
export async function putMany<S extends RecordStore>(store: S, values: StoreValue<S>[]): Promise<void> {
	const tx = (await db()).transaction(store, "readwrite");
	for (const value of values) void tx.store.put(value as never);
	await tx.done;
	notify(store);
	localListeners.get(store)?.forEach((fn) => fn());
}

export async function remove(store: RecordStore, id: string): Promise<void> {
	await (await db()).delete(store, id);
	notify(store);
	localListeners.get(store)?.forEach((fn) => fn());
}

export async function update<S extends RecordStore>(
	store: S,
	id: string,
	patch: (value: StoreValue<S>) => StoreValue<S>,
): Promise<StoreValue<S> | undefined> {
	const current = await get(store, id);
	if (!current) return undefined;
	const next = patch(current);
	await put(store, next);
	return next;
}

/** Newest-first records of a store that has a createdAt/updatedAt index. */
export async function latest<S extends "notes" | "tasks" | "workspaces" | "conversations">(
	store: S,
	limit = 50,
): Promise<StoreValue<S>[]> {
	const index = store === "conversations" ? "updatedAt" : "createdAt";
	const out: StoreValue<S>[] = [];
	let cursor = await (await db()).transaction(store).store.index(index as never).openCursor(null, "prev");
	while (cursor && out.length < limit) {
		out.push(cursor.value as StoreValue<S>);
		cursor = await cursor.continue();
	}
	return out;
}

export async function kvGet<T>(key: string): Promise<T | undefined> {
	return (await (await db()).get("kv", key)) as T | undefined;
}

export async function kvSet(key: string, value: unknown): Promise<void> {
	await (await db()).put("kv", value, key);
	notify("kv");
	localListeners.get("kv")?.forEach((fn) => fn());
}

/**
 * Write `values` once ever, guarded by the kv flag `flag`. The check, the read of the store's current records
 * (passed to `values`) and the writes share one readwrite transaction, which IndexedDB serializes across
 * contexts, so concurrent callers seed at most once.
 */
export async function seedOnce<S extends RecordStore>(flag: string, store: S, values: (existing: StoreValue<S>[]) => StoreValue<S>[]): Promise<void> {
	const tx = (await db()).transaction(["kv", store], "readwrite");
	if (await tx.objectStore("kv").get(flag)) return tx.done;
	const existing = (await tx.objectStore(store).getAll()) as StoreValue<S>[];
	void tx.objectStore("kv").put(true, flag);
	for (const value of values(existing)) void tx.objectStore(store).put(value as never);
	await tx.done;
	notify(store);
	localListeners.get(store)?.forEach((fn) => fn());
}

export interface StoreDump {
	records: Record<RecordStore, unknown[]>;
	kv: [string, unknown][];
}

/** Every record of every store and every kv entry with its key, read in one transaction (a consistent snapshot). */
export async function dumpStores(): Promise<StoreDump> {
	const tx = (await db()).transaction(ALL_STORES);
	const records = {} as StoreDump["records"];
	for (const store of RECORD_STORES) records[store] = await tx.objectStore(store).getAll();
	const kvStore = tx.objectStore("kv");
	const [keys, values] = await Promise.all([kvStore.getAllKeys(), kvStore.getAll()]);
	await tx.done;
	return { records, kv: keys.map((k, i) => [String(k), values[i]]) };
}

/**
 * Replace the contents of every store with `dump` in one transaction: it applies whole or not at all. kv entries for
 * which `keep` returns true stay (things a backup cannot carry, like the local folder handle). Every view is notified.
 */
export async function replaceStores(dump: StoreDump, keep: (value: unknown) => boolean): Promise<void> {
	const tx = (await db()).transaction(ALL_STORES, "readwrite");
	for (const store of RECORD_STORES) {
		const os = tx.objectStore(store);
		void os.clear();
		for (const value of dump.records[store] ?? []) void os.put(value as never);
	}
	const kvStore = tx.objectStore("kv");
	let cursor = await kvStore.openCursor();
	while (cursor) {
		if (!keep(cursor.value)) void cursor.delete();
		cursor = await cursor.continue();
	}
	for (const [key, value] of dump.kv) void kvStore.put(value, key);
	await tx.done;
	for (const store of ALL_STORES) {
		notify(store);
		localListeners.get(store)?.forEach((fn) => fn());
	}
}

const localListeners = new Map<StoreName, Set<() => void>>();

/** Subscribe to changes from this context and every other extension context. */
export function watchStores(stores: StoreName[], fn: () => void): () => void {
	for (const s of stores) {
		let set = localListeners.get(s);
		if (!set) localListeners.set(s, (set = new Set()));
		set.add(fn);
	}
	const off = onStoreChange(stores, fn);
	return () => {
		off();
		for (const s of stores) localListeners.get(s)?.delete(fn);
	};
}
