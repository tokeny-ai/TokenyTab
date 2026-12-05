// Runtime hook for RichCardSpec v3 widgets: manages persistent card state (with optional dailyReset),
// 7 data sources (weather / siteTool / clock / local / json+sparkline / feed / context-aware ai),
// instant kv cache hydration, and safe declarative action dispatch.
import { useCallback, useEffect, useRef, useState } from "react";
import { completeJSON, completeText } from "../../shared/ai/complete";
import { hostOf } from "../../shared/browser";
import {
	type CardAction,
	type CardCheckItem,
	type CardEvalContext,
	type CardHabitItem,
	type CardSource,
	formatDayLabel,
	getByPath,
	type RichCardSpec,
	resolveText,
} from "../../shared/cardDsl";
import { getAll, kvGet, kvSet, newId, watchStores } from "../../shared/db";
import { fetchFeed } from "../../shared/features/brief";
import { describeWeather, getWeather } from "../../shared/features/weather";
import { bi, isEn } from "../../shared/i18n";
import { loadFocus, loadSettings, today } from "../../shared/settings";
import { runSiteTool } from "../../shared/sitetools/run";
import { listSiteTools } from "../../shared/sitetools/store";
import { copyText } from "../shell/ContextMenu";
import { useCanvas } from "./context";

type SeriesStore = Record<string, { at: number; v: number }[]>;
const SERIES_MAX_POINTS = 30;
const BLOCKED_SITE_BUILTINS = new Set(["ai-chat", "ai-gen", "photopea", "iloveimg", "image-convert", "sandbox-js"]);

interface PersistedState {
	day: string;
	values: Record<string, unknown>;
}

interface CachedPayload {
	at: number;
	value: unknown;
}

function shortHash(input: string): string {
	let h = 2166136261;
	for (let i = 0; i < input.length; i++) {
		h ^= input.charCodeAt(i);
		h = Math.imul(h, 16777619);
	}
	return (h >>> 0).toString(36);
}

/** Track only `state.*` bindings actually interpolated inside source parameters so unrelated UI clicks never re-fetch. */
function computeSourceInputSig(sources: CardSource[], state: Record<string, unknown>): string {
	const evalCtx: CardEvalContext = { state, data: {}, series: {}, tier: "lg" };
	return JSON.stringify(
		sources.map((s) => {
			if (s.kind === "weather") return [s.id, s.city ? resolveText(s.city, evalCtx) : ""];
			if (s.kind === "json" || s.kind === "feed") return [s.id, s.url.includes("{{") ? resolveText(s.url, evalCtx) : s.url];
			if (s.kind === "siteTool") {
				const args = Object.fromEntries(
					Object.entries(s.args ?? {}).map(([k, v]) => [k, typeof v === "string" ? resolveText(v, evalCtx) : v]),
				);
				return [s.id, s.toolId, args];
			}
			if (s.kind === "ai") {
				// Re-scope AI cache when `{{state.*}}` placeholders inside the prompt change, while ignoring `{{data.*}}` jitter.
				const stateOnly = s.prompt.replace(/\{\{\s*state\.([^}]+)\}\}/g, (_m, expr: string) => resolveText(`{{state.${expr}}}`, evalCtx));
				return [s.id, stateOnly];
			}
			return s.id;
		}),
	);
}

const WEEKDAYS_ZH = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
const WEEKDAYS_EN = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const TZ_CITY_ZH: Record<string, string> = {
	"Asia/Shanghai": "上海",
	"Asia/Chongqing": "重庆",
	"Asia/Hong_Kong": "香港",
	"Asia/Taipei": "台北",
	"Asia/Tokyo": "东京",
	"Asia/Seoul": "首尔",
	"Asia/Singapore": "新加坡",
	"Asia/Bangkok": "曼谷",
	"Asia/Dubai": "迪拜",
	"Asia/Kolkata": "新德里",
	"Europe/London": "伦敦",
	"Europe/Paris": "巴黎",
	"Europe/Berlin": "柏林",
	"Europe/Zurich": "苏黎世",
	"Europe/Amsterdam": "阿姆斯特丹",
	"Europe/Moscow": "莫斯科",
	"America/New_York": "纽约",
	"America/Los_Angeles": "洛杉矶",
	"America/Chicago": "芝加哥",
	"America/Toronto": "多伦多",
	"America/Vancouver": "温哥华",
	"America/San_Francisco": "旧金山",
	"America/Sao_Paulo": "圣保罗",
	"Australia/Sydney": "悉尼",
	"Australia/Melbourne": "墨尔本",
	"Pacific/Auckland": "奥克兰",
};

