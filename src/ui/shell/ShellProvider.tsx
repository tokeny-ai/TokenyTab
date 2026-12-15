import { type ReactNode, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
	type Appearance,
	applyAppearance,
	applyUiScale,
	cacheCustomWallpaperPreview,
	clearCachedCustomWallpaper,
	DEFAULT_APPEARANCE,
	loadAppearance,
	measureLuma,
	onAppearanceChange,
	readCachedAppearance,
	readCachedCustomWallpaper,
	uiScaleFor,
} from "../../shared/appearance";
import { watchLocalMutationsForCloudSync } from "../../shared/cloudSync";
import { kvGet } from "../../shared/db";
import { installImageRefererRules } from "../../shared/imageReferers";
import { listSiteTools, loadEnabledTools } from "../../shared/sitetools/store";
import type { SiteTool } from "../../shared/sitetools/types";
import type { Canvas } from "../cards/context";
import { useLiveSceneId } from "../components/WeatherScene";
import { useStoreQuery } from "../hooks";
import type { Reference } from "../thread/session";
import { useThread } from "../thread/useThread";
import { type Screen, type Shell, ShellContext, type Surface, type ToastAction, type View } from "./context";

/** kv key of the user's uploaded wallpaper (a Blob). */
export const CUSTOM_WALLPAPER_KEY = "custom-wallpaper";

const TOAST_MS = 2200;
/** Long enough to reach for the toast's 撤销 button. */
const TOAST_ACTION_MS = 5000;

/** sessionStorage key: per tab, survives reloads and discards, gone when the tab closes. */
const SESSION_KEY = "tokenytab-session";

interface SessionState {
	conversationId: string;
	chat: boolean;
}

function readSession(): SessionState | undefined {
	try {
		const value = JSON.parse(sessionStorage.getItem(SESSION_KEY) ?? "null") as SessionState | null;
		return value?.conversationId ? value : undefined;
	} catch {
		return undefined;
	}
}

function writeSession(state: SessionState): void {
	try {
		sessionStorage.setItem(SESSION_KEY, JSON.stringify(state));
	} catch {
		/* storage disabled */
	}
}

const UNLOADED_BLOB = Symbol("unloaded-blob");

function useAppearance(surface: Surface): Appearance {
	const cachedBoot = useMemo(() => readCachedAppearance(), []);
	const cachedCustomUrl = useMemo(() => readCachedCustomWallpaper(), []);
	const [appearance, setAppearance] = useState<Appearance>(() => cachedBoot?.appearance ?? DEFAULT_APPEARANCE);
	const [appearanceReady, setAppearanceReady] = useState(() => !!cachedBoot);
	const customBlob = useStoreQuery<Blob | undefined | typeof UNLOADED_BLOB>(["kv"], () => kvGet<Blob>(CUSTOM_WALLPAPER_KEY), UNLOADED_BLOB);
	const [customLuma, setCustomLuma] = useState<number | undefined>(() => cachedBoot?.customLuma);
	const [customObjectUrl, setCustomObjectUrl] = useState<string>();
	// 实时天气 wallpaper: a new sky (and its light / dark tone) re-applies the appearance.
	const sceneId = useLiveSceneId();
	const [systemDark, setSystemDark] = useState(() => matchMedia("(prefers-color-scheme: dark)").matches);
	useEffect(() => {
		let alive = true;
		void loadAppearance().then((loaded) => {
			if (!alive) return;
			setAppearance(loaded);
			setAppearanceReady(true);
		});
		const off = onAppearanceChange((next) => {
			setAppearance(next);
			setAppearanceReady(true);
		});
		return () => {
			alive = false;
			off();
		};
	}, []);
	useEffect(() => {
		const mq = matchMedia("(prefers-color-scheme: dark)");
		const onChange = () => setSystemDark(mq.matches);
		mq.addEventListener("change", onChange);
		return () => mq.removeEventListener("change", onChange);
	}, []);
	// An uploaded wallpaper's brightness decides the 自动 theme; keep the cached preview active until the
	// full-res Blob URL finishes decoding so reloading never flashes a fallback background.
	useEffect(() => {
		if (customBlob === UNLOADED_BLOB) return;
		if (!customBlob) {
			clearCachedCustomWallpaper();
			setCustomLuma(undefined);
			setCustomObjectUrl(undefined);
			return;
		}
		let alive = true;
		const url = URL.createObjectURL(customBlob);
		const img = new Image();
		img.src = url;
		void img
			.decode()
			.catch(() => {})
			.finally(() => {
				if (alive) setCustomObjectUrl(url);
			});
		void measureLuma(customBlob).then(
			(luma) => alive && setCustomLuma(luma),
			() => alive && setCustomLuma(undefined),
		);
		void cacheCustomWallpaperPreview(customBlob);
		return () => {
			alive = false;
			URL.revokeObjectURL(url);
		};
	}, [customBlob]);
	const effectiveCustomUrl = customBlob === UNLOADED_BLOB ? cachedCustomUrl : (customObjectUrl ?? (customBlob ? cachedCustomUrl : undefined));
	useLayoutEffect(() => {
		if (!appearanceReady) return;
		applyAppearance(appearance, effectiveCustomUrl, customLuma);
	}, [appearanceReady, appearance, effectiveCustomUrl, customLuma, systemDark, sceneId]);
	// 自动缩放 (new tab only; the side panel is a narrow column at its native size).
	useLayoutEffect(() => {
		if (surface !== "newtab") return applyUiScale(1);
		let frame = 0;
		applyUiScale(uiScaleFor(appearance));
		const update = () => {
			cancelAnimationFrame(frame);
			frame = requestAnimationFrame(() => applyUiScale(uiScaleFor(appearance)));
		};
		window.addEventListener("resize", update);
		return () => {
			cancelAnimationFrame(frame);
			window.removeEventListener("resize", update);
		};
	}, [surface, appearance]);
	return appearance;
}

