// Weather scenes: one look per sky condition and time of day, shared by the 天气 card (its own animated sky) and the
// 实时天气 wallpaper. Colours and effect names only; the animated layers are ui/components/WeatherScene.

export type Sky = "clear" | "partly" | "cloudy" | "fog" | "drizzle" | "rain" | "snow" | "storm";

/** WMO weather code → sky condition. */
export function skyOf(code: number): Sky {
	if (code === 0) return "clear";
	if (code <= 2) return "partly";
	if (code === 45 || code === 48) return "fog";
	if (code >= 51 && code <= 57) return "drizzle";
	if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return "rain";
	if ((code >= 71 && code <= 77) || code === 85 || code === 86) return "snow";
	if (code >= 95) return "storm";
	return "cloudy";
}

/** 18:00–06:00 local, from a forecast hour ("YYYY-MM-DDTHH:MM") or the clock. */
export const isNight = (time?: string) => {
	const h = time ? Number(time.slice(11, 13)) : new Date().getHours();
	return h < 6 || h >= 18;
};

/** Animated layers a scene stacks, back to front. */
export type SceneFx = "sun" | "moon" | "stars" | "clouds" | "clouds-dim" | "clouds-heavy" | "fog" | "drizzle" | "rain" | "snow" | "flash";

export interface WeatherScene {
	id: string;
	/** The 天气 card: its sky, and the colour its text palette is derived from (light text when `dark`). */
	card: { sky: string; base: string; dark: boolean };
	/** The 实时天气 wallpaper: a fuller sky behind the whole page; `dark` drives the 自动 theme. */
	page: { sky: string; dark: boolean };
	fx: SceneFx[];
}

const sky = (...stops: string[]) => `linear-gradient(172deg, ${stops.join(", ")})`;
const wall = (...stops: string[]) => `linear-gradient(180deg, ${stops.join(", ")})`;

const SCENES: Record<string, Omit<WeatherScene, "id">> = {
	"clear-day": {
		card: { sky: sky("#1a69cc", "#3a88de 55%", "#58a0e8"), base: "#2a76d2", dark: true },
		page: { sky: wall("#3d90e8", "#7db8f2 45%", "#d2e7fb"), dark: false },
		fx: ["sun"],
	},
	"clear-night": {
		card: { sky: sky("#0a1230", "#16224a 60%", "#25355f"), base: "#141f45", dark: true },
		page: { sky: wall("#070d24", "#121c40 55%", "#28345c"), dark: true },
		fx: ["stars", "moon"],
	},
	"partly-day": {
		card: { sky: sky("#2872ca", "#478dd8 55%", "#6ea6e0"), base: "#367ecf", dark: true },
		page: { sky: wall("#4b93e0", "#8bbbee 45%", "#dae9f7"), dark: false },
		fx: ["sun", "clouds"],
	},
	"partly-night": {
		card: { sky: sky("#0f1834", "#1d2b52 60%", "#30426f"), base: "#1a2750", dark: true },
		page: { sky: wall("#0b1330", "#1a2650 55%", "#35436b"), dark: true },
		fx: ["stars", "moon", "clouds-dim"],
	},
	"cloudy-day": {
		card: { sky: sky("#53647b", "#6b7b91 55%", "#8594a8"), base: "#607088", dark: true },
		page: { sky: wall("#8494aa", "#b1bcca 50%", "#e2e6ec"), dark: false },
		fx: ["clouds"],
	},
	"cloudy-night": {
		card: { sky: sky("#1b2130", "#283041 60%", "#3a4457"), base: "#242b3b", dark: true },
		page: { sky: wall("#141925", "#232a3a 55%", "#3c4558"), dark: true },
		fx: ["clouds-dim"],
	},
	"fog-day": {
		card: { sky: sky("#a1aab6", "#bac1ca 55%", "#d2d7dd"), base: "#b8bfc8", dark: false },
		page: { sky: wall("#a9b2bd", "#ccd1d8 50%", "#eceef1"), dark: false },
		fx: ["fog"],
	},
	"fog-night": {
		card: { sky: sky("#232934", "#343b48 60%", "#4a515f"), base: "#2e343f", dark: true },
		page: { sky: wall("#1d222c", "#2f3541 55%", "#4b5260"), dark: true },
		fx: ["fog"],
	},
	"drizzle-day": {
		card: { sky: sky("#3f5067", "#55667d 55%", "#6c7d93"), base: "#4b5c73", dark: true },
		page: { sky: wall("#4e5f75", "#7a8a9e 50%", "#b8c1cc"), dark: true },
		fx: ["clouds-heavy", "drizzle"],
	},
	"rain-day": {
		card: { sky: sky("#38495f", "#4d5e75 55%", "#64758b"), base: "#44556c", dark: true },
		page: { sky: wall("#48596f", "#74849a 50%", "#b2bbc7"), dark: true },
		fx: ["clouds-heavy", "rain"],
	},
	"rain-night": {
		card: { sky: sky("#121822", "#1d2533 60%", "#2c3545"), base: "#19202c", dark: true },
		page: { sky: wall("#0f141d", "#1c2330 55%", "#313a4a"), dark: true },
		fx: ["clouds-heavy", "rain"],
	},
	"drizzle-night": {
		card: { sky: sky("#141a25", "#202836 60%", "#303949"), base: "#1b2230", dark: true },
		page: { sky: wall("#11161f", "#1f2633 55%", "#343d4d"), dark: true },
		fx: ["clouds-heavy", "drizzle"],
	},
	"snow-day": {
		card: { sky: sky("#59728f", "#738dab 55%", "#90a8c2"), base: "#67809e", dark: true },
		page: { sky: wall("#8aa1bb", "#b9c9da 50%", "#eef3f8"), dark: false },
		fx: ["snow"],
	},
	"snow-night": {
		card: { sky: sky("#18223a", "#263451 60%", "#3b4b69"), base: "#212d47", dark: true },
		page: { sky: wall("#121a2e", "#243150 55%", "#3e4e6c"), dark: true },
		fx: ["snow"],
	},
	storm: {
		card: { sky: sky("#1c202e", "#2b3143 55%", "#3e465c"), base: "#252a3a", dark: true },
		page: { sky: wall("#181c28", "#2b3143 55%", "#4a5268"), dark: true },
		fx: ["clouds-heavy", "rain", "flash"],
	},
};