function clockCityName(tz: string): string {
	if (isEn()) return tz.split("/").at(-1)?.replaceAll("_", " ") ?? tz;
	return TZ_CITY_ZH[tz] ?? tz.split("/").at(-1)?.replaceAll("_", " ") ?? tz;
}

/** Rich computed time snapshot so AI cards can replicate 摸鱼日历 / 世界时钟 / 进度条 natively. */
export function buildClockSnapshot(nowMs: number, source: Extract<CardSource, { kind: "clock" }>): Record<string, unknown> {
	const d = new Date(nowMs);
	const en = isEn();
	const hh = String(d.getHours()).padStart(2, "0");
	const mm = String(d.getMinutes()).padStart(2, "0");
	const ss = String(d.getSeconds()).padStart(2, "0");
	const y = d.getFullYear();
	const m = d.getMonth();
	const day = d.getDate();
	const dow = d.getDay();

	const startOfDay = new Date(y, m, day).getTime();
	const dayProgress = Math.min(100, Math.max(0, Math.round(((nowMs - startOfDay) / 86400_000) * 100)));

	// Workday 09:00 -> offWorkHour (default 18:00)
	const offHour = Math.max(10, Math.min(23, source.offWorkHour ?? 18));
	const workStart = new Date(y, m, day, 9, 0, 0).getTime();
	const workEnd = new Date(y, m, day, offHour, 0, 0).getTime();
	const isWeekend = dow === 0 || dow === 6;
	let offWorkText = en ? "Happy Weekend" : "周末愉快";
	let offWorkMinutes = 0;
	let workProgress = 100;
	if (!isWeekend) {
		if (nowMs < workStart) {
			const mins = Math.ceil((workStart - nowMs) / 60_000);
			offWorkText = en ? `Starts in ${Math.floor(mins / 60)}h ${mins % 60}m` : `距上班 ${Math.floor(mins / 60)}时${mins % 60}分`;
			workProgress = 0;
		} else if (nowMs < workEnd) {
			offWorkMinutes = Math.ceil((workEnd - nowMs) / 60_000);
			const h = Math.floor(offWorkMinutes / 60);
			const r = offWorkMinutes % 60;
			offWorkText = en ? (h > 0 ? `${h}h ${r}m` : `${r}m`) : h > 0 ? `${h}小时${r}分` : `${r}分钟`;
			workProgress = Math.min(100, Math.max(0, Math.round(((nowMs - workStart) / (workEnd - workStart)) * 100)));
		} else {
			offWorkText = en ? "Off work" : "已下班";
			workProgress = 100;
		}
	}

	const weekendDays = isWeekend ? 0 : 6 - dow;

	// Payday countdown (default 15th of month)
	const payday = Math.max(1, Math.min(31, source.payday ?? 15));
	let nextPay = new Date(y, m, Math.min(payday, new Date(y, m + 1, 0).getDate()));
	if (nextPay.getTime() < startOfDay) {
		nextPay = new Date(y, m + 1, Math.min(payday, new Date(y, m + 2, 0).getDate()));
	}
	const paydayDays = Math.max(0, Math.round((nextPay.getTime() - startOfDay) / 86400_000));

	const daysInMonth = new Date(y, m + 1, 0).getDate();
	const monthProgress = Math.round((day / daysInMonth) * 100);
	const startOfYear = new Date(y, 0, 1).getTime();
	const endOfYear = new Date(y + 1, 0, 1).getTime();
	const yearProgress = Math.round(((nowMs - startOfYear) / (endOfYear - startOfYear)) * 100);

	const rawZones = (source as Extract<CardSource, { kind: "clock" }> & { zones?: Array<string | { city?: string; label?: string; tz: string }> }).zones ?? source.timezones ?? ["Asia/Shanghai", "America/New_York", "Europe/London", "Asia/Tokyo"];
	const zones = rawZones.map((entry) => {
		const tz = typeof entry === "string" ? entry : entry.tz;
		const city = (typeof entry === "string" ? undefined : entry.city ?? entry.label) ?? clockCityName(tz);
		try {
			const loc = en ? "en-US" : "zh-CN";
			const time = new Intl.DateTimeFormat(loc, { timeZone: tz, hour: "2-digit", minute: "2-digit", hour12: false }).format(d);
			const zDate = new Intl.DateTimeFormat(loc, { timeZone: tz, month: en ? "short" : "numeric", day: "numeric", weekday: "short" }).format(d);
			const hourNum = Number(new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", hour12: false }).format(d));
			const isDay = hourNum >= 6 && hourNum < 19;
			return { tz, city, time, date: zDate, isDay, badge: isDay ? (en ? "Day" : "白天") : en ? "Night" : "夜晚" };
		} catch {
			return { tz, city, time: "--:--", date: "", isDay: true, badge: en ? "Invalid TZ" : "无效时区" };
		}
	});
	const wd = (en ? WEEKDAYS_EN : WEEKDAYS_ZH)[dow];

	return {
		time: `${hh}:${mm}`,
		seconds: `${hh}:${mm}:${ss}`,
		date: `${y}-${String(m + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
		cnDate: en ? d.toLocaleDateString("en-US", { month: "short", day: "numeric", weekday: "short" }) : `${m + 1}月${day}日 ${wd}`,
		weekday: wd,
		hour: d.getHours(),
		minute: d.getMinutes(),
		dayProgress,
		workProgress,
		offWorkText,
		offWorkMinutes,
		weekendDays,
		paydayDays,
		monthProgress,
		yearProgress,
		zones,
	};
}

async function buildLocalSnapshot(): Promise<Record<string, unknown>> {
	const [allTasks, sessions, notes, focus] = await Promise.all([
		getAll("tasks").catch(() => []),
		getAll("focusSessions").catch(() => []),
		getAll("notes").catch(() => []),
		loadFocus().catch(() => ({ active: false, goal: "", startedAt: 0, endsAt: 0, interruptions: 0, visits: {} })),
	]);
	const todayStr = today();
	const todayTasks = allTasks.filter((t) => !t.due || t.due <= todayStr);
	const todayDone = todayTasks.filter((t) => t.done).length;
	const todayOpen = todayTasks.filter((t) => !t.done).length;
	const todayTotal = todayTasks.length;
	const todayPct = todayTotal > 0 ? Math.round((todayDone / todayTotal) * 100) : 0;
	const openTasks = allTasks.filter((t) => !t.done);
	const top = openTasks.slice(0, 6).map((t) => ({
		title: t.title,
		sub: t.due ? `截止 ${t.due}` : "待办",
		badge: t.priority === 1 ? "高优" : t.priority === 2 ? "中" : undefined,
	}));

	const dayStart = new Date(`${todayStr}T00:00:00`).getTime();
	const todaySessions = sessions.filter((s) => s.startedAt >= dayStart);
	const minutesToday = todaySessions.reduce((acc, s) => acc + Math.max(0, Math.round(((s.endedAt ?? Date.now()) - s.startedAt) / 60_000)), 0);

	let tabCount = 0;
	try {
		if (typeof chrome !== "undefined" && chrome.tabs?.query) {
			tabCount = (await chrome.tabs.query({})).length;
		}
	} catch {
		/* non-extension test context */
	}

	return {
		tasks: {
			todayTotal,
			todayDone,
			todayOpen,
			todayPct,
			total: todayTotal,
			done: todayDone,
			open: todayOpen,
			pct: todayPct,
			openTotal: openTasks.length,
			top,
		},
		focus: {
			active: !!focus.active,
			goal: focus.goal || "",
			minutesToday,
			todayMinutes: minutesToday,
			sessionsToday: todaySessions.length,
		},
		notes: { total: notes.length, recent: notes.slice(-5).reverse().map((n) => ({ title: n.title, url: n.url })) },
		tabs: { count: tabCount },
	};
}

export interface RichCardRuntime {
	state: Record<string, unknown>;
	data: Record<string, unknown>;
	series: Record<string, Record<string, number[]>>;
	loading: boolean;
	error?: string;
	lastUpdated?: number;
	runAction: (action: CardAction, ctx: CardEvalContext) => void;
	setStateKey: (key: string, updater: (prev: unknown) => unknown) => void;
	toggleChecklistItem: (stateKey: string, itemId: string) => void;
	addChecklistItem: (stateKey: string, text: string) => void;
	removeChecklistItem: (stateKey: string, itemId: string) => void;
	toggleHabitDay: (stateKey: string, habitId: string, dayStr: string) => void;
	addHabitItem: (stateKey: string, name: string) => void;
	removeHabitItem: (stateKey: string, habitId: string) => void;
	refreshAll: (force?: boolean) => void;
}

export function useRichCardRuntime(widgetId: string, spec: RichCardSpec): RichCardRuntime {
	const canvas = useCanvas();
	const initialStateRef = useRef<Record<string, unknown>>(spec.state ?? {});
	initialStateRef.current = spec.state ?? {};

	const [state, setState] = useState<Record<string, unknown>>(() => structuredClone(spec.state ?? {}));
	const [data, setData] = useState<Record<string, unknown>>(() => {
		const init: Record<string, unknown> = {};
		const now = Date.now();
		for (const s of spec.sources ?? []) {
			if (s.kind === "clock") init[s.id] = buildClockSnapshot(now, s);
		}
		return init;
	});
	const [series, setSeries] = useState<Record<string, Record<string, number[]>>>({});
	const [loading, setLoading] = useState(false);
	const [error, setError] = useState<string>();
	const [lastUpdated, setLastUpdated] = useState<number>();
	const [refreshNonce, setRefreshNonce] = useState<{ count: number; force: boolean; sourceId?: string }>({ count: 0, force: false });

	const stateKey = `widget-state:${widgetId}`;
	const stateRef = useRef(state);
	stateRef.current = state;
	const dataRef = useRef(data);
	dataRef.current = data;
	const seriesRef = useRef(series);
	seriesRef.current = series;

	// Load & persist card state (with optional dailyReset at local midnight).
	useEffect(() => {
		let alive = true;
		const load = async () => {
			const stored = await kvGet<PersistedState>(stateKey).catch(() => undefined);
			if (!alive) return;
			const curDay = today();
			const base = structuredClone(initialStateRef.current);
			if (stored && (!spec.dailyReset || stored.day === curDay)) {
				setState({ ...base, ...stored.values });
			} else {
				setState(base);
				if (spec.dailyReset && stored && stored.day !== curDay) {
					void kvSet(stateKey, { day: curDay, values: base } satisfies PersistedState);
				}
			}
		};
		void load();
		const off = watchStores(["kv"], () => void load());
		return () => {
			alive = false;
			off();
		};
	}, [stateKey, spec.dailyReset, JSON.stringify(spec.state ?? {})]);

	const commitState = useCallback(
		(updater: (prev: Record<string, unknown>) => Record<string, unknown>) => {
			setState((prev) => {
				const next = updater(prev);
				stateRef.current = next;
				void kvSet(stateKey, { day: today(), values: next } satisfies PersistedState);
				return next;
			});
		},
		[stateKey],
	);

	const setStateKey = useCallback(
		(key: string, updater: (prev: unknown) => unknown) => {
			commitState((prev) => ({ ...prev, [key]: updater(prev[key]) }));
		},
		[commitState],
	);

	const sources = spec.sources ?? [];
	const sourcesSig = JSON.stringify(sources);
	const sourceInputSig = computeSourceInputSig(sources, state);

	// 1. Clock sources (tick every second)
	useEffect(() => {
		const clockSources = sources.filter((s): s is Extract<CardSource, { kind: "clock" }> => s.kind === "clock");
		if (!clockSources.length) return;
		const tick = () => {
			const now = Date.now();
			setData((prev) => {
				const next = { ...prev };
				for (const s of clockSources) next[s.id] = buildClockSnapshot(now, s);
				dataRef.current = next;
				return next;
			});
		};
		tick();
		const timer = setInterval(tick, 1000);
		return () => clearInterval(timer);
	}, [sourcesSig]);

	// 2. Local workbench sources (live-subscribed to tasks/focus/notes)
	useEffect(() => {
		const localSources = sources.filter((s) => s.kind === "local");
		if (!localSources.length) return;
		let alive = true;
		const load = async () => {
			const snap = await buildLocalSnapshot();
			if (!alive) return;
			setData((prev) => {
				const next = { ...prev };
				for (const s of localSources) next[s.id] = snap;
				dataRef.current = next;
				return next;
			});
			setLastUpdated(Date.now());
		};
		void load();
		const off = watchStores(["tasks", "focusSessions", "notes"], () => void load());
		return () => {
			alive = false;
			off();
		};
	}, [sourcesSig, refreshNonce.count]);

	// 3. Two-phase network, weather, siteTool & context-aware AI sources
	useEffect(() => {
		const asyncSources = sources.filter(
			(s) => s.kind === "weather" || s.kind === "siteTool" || s.kind === "json" || s.kind === "feed" || s.kind === "ai",
		);
		if (!asyncSources.length) return;
		let alive = true;
		let inFlight = 0;
		const controllers: AbortController[] = [];
		const timers: ReturnType<typeof setInterval>[] = [];
		const sourceErrors = new Map<string, string>();

		const syncError = () => {
			if (!alive) return;
			const firstErr = sourceErrors.values().next().value;
			setError(firstErr);
		};

		const beginLoad = () => {
			inFlight++;
			if (alive) setLoading(true);
		};
		const endLoad = () => {
			inFlight = Math.max(0, inFlight - 1);
			if (alive && inFlight === 0) setLoading(false);
		};

		const commitSourceData = (id: string, value: unknown, freshBucket?: Record<string, unknown>) => {
			if (freshBucket) freshBucket[id] = value;
			if (!alive) return;
			setData((prev) => {
				const next = { ...prev, [id]: value };
				dataRef.current = next;
				return next;
			});
		};

		const runDataSource = async (s: CardSource, force: boolean, freshBucket?: Record<string, unknown>) => {
			const ctrl = new AbortController();
			controllers.push(ctrl);
			beginLoad();
			let hydrated = dataRef.current[s.id] !== undefined;
			const evalCtx: CardEvalContext = { state: stateRef.current, data: dataRef.current, series: seriesRef.current, tier: "lg" };

			try {
				if (s.kind === "weather") {
					const rawCity = s.city ? resolveText(s.city, evalCtx).trim() : "";
					const city = rawCity && rawCity !== "—" ? rawCity : (await loadSettings().catch(() => ({ city: "" }))).city || bi("北京", "New York");
					const w = await getWeather(city, { force, signal: ctrl.signal });
					if (!alive) return;
					const nowDesc = describeWeather(w.code);
					const nowDate = new Date();
					const en = isEn();
					const wd = (en ? WEEKDAYS_EN : WEEKDAYS_ZH)[nowDate.getDay()];
					const cnDate = en
						? nowDate.toLocaleDateString("en-US", { month: "short", day: "numeric", weekday: "short" })
						: `${nowDate.getMonth() + 1}月${nowDate.getDate()}日 ${wd}`;
					const days = w.days.map((d) => {
						const dd = describeWeather(d.code);
						const dayTitle = formatDayLabel(d.date, "dayLabel");
						const daySub = d.rain >= 20 ? `${dd.text} · ${d.rain}%` : dd.text;
						return {
							date: d.date,
							time: d.date,
							title: dayTitle,
							sub: daySub,
							value: `${d.min}° ~ ${d.max}°`,
							code: d.code,
							weather_code: d.code,
							condition: dd.text,
							icon: dd.icon,
							min: d.min,
							max: d.max,
							rain: d.rain,
							temperature_2m_min: d.min,
							temperature_2m_max: d.max,
							precipitation_probability_max: d.rain,
						};
					});
					const hours = (w.hours ?? []).map((h) => ({
						...h,
						hour: h.time.slice(11, 16),
						condition: describeWeather(h.code).text,
					}));
					const wxPayload = {
						city: w.city,
						at: w.at,
						cnDate,
						weekday: wd,
						temp: w.temp,
						feels: w.feels,
						code: w.code,
						weather_code: w.code,
						condition: nowDesc.text,
						icon: nowDesc.icon,
						humidity: w.humidity,
						wind: w.wind,
						min: w.days[0]?.min ?? w.temp,
						max: w.days[0]?.max ?? w.temp,
						rain: w.days[0]?.rain ?? 0,
						days,
						daily: days,
						hours,
						tempSeries: hours.slice(0, 12).map((h) => h.temp),
						hourLabels: hours.slice(0, 12).map((h) => h.hour),
						current: {
							temperature_2m: w.temp,
							apparent_temperature: w.feels,
							relative_humidity_2m: w.humidity,
							wind_speed_10m: w.wind,
							weather_code: w.code,
						},
					};
					commitSourceData(s.id, wxPayload, freshBucket);
					sourceErrors.delete(s.id);
					syncError();
					setLastUpdated(w.at);
				} else if (s.kind === "siteTool") {
					const resolvedArgs: Record<string, unknown> = {};
					for (const [k, v] of Object.entries(s.args ?? {})) {
						resolvedArgs[k] = typeof v === "string" ? resolveText(v, evalCtx) : v;
					}
					const cacheKey = `widget-sitetool:${widgetId}:${s.id}:${shortHash(JSON.stringify([s.toolId, resolvedArgs]))}`;
					const ttl = Math.max(1, s.refreshMinutes ?? 15) * 60_000;
					const cached = await kvGet<CachedPayload>(cacheKey).catch(() => undefined);
					if (cached && alive) {
						hydrated = true;
						commitSourceData(s.id, cached.value, freshBucket);
						setLastUpdated(cached.at);
					}
					if (!force && cached && Date.now() - cached.at < ttl) return;

					const tools = await listSiteTools();
					const cleanId = s.toolId.replace(/^site_/, "");
					const tool = tools.find((t) => t.id === cleanId);
					if (!tool) throw new Error(bi(`未找到网站工具 "${cleanId}"`, `Site tool "${cleanId}" not found`));
					if (
						tool.mode === "tab" ||
						tool.mode === "app" ||
						(tool.mode === "builtin" && BLOCKED_SITE_BUILTINS.has(tool.builtin ?? ""))
					) {
						throw new Error(bi(`工具 "${cleanId}" 需打开交互标签页，桌面卡片仅支持静默数据工具`, `Tool "${cleanId}" is interactive-only`));
					}
					const result = await runSiteTool(tool, resolvedArgs, {
						signal: ctrl.signal,
						confirm: async () => false,
						openForAgent: async () => {
							throw new Error("Passive card context");
						},
					});
					if (!alive) return;
					const payload = {
						title: result.title,
						url: result.url,
						text: result.text,
						items: result.items.map((it) => ({
							title: it.title,
							url: it.url,
							sub: it.meta?.filter(Boolean).join(" · ") || it.snippet || "",
							snippet: it.snippet,
							meta: it.meta,
							badge: it.badge,
							image: it.image,
						})),
					};
					await kvSet(cacheKey, { at: Date.now(), value: payload } satisfies CachedPayload);
					commitSourceData(s.id, payload, freshBucket);
					sourceErrors.delete(s.id);
					syncError();
					setLastUpdated(Date.now());
				} else if (s.kind === "json") {
					const resolvedUrl = s.url.includes("{{") ? resolveText(s.url, evalCtx) : s.url;
					const jsonCacheKey = `widget-json:${widgetId}:${s.id}:${shortHash(resolvedUrl)}`;
					const seriesKey = `widget-series:${widgetId}:${s.id}`;
					const [cachedJson, existingHistory] = await Promise.all([
						kvGet<CachedPayload>(jsonCacheKey).catch(() => undefined),
						kvGet<SeriesStore>(seriesKey).catch(() => undefined),
					]);
					if (cachedJson && alive) {
						hydrated = true;
						commitSourceData(s.id, cachedJson.value, freshBucket);
					}
					const historyBase = existingHistory ?? {};
					if (alive && Object.keys(historyBase).length) {
						const mapped = Object.fromEntries(Object.entries(historyBase).map(([k, arr]) => [k, arr.map((p) => p.v)]));
						setSeries((prev) => {
							const next = { ...prev, [s.id]: mapped };
							seriesRef.current = next;
							return next;
						});
					}
					const res = await fetch(resolvedUrl, { signal: ctrl.signal });
					if (!res.ok) throw new Error(`${hostOf(resolvedUrl)} 请求失败 (${res.status})`);
					const json: unknown = await res.json();
					if (!alive) return;
					await kvSet(jsonCacheKey, { at: Date.now(), value: json } satisfies CachedPayload);
					commitSourceData(s.id, json, freshBucket);
					if (s.track && Object.keys(s.track).length) {
						const interval = Math.max(1, s.refreshMinutes ?? 5) * 60_000;
						const at = Date.now();
						const updated: SeriesStore = { ...historyBase };
						for (const [k, path] of Object.entries(s.track)) {
							const v = Number(getByPath(json, path));
							if (!Number.isFinite(v)) continue;
							const pts = [...(updated[k] ?? [])];
							if (pts.length && at - pts[pts.length - 1].at < interval / 2) pts[pts.length - 1] = { at, v };
							else pts.push({ at, v });
							updated[k] = pts.slice(-SERIES_MAX_POINTS);
						}
						await kvSet(seriesKey, updated);
						if (alive) {
							const mapped = Object.fromEntries(Object.entries(updated).map(([k, arr]) => [k, arr.map((p) => p.v)]));
							setSeries((prev) => {
								const next = { ...prev, [s.id]: mapped };
								seriesRef.current = next;
								return next;
							});
						}
					}
					sourceErrors.delete(s.id);
					syncError();
					setLastUpdated(Date.now());
				} else if (s.kind === "feed") {
					const resolvedUrl = s.url.includes("{{") ? resolveText(s.url, evalCtx) : s.url;
					const feedCacheKey = `widget-feed:${widgetId}:${s.id}:${shortHash(resolvedUrl)}`;
					const cachedFeed = await kvGet<CachedPayload>(feedCacheKey).catch(() => undefined);
					if (cachedFeed && alive) {
						hydrated = true;
						commitSourceData(s.id, cachedFeed.value, freshBucket);
					}
					const items = (await fetchFeed(resolvedUrl, ctrl.signal)).slice(0, s.limit ?? 6).map((item) => ({
						title: item.title,
						url: item.url,
						sub: item.date ? new Date(item.date).toLocaleDateString("zh-CN", { month: "numeric", day: "numeric" }) : hostOf(item.url),
					}));
					if (!alive) return;
					const payload = { items };
					await kvSet(feedCacheKey, { at: Date.now(), value: payload } satisfies CachedPayload);
					commitSourceData(s.id, payload, freshBucket);
					sourceErrors.delete(s.id);
					syncError();
					setLastUpdated(Date.now());
				} else if (s.kind === "ai") {
					const stateScope = s.prompt.replace(/\{\{\s*state\.([^}]+)\}\}/g, (_m, expr: string) =>
						resolveText(`{{state.${expr}}}`, { state: stateRef.current, data: {}, series: {}, tier: "lg" }),
					);
					const cacheKey = `widget-ai:${widgetId}:${s.id}:${shortHash(stateScope)}`;
					const ttl = Math.max(1, s.refreshHours ?? 24) * 3600_000;
					const cached = await kvGet<CachedPayload>(cacheKey).catch(() => undefined);
					if (cached && alive) {
						hydrated = true;
						commitSourceData(s.id, cached.value, freshBucket);
						setLastUpdated(cached.at);
					}
					if (!force && cached && Date.now() - cached.at < ttl) return;

					// Interpolate live Phase-1 data (`data.wx`, `data.wb`, `data.api`, etc.) + `state` right into the AI prompt!
					const liveCtx: CardEvalContext = {
						state: stateRef.current,
						data: { ...dataRef.current, ...(freshBucket ?? {}) },
						series: seriesRef.current,
						tier: "lg",
					};
					const resolvedPrompt = resolveText(s.prompt, liveCtx);
					const prompt = `${resolvedPrompt}\n当前时间：${new Date().toLocaleString("zh-CN")}`;
					const value =
						s.format === "json"
							? await completeJSON<Record<string, unknown>>({
									system: "你是新标签页桌面卡片内容生成器，严格按要求输出简洁、高质量的 JSON。",
									prompt,
									signal: ctrl.signal,
									tier: "fast",
								})
							: {
									text: (
										await completeText({
											system: "你是新标签页桌面卡片内容生成器，输出简短精炼的内容（≤140字，不加多余前后引号或解释）。",
											prompt,
											signal: ctrl.signal,
											tier: "fast",
										})
									)
										.trim()
										.replace(/^[“"「『]([\s\S]*)[”"」』]$/, "$1"),
								};
					if (!alive) return;
					await kvSet(cacheKey, { at: Date.now(), value } satisfies CachedPayload);
					commitSourceData(s.id, value, freshBucket);
					sourceErrors.delete(s.id);
					syncError();
					setLastUpdated(Date.now());
				}
			} catch (err) {
				if (alive && !ctrl.signal.aborted && (!hydrated || force)) {
					sourceErrors.set(s.id, (err as Error).message || bi("数据加载失败", "Failed to load data"));
					syncError();
				}
			} finally {
				endLoad();
			}
		};

		const runPipeline = async () => {
			const targetId = refreshNonce.sourceId;
			const force = refreshNonce.force;
			const phase1 = asyncSources.filter((s) => s.kind !== "ai" && (!targetId || targetId === s.id));
			const phase2 = asyncSources.filter((s) => s.kind === "ai" && (!targetId || targetId === s.id));
			const freshBucket: Record<string, unknown> = {};

			// Ensure local workbench snapshot is available if an AI source references it on initial load
			const missingLocal = sources.filter((s) => s.kind === "local" && dataRef.current[s.id] === undefined);
			if (phase2.length > 0 && missingLocal.length > 0) {
				const snap = await buildLocalSnapshot().catch(() => undefined);
				if (snap && alive) {
					for (const ls of missingLocal) commitSourceData(ls.id, snap, freshBucket);
				}
			}

			if (phase1.length > 0) {
				await Promise.allSettled(phase1.map((s) => runDataSource(s, force, freshBucket)));
			}
			if (alive && phase2.length > 0) {
				await Promise.allSettled(phase2.map((s) => runDataSource(s, force, freshBucket)));
			}
		};

		void runPipeline();

		for (const s of asyncSources) {
			if (s.kind === "ai") continue;
			const defaultMins = s.kind === "weather" ? 30 : s.kind === "feed" || s.kind === "siteTool" ? 15 : 5;
			const mins = Math.max(1, s.refreshMinutes ?? defaultMins);
			timers.push(setInterval(() => void runDataSource(s, false), mins * 60_000));
		}

		return () => {
			alive = false;
			for (const c of controllers) c.abort();
			for (const t of timers) clearInterval(t);
		};
	}, [widgetId, sourcesSig, sourceInputSig, refreshNonce.count]);

	const refreshAll = useCallback((force = true, sourceId?: string) => {
		setRefreshNonce((prev) => ({ count: prev.count + 1, force, sourceId }));
	}, []);

	const runAction = useCallback(
		(action: CardAction, ctx: CardEvalContext) => {
			switch (action.kind) {
				case "inc": {
					const by = action.by ?? 1;
					setStateKey(action.key, (prev) => {
						const base = Number(prev) || 0;
						let next = base + by;
						if (action.min !== undefined) next = Math.max(action.min, next);
						if (action.max !== undefined) next = Math.min(action.max, next);
						return Math.round(next * 1000) / 1000;
					});
					break;
				}
				case "set": {
					const val = typeof action.value === "string" ? resolveText(action.value, ctx) : action.value;
					setStateKey(action.key, () => val);
					break;
				}
				case "toggle":
					setStateKey(action.key, (prev) => !prev);
					break;
				case "reset":
					commitState(() => structuredClone(initialStateRef.current));
					canvas.toast("已重置卡片状态");
					break;
				case "copy": {
					const text = resolveText(action.text, ctx);
					if (text) copyText(text, canvas.toast);
					break;
				}
				case "openUrl": {
					const url = resolveText(action.url, ctx);
					if (/^https?:\/\//i.test(url)) window.open(url, "_blank", "noopener,noreferrer");
					break;
				}
				case "refresh":
					refreshAll(true, action.sourceId);
					break;
				case "askAi": {
					const prompt = resolveText(action.prompt, ctx);
					if (prompt) canvas.send(prompt);
					break;
				}
			}
		},
		[canvas, commitState, refreshAll, setStateKey],
	);

	const normalizeCheckItems = (raw: unknown): CardCheckItem[] => {
		if (!Array.isArray(raw)) return [];
		return raw.map((entry, i) => {
			if (typeof entry === "string") return { id: `c${i}`, text: entry, done: false };
			if (entry && typeof entry === "object") {
				const o = entry as Record<string, unknown>;
				return { id: String(o.id ?? `c${i}`), text: String(o.text ?? o.title ?? ""), done: Boolean(o.done) };
			}
			return { id: `c${i}`, text: "", done: false };
		});
	};

	const toggleChecklistItem = useCallback(
		(key: string, itemId: string) => {
			setStateKey(key, (prev) => normalizeCheckItems(prev).map((it) => (it.id === itemId ? { ...it, done: !it.done } : it)));
		},
		[setStateKey],
	);

	const addChecklistItem = useCallback(
		(key: string, text: string) => {
			const trimmed = text.trim();
			if (!trimmed) return;
			setStateKey(key, (prev) => [...normalizeCheckItems(prev), { id: newId(), text: trimmed, done: false }]);
		},
		[setStateKey],
	);

	const removeChecklistItem = useCallback(
		(key: string, itemId: string) => {
			setStateKey(key, (prev) => normalizeCheckItems(prev).filter((it) => it.id !== itemId));
		},
		[setStateKey],
	);

	const normalizeHabitItems = (raw: unknown): CardHabitItem[] => {
		if (!Array.isArray(raw)) return [];
		return raw.map((entry, i) => {
			if (typeof entry === "string") return { id: `h${i}`, name: entry, days: [] };
			if (entry && typeof entry === "object") {
				const o = entry as Record<string, unknown>;
				const days = Array.isArray(o.days) ? o.days.map(String) : [];
				return { id: String(o.id ?? `h${i}`), name: String(o.name ?? o.text ?? o.title ?? ""), days };
			}
			return { id: `h${i}`, name: "", days: [] };
		});
	};

	const toggleHabitDay = useCallback(
		(key: string, habitId: string, dayStr: string) => {
			setStateKey(key, (prev) =>
				normalizeHabitItems(prev).map((it) => {
					if (it.id !== habitId) return it;
					const set = new Set(it.days ?? []);
					if (set.has(dayStr)) set.delete(dayStr);
					else set.add(dayStr);
					return { ...it, days: [...set] };
				}),
			);
		},
		[setStateKey],
	);

	const addHabitItem = useCallback(
		(key: string, name: string) => {
			const trimmed = name.trim();
			if (!trimmed) return;
			setStateKey(key, (prev) => [...normalizeHabitItems(prev), { id: newId(), name: trimmed, days: [] }]);
		},
		[setStateKey],
	);

	const removeHabitItem = useCallback(
		(key: string, habitId: string) => {
			setStateKey(key, (prev) => normalizeHabitItems(prev).filter((it) => it.id !== habitId));
		},
		[setStateKey],
	);

	return {
		state,
		data,
		series,
		loading,
		error,
		lastUpdated,
		runAction,
		setStateKey,
		toggleChecklistItem,
		addChecklistItem,
		removeChecklistItem,
		toggleHabitDay,
		addHabitItem,
		removeHabitItem,
		refreshAll: (force = true) => refreshAll(force),
	};
}