const NO_TOOLS = { all: [] as SiteTool[], on: new Set<string>() as ReadonlySet<string> };

/** Shared state for the new tab and the side panel: view routing, the conversation, tools, appearance. */
export function ShellProvider({ surface, initialView = "home", children }: { surface: Surface; initialView?: View; children: ReactNode }) {
	const [view, setView] = useState<View>(initialView);
	// The page under the overlays: tools, settings, tabs and focus open on top of it and close back to it.
	const [screen, setScreen] = useState<Screen>(initialView === "chat" ? "chat" : "home");
	const [page, setPage] = useState<0 | 1>(0);
	const [toastState, setToastState] = useState<{ text: string; action?: ToastAction }>();
	const [references, setReferences] = useState<Reference[]>([]);
	const [toolDraft, setToolDraft] = useState<SiteTool>();
	const toastTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
	const go = useCallback((next: View) => {
		setView(next);
		if (next === "chat") setScreen("chat");
		// Customizing and restyling work on the home page itself.
		else if (next === "home" || next === "customize" || next === "appearance") setScreen("home");
	}, []);
	const back = useCallback(() => setView(screen), [screen]);
	const thread = useThread(surface, { onReturn: () => go("chat") });
	const appearance = useAppearance(surface);
	const tools = useStoreQuery(["siteTools", "kv"], async () => ({ all: await listSiteTools(), on: await loadEnabledTools() }), NO_TOOLS);
	// Cover images in results need these header rules; the worker installs them too, but an extension reload can
	// wipe dynamic rules after the worker's startup call, so every page makes sure they exist.
	useEffect(() => void installImageRefererRules().catch(() => {}), []);

	const toast = useCallback((text: string, action?: ToastAction) => {
		setToastState({ text, action });
		clearTimeout(toastTimer.current);
		toastTimer.current = setTimeout(() => setToastState(undefined), action ? TOAST_ACTION_MS : TOAST_MS);
	}, []);
	const { send, postEvent } = thread;
	const ask = useCallback(
		(text: string, refs?: Reference[], options?: { fresh?: boolean }) => {
			go("chat");
			void send(text, refs, undefined, options);
		},
		[send, go],
	);

	const quote = useCallback((ref: Reference) => setReferences((rs) => (rs.some((r) => r.id === ref.id) ? rs : [...rs, ref])), []);

	const canvas = useCallback(
		(placement: Canvas["placement"]): Canvas => ({
			placement,
			send: (text, refs) => ask(text, refs, placement === "board" ? { fresh: true } : undefined),
			report: placement === "thread" ? postEvent : toast,
			quote,
			toast,
			go,
		}),
		[ask, postEvent, toast, quote, go],
	);

	const editTool = useCallback((draft?: SiteTool) => {
		setToolDraft(draft);
		setView("addtool");
	}, []);

	useEffect(() => {
		document.body.dataset.view = view;
	}, [view]);

	// Per tab, remember which conversation is open and whether the chat view is showing: a reload, a tab Chrome
	// discarded in the background, or a crash brings the user back to the same conversation.
	const [restored, setRestored] = useState(false);
	const { openConversation, conversationId } = thread;
	useEffect(() => {
		const saved = readSession();
		if (!saved) return setRestored(true);
		void openConversation(saved.conversationId)
			.then(() => {
				if (saved.chat) go("chat");
			})
			.finally(() => setRestored(true));
	}, [openConversation, go]);
	useEffect(() => {
		if (restored) writeSession({ conversationId, chat: screen === "chat" });
	}, [restored, conversationId, screen]);

	// Ensure local edits in New Tab / Side Panel immediately mark dirtyAt and schedule a debounced cloud push.
	useEffect(() => watchLocalMutationsForCloudSync(), []);

	// Escape closes the topmost overlay; components that handle Escape themselves call preventDefault. The
	// conversation is a page, not an overlay, so Escape never leaves it.
	useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			if (e.key !== "Escape" || e.defaultPrevented) return;
			setView((v) => (v === "addtool" ? "tools" : v === "chat" ? "chat" : screen));
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [screen]);

	const value = useMemo<Shell>(
		() => ({
			surface,
			view,
			go,
			screen,
			back,
			page,
			setPage,
			toast,
			thread,
			ask,
			references,
			setReferences,
			canvas,
			appearance,
			siteTools: tools.all,
			enabledToolIds: tools.on,
			toolDraft,
			editTool,
		}),
		[surface, view, go, screen, back, page, toast, thread, ask, references, canvas, appearance, tools, toolDraft, editTool],
	);

	return (
		<ShellContext.Provider value={value}>
			{children}
			<div className={`toast${toastState ? " show" : ""}`} role="status">
				{toastState?.text}
				{toastState?.action && (
					<button
						type="button"
						className="toast-act"
						onClick={() => {
							toastState.action?.run();
							clearTimeout(toastTimer.current);
							setToastState(undefined);
						}}
					>
						{toastState.action.label}
					</button>
				)}
			</div>
		</ShellContext.Provider>
	);
}
