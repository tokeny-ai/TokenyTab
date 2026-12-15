import { useCallback, useEffect, useRef, useState } from "react";
import type { OptionalPermission } from "../shared/browser";
import {
	type CloudAuthState,
	type CloudSyncState,
	loadCloudAuth,
	loadCloudSyncState,
	onCloudAuthChange,
	onCloudSyncStateChange,
} from "../shared/cloudSync";
import { kvGet, kvSet, type StoreName, watchStores } from "../shared/db";
import { type FolderStatus, getFolderStatus } from "../shared/features/localfiles";
import { bi, getLocale, type Locale, onLocaleChange } from "../shared/i18n";
import { DEFAULT_SETTINGS, loadFocus, loadSettings, onFocusChange, onSettingsChange, type Settings } from "../shared/settings";
import type { FocusState } from "../shared/types";
import { loadUpdateStatus, onUpdateStatusChange, type UpdateStatus } from "../shared/update";

/** Whether an optional permission is granted; follows grants and revocations made anywhere (settings, the setup guide, a card). */
export function usePermission(permission: OptionalPermission | "topSites"): boolean | undefined {
	const [granted, setGranted] = useState<boolean>();
	useEffect(() => {
		const check = () => void chrome.permissions.contains({ permissions: [permission] }).then(setGranted);
		check();
		chrome.permissions.onAdded.addListener(check);
		chrome.permissions.onRemoved.addListener(check);
		return () => {
			chrome.permissions.onAdded.removeListener(check);
			chrome.permissions.onRemoved.removeListener(check);
		};
	}, [permission]);
	return granted;
}

/** The connected local folder and its access; refreshed when it changes and when the page regains focus. */
export function useLocalFolder(): FolderStatus | undefined {
	const [folder, setFolder] = useState<FolderStatus>();
	useEffect(() => {
		const load = () => void getFolderStatus().then(setFolder);
		load();
		const off = watchStores(["kv"], load);
		window.addEventListener("focus", load);
		return () => {
			off();
			window.removeEventListener("focus", load);
		};
	}, []);
	return folder;
}

export function useLocale(): Locale {
	const [locale, setLocale] = useState<Locale>(getLocale);
	useEffect(() => {
		setLocale(getLocale());
		return onLocaleChange(setLocale);
	}, []);
	return locale;
}

/** Reactive bilingual selector inside React components. */
export function useBi() {
	const locale = useLocale();
	return useCallback(<T = string,>(zh: T, en: T): T => bi(zh, en, locale), [locale]);
}

export function useSettings(): Settings {
	const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
	useEffect(() => {
		void loadSettings().then(setSettings);
		return onSettingsChange(setSettings);
	}, []);
	return settings;
}

export function useFocusState(): FocusState | undefined {
	const [focus, setFocus] = useState<FocusState>();
	useEffect(() => {
		void loadFocus().then(setFocus);
		return onFocusChange(setFocus);
	}, []);
	return focus;
}

export function useUpdateStatus(): UpdateStatus | undefined {
	const [status, setStatus] = useState<UpdateStatus>();
	useEffect(() => {
		void loadUpdateStatus().then(setStatus);
		return onUpdateStatusChange(setStatus);
	}, []);
	return status;
}

export function useCloudAuth(): CloudAuthState | null | undefined {
	const [auth, setAuth] = useState<CloudAuthState | null | undefined>(undefined);
	useEffect(() => {
		void loadCloudAuth().then(setAuth);
		return onCloudAuthChange(setAuth);
	}, []);
	return auth;
}

export function useCloudSyncState(): CloudSyncState | undefined {
	const [state, setState] = useState<CloudSyncState>();
	useEffect(() => {
		void loadCloudSyncState().then(setState);
		return onCloudSyncStateChange(setState);
	}, []);
	return state;
}

