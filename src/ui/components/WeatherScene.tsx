// The animated sky of a weather scene (shared/features/weatherScene.ts): on the 天气 card behind its content, and as
// the 实时天气 wallpaper behind the whole new tab. CSS-only layers that move by transform, so they stay on the compositor;
// 减少动画 freezes them.
import { type CSSProperties, type ReactNode, useEffect, useMemo, useSyncExternalStore } from "react";
import { cardPalette, pageTheme } from "../../shared/cardColor";
import { getWeather } from "../../shared/features/weather";
import { isNight, liveSceneId, onLiveScene, sceneById, sceneOf, setLiveScene, type WeatherScene as Scene } from "../../shared/features/weatherScene";
import { useSettings } from "../hooks";
import "./weatherScene.css";

/** The layers; `card` paints the card's sky under them, `page` only the effects (the sky is the wallpaper). */
export function WeatherScene({ scene, variant = "card" }: { scene: Scene; variant?: "card" | "page" }) {
	return (
		<div className={`wsc wsc-${scene.id} ${variant}`} style={variant === "card" ? { background: scene.card.sky } : undefined} aria-hidden>
			{scene.fx.map((fx) => (
				<span key={fx} className={`wsc-fx wsc-${fx}`} />
			))}
		</div>
	);
}

/** CardFrame `backdrop` for a card on this scene's sky: the layers and the text palette that reads on them. */
export function sceneBackdrop(scene: Scene): { layer: ReactNode; vars: CSSProperties; dark: boolean } {
	return {
		layer: <WeatherScene scene={scene} />,
		vars: (cardPalette(scene.card.base, pageTheme(), scene.card.dark) ?? {}) as CSSProperties,
		dark: scene.card.dark,
	};
}

export function useLiveSceneId(): string {
	return useSyncExternalStore(onLiveScene, liveSceneId);
}

/** Re-check the sky this often (the weather itself is cached for 30 minutes; night falls on the clock). */
const REFRESH_MS = 10 * 60_000;

/**
 * 实时天气 wallpaper: keeps the live scene in step with the user's city and draws its moving layers over the sky
 * gradient that appearance.ts sets as the wallpaper.
 */
export function WeatherSky() {
	const { city } = useSettings();
	const id = useLiveSceneId();
	const scene = useMemo(() => sceneById(id), [id]);

	useEffect(() => {
		const ctrl = new AbortController();
		let timer: ReturnType<typeof setTimeout> | undefined;
		const update = async () => {
			try {
				const weather = await getWeather(city, { signal: ctrl.signal });
				setLiveScene(sceneOf(weather.code, isNight()).id);
			} catch {
				/* offline or unknown city: keep the last sky */
			}
			if (!ctrl.signal.aborted) timer = setTimeout(update, REFRESH_MS);
		};
		void update();
		return () => {
			ctrl.abort();
			clearTimeout(timer);
		};
	}, [city]);

	return <WeatherScene scene={scene} variant="page" />;
}