const DEFAULT_SCENE = "clear-day";

export function sceneById(id: string | null | undefined): WeatherScene {
	const key = id && id in SCENES ? id : DEFAULT_SCENE;
	return { id: key, ...SCENES[key] };
}

/** The scene for a weather code at day or night. */
export function sceneOf(code: number, night: boolean): WeatherScene {
	const s = skyOf(code);
	if (s === "storm") return sceneById("storm");
	const kind = s === "clear" ? "clear" : s === "partly" ? "partly" : s;
	return sceneById(`${kind}-${night ? "night" : "day"}`);
}

// ── 实时天气 wallpaper: the scene of the user's city, shared by every open TokenyTab page ──────────────

const LIVE_KEY = "tt-weather-scene";
const LIVE_EVENT = "tt:weather-scene";

/** Id of the scene the 实时天气 wallpaper shows (the last one published, clear day before the first). */
export function liveSceneId(): string {
	try {
		return sceneById(localStorage.getItem(LIVE_KEY)).id;
	} catch {
		return DEFAULT_SCENE;
	}
}

export function liveScene(): WeatherScene {
	return sceneById(liveSceneId());
}

export function setLiveScene(id: string): void {
	try {
		if (localStorage.getItem(LIVE_KEY) === id) return;
		localStorage.setItem(LIVE_KEY, id);
	} catch {
		return;
	}
	window.dispatchEvent(new Event(LIVE_EVENT));
}

/** Calls `fn` when the live scene changes, in this page or another TokenyTab page. */
export function onLiveScene(fn: () => void): () => void {
	const onStorage = (e: StorageEvent) => e.key === LIVE_KEY && fn();
	window.addEventListener(LIVE_EVENT, fn);
	window.addEventListener("storage", onStorage);
	return () => {
		window.removeEventListener(LIVE_EVENT, fn);
		window.removeEventListener("storage", onStorage);
	};
}
