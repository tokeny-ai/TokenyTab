// Weather scenes: one atmospheric look per sky condition and time of day, shared by the 天气 card and the
// 实时天气 wallpaper. Multi-layered sky gradients provide atmospheric depth (zenith, mid-sky, horizon scattering,
// directional glow); animated physics layers live in ui/components/WeatherScene.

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
	/** The 实时天气 wallpaper: a fuller atmospheric sky behind the whole page; `dark` drives the 自动 theme. */
	page: { sky: string; dark: boolean };
	fx: SceneFx[];
}

const layer = (...layers: string[]) => layers.join(", ");
const grad = (deg: number, ...stops: string[]) => `linear-gradient(${deg}deg, ${stops.join(", ")})`;
const glow = (at: string, inner: string, mid: string, outer = "transparent 70%") => `radial-gradient(${at}, ${inner} 0%, ${mid}, ${outer})`;

const SCENES: Record<string, Omit<WeatherScene, "id">> = {
	"clear-day": {
		card: {
			sky: layer(
				glow("ellipse 72% 65% at 88% 8%", "rgb(255 245 205 / 42%)", "rgb(255 224 150 / 12%) 38%", "transparent 70%"),
				grad(168, "#1b5eb8 0%", "#2e7dd4 44%", "#5aa1e6 82%", "#7cb8ed 100%"),
			),
			base: "#2872ca",
			dark: true,
		},
		page: {
			sky: layer(
				glow("ellipse 56% 52% at 84% 10%", "rgb(255 251 232 / 78%)", "rgb(255 238 196 / 26%) 38%", "transparent 72%"),
				glow("ellipse 90% 44% at 50% 102%", "rgb(245 250 255 / 86%)", "rgb(218 236 252 / 36%) 48%", "transparent 78%"),
				grad(180, "#7ab6ef 0%", "#a8d2f7 38%", "#d2e8fc 72%", "#eef6fe 100%"),
			),
			dark: false,
		},
		fx: ["sun"],
	},
	"clear-night": {
		card: {
			sky: layer(
				glow("ellipse 68% 60% at 84% 16%", "rgb(138 168 242 / 22%)", "rgb(82 110 192 / 8%) 42%", "transparent 72%"),
				grad(168, "#070d24 0%", "#101b3d 48%", "#1d2e5c 86%", "#273b6e 100%"),
			),
			base: "#121d42",
			dark: true,
		},
		page: {
			sky: layer(
				glow("ellipse 58% 48% at 82% 14%", "rgb(142 174 245 / 18%)", "rgb(78 102 184 / 7%) 40%", "transparent 72%"),
				glow("ellipse 80% 42% at 24% 96%", "rgb(54 72 132 / 38%)", "rgb(28 40 84 / 14%) 52%", "transparent 80%"),
				grad(180, "#050918 0%", "#0b1430 42%", "#16244c 76%", "#243563 100%"),
			),
			dark: true,
		},
		fx: ["stars", "moon"],
	},
	"partly-day": {
		card: {
			sky: layer(
				glow("ellipse 66% 58% at 88% 10%", "rgb(255 244 206 / 38%)", "rgb(255 224 160 / 10%) 38%", "transparent 70%"),
				grad(168, "#296dc1 0%", "#478bd5 48%", "#72ace2 86%", "#92c0ea 100%"),
			),
			base: "#387ece",
			dark: true,
		},
		page: {
			sky: layer(
				glow("ellipse 52% 48% at 84% 10%", "rgb(255 250 228 / 72%)", "rgb(255 238 198 / 24%) 36%", "transparent 70%"),
				glow("ellipse 92% 46% at 50% 102%", "rgb(246 250 255 / 84%)", "rgb(220 234 248 / 34%) 50%", "transparent 78%"),
				grad(180, "#8abbe8 0%", "#b5d6f4 40%", "#dbeaf8 74%", "#f1f7fd 100%"),
			),
			dark: false,
		},
		fx: ["sun", "clouds"],
	},
	"partly-night": {
		card: {
			sky: layer(
				glow("ellipse 64% 55% at 84% 16%", "rgb(148 176 238 / 20%)", "rgb(88 114 182 / 7%) 42%", "transparent 70%"),
				grad(168, "#0c142e 0%", "#172549 50%", "#283964 88%", "#344775 100%"),
			),
			base: "#19264b",
			dark: true,
		},
		page: {
			sky: layer(
				glow("ellipse 55% 46% at 82% 14%", "rgb(148 176 238 / 16%)", "rgb(82 104 170 / 6%) 42%", "transparent 72%"),
				glow("ellipse 85% 40% at 32% 98%", "rgb(62 78 126 / 34%)", "rgb(34 45 80 / 12%) 50%", "transparent 78%"),
				grad(180, "#091026 0%", "#142042 46%", "#223159 78%", "#32436c 100%"),
			),
			dark: true,
		},
		fx: ["stars", "moon", "clouds-dim"],
	},
	"cloudy-day": {
		card: {
			sky: layer(
				glow("ellipse 76% 52% at 22% 8%", "rgb(218 229 244 / 26%)", "rgb(186 202 224 / 8%) 42%", "transparent 70%"),
				grad(168, "#4b5d76 0%", "#62758f 48%", "#7d90a9 88%", "#91a3ba 100%"),
			),
			base: "#5b6e87",
			dark: true,
		},
		page: {
			sky: layer(
				glow("ellipse 68% 46% at 75% 8%", "rgb(244 248 253 / 58%)", "rgb(218 228 240 / 20%) 44%", "transparent 72%"),
				glow("ellipse 96% 44% at 50% 104%", "rgb(244 247 251 / 82%)", "rgb(220 227 237 / 32%) 48%", "transparent 76%"),
				grad(180, "#9eb0c6 0%", "#c0cddc 42%", "#dce3ec 74%", "#eff2f7 100%"),
			),
			dark: false,
		},
		fx: ["clouds"],
	},
	"cloudy-night": {
		card: {
			sky: layer(
				glow("ellipse 68% 48% at 78% 12%", "rgb(112 132 168 / 18%)", "rgb(72 88 118 / 6%) 44%", "transparent 72%"),
				grad(168, "#161d2c 0%", "#232c3f 52%", "#344057 88%", "#404d66 100%"),
			),
			base: "#222b3d",
			dark: true,
		},
		page: {
			sky: layer(
				glow("ellipse 64% 44% at 74% 12%", "rgb(118 138 176 / 15%)", "rgb(74 90 120 / 5%) 44%", "transparent 72%"),
				grad(180, "#101622 0%", "#1c2436 48%", "#2d374d 80%", "#3d4962 100%"),
			),
			dark: true,
		},
		fx: ["clouds-dim"],
	},
	"fog-day": {
		card: {
			sky: layer(
				glow("ellipse 80% 58% at 50% 24%", "rgb(248 250 252 / 48%)", "rgb(228 234 240 / 16%) 46%", "transparent 74%"),
				grad(170, "#8f9dac 0%", "#aeb9c5 50%", "#ccd4dc 88%", "#dbe1e8 100%"),
			),
			base: "#adb8c4",
			dark: false,
		},
		page: {
			sky: layer(
				glow("ellipse 74% 50% at 54% 22%", "rgb(252 253 255 / 60%)", "rgb(232 238 244 / 20%) 48%", "transparent 76%"),
				grad(180, "#97a5b4 0%", "#bcc6d1 44%", "#dce2e8 76%", "#eef1f5 100%"),
			),
			dark: false,
		},
		fx: ["fog"],
	},
	"fog-night": {
		card: {
			sky: layer(
				glow("ellipse 76% 52% at 52% 28%", "rgb(142 158 182 / 18%)", "rgb(98 112 134 / 6%) 46%", "transparent 72%"),
				grad(170, "#1c222e 0%", "#2b3342 52%", "#3e485a 90%", "#4a5568 100%"),
			),
			base: "#2a3241",
			dark: true,
		},
		page: {
			sky: layer(
				glow("ellipse 72% 48% at 50% 26%", "rgb(138 154 178 / 16%)", "rgb(92 106 128 / 6%) 46%", "transparent 74%"),
				grad(180, "#161c26 0%", "#252d3c 48%", "#384254 80%", "#4a5568 100%"),
			),
			dark: true,
		},
		fx: ["fog"],
	},
	"drizzle-day": {
		card: {
			sky: layer(
				glow("ellipse 72% 48% at 24% 6%", "rgb(186 210 236 / 26%)", "rgb(138 166 198 / 9%) 42%", "transparent 72%"),
				grad(168, "#476280 0%", "#5e7b9a 48%", "#7c98b5 88%", "#92acc7 100%"),
			),
			base: "#567392",
			dark: true,
		},
		page: {
			sky: layer(
				glow("ellipse 70% 44% at 28% 8%", "rgb(234 244 254 / 58%)", "rgb(198 218 238 / 22%) 44%", "transparent 72%"),
				glow("ellipse 96% 42% at 50% 102%", "rgb(242 248 254 / 84%)", "rgb(212 228 244 / 36%) 52%", "transparent 80%"),
				grad(180, "#8baac7 0%", "#b2cae0 42%", "#d4e3f0 76%", "#edf4fa 100%"),
			),
			dark: false,
		},
		fx: ["clouds-heavy", "drizzle"],
	},
	"drizzle-night": {
		card: {
			sky: layer(
				glow("ellipse 68% 48% at 74% 12%", "rgb(96 124 166 / 18%)", "rgb(56 76 108 / 6%) 44%", "transparent 72%"),
				grad(168, "#101826 0%", "#1a2538 52%", "#283750 88%", "#324461 100%"),
			),
			base: "#182336",
			dark: true,
		},
		page: {
			sky: layer(
				glow("ellipse 66% 42% at 72% 10%", "rgb(96 124 166 / 15%)", "rgb(54 74 106 / 5%) 44%", "transparent 72%"),
				grad(180, "#0b111c 0%", "#162032 48%", "#243249 80%", "#33445e 100%"),
			),
			dark: true,
		},
		fx: ["clouds-heavy", "drizzle"],
	},
	"rain-day": {
		card: {
			sky: layer(
				glow("ellipse 72% 46% at 22% 8%", "rgb(168 198 228 / 26%)", "rgb(116 148 182 / 9%) 42%", "transparent 72%"),
				grad(168, "#385372 0%", "#4e6c8c 48%", "#6a88a8 88%", "#809dbb 100%"),
			),
			base: "#486585",
			dark: true,
		},
		page: {
			sky: layer(
				glow("ellipse 68% 44% at 24% 8%", "rgb(226 240 253 / 54%)", "rgb(186 210 234 / 20%) 44%", "transparent 72%"),
				glow("ellipse 96% 42% at 50% 102%", "rgb(238 246 253 / 82%)", "rgb(204 222 240 / 34%) 52%", "transparent 78%"),
				grad(180, "#7c9ebe 0%", "#a3bed8 42%", "#c9dbed 76%", "#e7f0f8 100%"),
			),
			dark: false,
		},
		fx: ["clouds-heavy", "rain"],
	},
	"rain-night": {
		card: {
			sky: layer(
				glow("ellipse 68% 46% at 76% 12%", "rgb(84 114 158 / 18%)", "rgb(48 68 102 / 6%) 44%", "transparent 72%"),
				grad(168, "#0c1320 0%", "#162133 52%", "#233148 88%", "#2d3d58 100%"),
			),
			base: "#151f30",
			dark: true,
		},
		page: {
			sky: layer(
				glow("ellipse 66% 42% at 72% 12%", "rgb(88 118 164 / 16%)", "rgb(48 68 102 / 5%) 44%", "transparent 72%"),
				grad(180, "#080e18 0%", "#131c2c 48%", "#202d43 80%", "#2e3e57 100%"),
			),
			dark: true,
		},
		fx: ["clouds-heavy", "rain"],
	},
	"snow-day": {
		card: {
			sky: layer(
				glow("ellipse 76% 52% at 78% 10%", "rgb(236 246 255 / 38%)", "rgb(190 218 242 / 14%) 42%", "transparent 72%"),
				grad(168, "#4b6f96 0%", "#678cb3 48%", "#8aaad0 88%", "#a4c0de 100%"),
			),
			base: "#5f84ab",
			dark: true,
		},
		page: {
			sky: layer(
				glow("ellipse 68% 48% at 76% 10%", "rgb(248 252 255 / 68%)", "rgb(218 236 252 / 26%) 44%", "transparent 74%"),
				glow("ellipse 96% 42% at 50% 102%", "rgb(246 250 255 / 86%)", "rgb(218 234 250 / 38%) 52%", "transparent 80%"),
				grad(180, "#8bb0d6 0%", "#b4cee9 42%", "#d6e6f5 74%", "#eff6fc 100%"),
			),
			dark: false,
		},
		fx: ["clouds", "snow"],
	},
	"snow-night": {
		card: {
			sky: layer(
				glow("ellipse 68% 50% at 80% 14%", "rgb(142 178 228 / 22%)", "rgb(88 118 168 / 8%) 44%", "transparent 72%"),
				grad(168, "#121d36 0%", "#1f3052 52%", "#31466d 88%", "#3f5780 100%"),
			),
			base: "#1e2e4f",
			dark: true,
		},
		page: {
			sky: layer(
				glow("ellipse 66% 46% at 78% 14%", "rgb(142 178 228 / 18%)", "rgb(82 110 162 / 6%) 44%", "transparent 72%"),
				grad(180, "#0d162a 0%", "#1b2a4a 48%", "#2c4066 80%", "#3f557d 100%"),
			),
			dark: true,
		},
		fx: ["clouds-dim", "snow"],
	},
	storm: {
		card: {
			sky: layer(
				glow("ellipse 70% 48% at 70% 10%", "rgb(122 138 206 / 22%)", "rgb(74 88 148 / 8%) 42%", "transparent 70%"),
				grad(168, "#14182a 0%", "#212842 50%", "#313b5c 88%", "#3f4b70 100%"),
			),
			base: "#202740",
			dark: true,
		},
		page: {
			sky: layer(
				glow("ellipse 66% 44% at 68% 10%", "rgb(128 146 216 / 20%)", "rgb(74 88 148 / 7%) 44%", "transparent 72%"),
				grad(180, "#0f1322 0%", "#1d243b 48%", "#2e3755 80%", "#424d6e 100%"),
			),
			dark: true,
		},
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