/** Load data and reload whenever one of the IndexedDB stores changes in any extension context, or `deps` change. */
export function useStoreQuery<T>(stores: StoreName[], load: () => Promise<T>, initial: T, deps: readonly unknown[] = []): T {
	const [value, setValue] = useState<T>(initial);
	const loadRef = useRef(load);
	loadRef.current = load;
	const storesRef = useRef(stores);
	storesRef.current = stores;
	const key = `${stores.join(",")}|${JSON.stringify(deps)}`;
	useEffect(() => {
		let alive = true;
		const refresh = () => void loadRef.current().then((v) => alive && setValue(v));
		refresh();
		const off = watchStores(storesRef.current, refresh);
		return () => {
			alive = false;
			off();
		};
	}, [key]);
	return value;
}

/**
 * One kv record as state: reloads when kv changes in any extension context; `set` updates locally and writes
 * through. `fallback` stands in until the record exists; `loaded` turns true after the first read. `set` also
 * takes an updater, applied to the latest value, so several updates before a re-render (quick clicks) all land.
 */
export function useKv<T>(key: string, fallback: T): [T, (next: T | ((prev: T) => T)) => void, boolean] {
	const [state, setState] = useState<{ value: T; loaded: boolean }>({ value: fallback, loaded: false });
	const fallbackRef = useRef(fallback);
	fallbackRef.current = fallback;
	const latest = useRef(state.value);
	const mirrorKey = key.startsWith("card:") ? `kv:${key}` : undefined;
	useEffect(() => {
		let alive = true;
		const load = () =>
			void (async () => {
				let v: T | undefined;
				let kvOk = true;
				try {
					v = await kvGet<T>(key);
				} catch {
					kvOk = false;
				}
				if (v === undefined && mirrorKey) {
					try {
						const stored = await chrome.storage.local.get(mirrorKey);
						const mirrored = stored[mirrorKey] as T | undefined;
						if (mirrored !== undefined) {
							v = mirrored;
							if (kvOk) void kvSet(key, mirrored).catch(() => {});
						}
					} catch {
						/* ignore storage read errors */
					}
				} else if (v !== undefined && mirrorKey) {
					void chrome.storage.local
						.get(mirrorKey)
						.then((stored) => {
							if (stored[mirrorKey] === undefined) {
								return chrome.storage.local.set({ [mirrorKey]: v });
							}
						})
						.catch(() => {});
				}
				if (!alive) return;
				latest.current = v ?? fallbackRef.current;
				setState({ value: latest.current, loaded: true });
			})();
		load();
		const off = watchStores(["kv"], load);
		const onStorage = mirrorKey
			? (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
					if (area === "local" && mirrorKey in changes) load();
				}
			: undefined;
		if (onStorage) chrome.storage.onChanged.addListener(onStorage);
		return () => {
			alive = false;
			off();
			if (onStorage) chrome.storage.onChanged.removeListener(onStorage);
		};
	}, [key, mirrorKey]);
	const set = useCallback(
		(next: T | ((prev: T) => T)) => {
			const value = typeof next === "function" ? (next as (prev: T) => T)(latest.current) : next;
			latest.current = value;
			setState({ value, loaded: true });
			void kvSet(key, value).catch(() => {});
			if (mirrorKey) void chrome.storage.local.set({ [mirrorKey]: value }).catch(() => {});
		},
		[key, mirrorKey],
	);
	return [state.value, set, state.loaded];
}

export interface AsyncAction {
	busy: boolean;
	error?: string;
	run: (fn: (signal: AbortSignal) => Promise<unknown>) => Promise<void>;
	clearError: () => void;
}

/** Busy/error state for a button-triggered async (usually AI) action; a new run aborts the previous one. */
export function useAsyncAction(): AsyncAction {
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string>();
	const controller = useRef<AbortController | undefined>(undefined);
	const run = useCallback(async (fn: (signal: AbortSignal) => Promise<unknown>) => {
		controller.current?.abort();
		const c = new AbortController();
		controller.current = c;
		setBusy(true);
		setError(undefined);
		try {
			await fn(c.signal);
		} catch (err) {
			if (!c.signal.aborted) setError((err as Error).message);
		} finally {
			if (controller.current === c) setBusy(false);
		}
	}, []);
	useEffect(() => () => controller.current?.abort(), []);
	return { busy, error, run, clearError: useCallback(() => setError(undefined), []) };
}
