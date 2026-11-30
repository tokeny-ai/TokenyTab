// Animated atmospheric sky for weather scenes (shared/features/weatherScene.ts): used behind the 天气 card and
// as the full-screen 实时天气 wallpaper. Rendered on a single lightweight Canvas 2D layer with:
// - Rain / Storm: 3-depth tapered rain streaks, drifting atmospheric rain curtains, splash mist, and
//   optical glass-window raindrops with gravity trails (page wallpaper).
// - Snow: distant flurries, pre-rendered rotating hexagonal crystal snowflakes, foreground bokeh flakes,
//   and drifting winter mist.
// - Sun / Stars / Moon / Clouds / Fog: volumetric rays, multi-magnitude twinkling stars + rare meteor,
//   crescent moon halo, layered organic clouds, and silk fog ribbons.
// Respects 减少动画 and pauses automatically when the tab is hidden.
import { type CSSProperties, type ReactNode, useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { cardPalette, pageTheme } from "../../shared/cardColor";
import { getWeather } from "../../shared/features/weather";
import { isNight, liveSceneId, onLiveScene, type SceneFx, sceneById, sceneOf, setLiveScene, type WeatherScene as Scene } from "../../shared/features/weatherScene";
import { useSettings } from "../hooks";
import { useShell } from "../shell/context";
import "./weatherScene.css";

function mulberry32(seed: number) {
	let a = seed >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = Math.imul(a ^ (a >>> 15), 1 | a);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

function hashSeed(str: string): number {
	let h = 2166136261;
	for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
	return h >>> 0;
}

function isMotionReduced(): boolean {
	if (document.documentElement.dataset.motion === "reduced") return true;
	return matchMedia("(prefers-reduced-motion: reduce)").matches;
}

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

interface Star {
	x: number;
	y: number;
	r: number;
	base: number;
	phase: number;
	speed: number;
	color: string;
	sparkle: boolean;
}

interface Meteor {
	x: number;
	y: number;
	vx: number;
	vy: number;
	life: number;
	maxLife: number;
}

interface Cloud {
	x: number;
	y: number;
	w: number;
	h: number;
	speed: number;
	alpha: number;
	layer: 0 | 1;
}

interface FogBand {
	x: number;
	y: number;
	rx: number;
	ry: number;
	speed: number;
	alpha: number;
	phase: number;
}

interface RainCurtain {
	x: number;
	w: number;
	speed: number;
	alpha: number;
	phase: number;
}

interface Raindrop {
	x: number;
	y: number;
	len: number;
	vx: number;
	vy: number;
	alpha: number;
	width: number;
	depth: number;
}

interface Splash {
	x: number;
	y: number;
	vx: number;
	vy: number;
	r: number;
	life: number;
	maxLife: number;
}

/** Optical droplet clinging to or slowly gliding down the glass viewport. */
interface GlassDrop {
	x: number;
	y: number;
	r: number;
	elongation: number;
	moving: boolean;
	vy: number;
	wobble: number;
	phase: number;
	pauseLeft: number;
	trailTimer: number;
}

interface TrailBead {
	x: number;
	y: number;
	r: number;
	alpha: number;
}

interface Snowflake {
	x: number;
	y: number;
	r: number;
	vy: number;
	vx: number;
	amp: number;
	freq: number;
	phase: number;
	alpha: number;
	kind: "dust" | "crystal" | "bokeh";
	spriteIdx: number;
	angle: number;
	spin: number;
}

interface SunMote {
	x: number;
	y: number;
	r: number;
	vx: number;
	vy: number;
	phase: number;
	alpha: number;
}

interface Lightning {
	nextAt: number;
	activeUntil: number;
	startedAt: number;
	x: number;
	y: number;
	bolts: [number, number][][];
	strength: number;
}

function makeBolt(x: number, y: number, h: number, rand: () => number): [number, number][][] {
	const main: [number, number][] = [[x, y]];
	const branches: [number, number][][] = [];
	let cx = x;
	let cy = y;
	const steps = 11;
	for (let i = 1; i <= steps; i++) {
		cx += (rand() - 0.45) * 48;
		cy += (h / steps) * (0.72 + rand() * 0.56);
		main.push([cx, cy]);
		if (i > 2 && i < 9 && rand() < 0.42) {
			const br: [number, number][] = [[cx, cy]];
			let bx = cx;
			let by = cy;
			const dir = rand() < 0.5 ? -1 : 1;
			for (let j = 0; j < 4; j++) {
				bx += dir * (14 + rand() * 24);
				by += 18 + rand() * 26;
				br.push([bx, by]);
			}
			branches.push(br);
		}
	}
	return [main, ...branches];
}

function buildMoonCanvas(radius: number): HTMLCanvasElement {
	const pad = 4;
	const size = Math.ceil((radius + pad) * 2);
	const c = document.createElement("canvas");
	c.width = size;
	c.height = size;
	const g = c.getContext("2d")!;
	const cx = size / 2;
	const cy = size / 2;

	const disc = g.createRadialGradient(cx - radius * 0.2, cy - radius * 0.2, radius * 0.1, cx, cy, radius);
	disc.addColorStop(0, "#fffdf5");
	disc.addColorStop(0.75, "#f5eed6");
	disc.addColorStop(1, "#dfd5b6");
	g.fillStyle = disc;
	g.beginPath();
	g.arc(cx, cy, radius, 0, Math.PI * 2);
	g.fill();

	g.globalCompositeOperation = "destination-out";
	g.filter = `blur(${Math.max(0.8, radius * 0.04)}px)`;
	g.fillStyle = "#000";
	g.beginPath();
	g.arc(cx - radius * 0.44, cy - radius * 0.2, radius * 0.88, 0, Math.PI * 2);
	g.fill();
	return c;
}

/** Pre-rendered hexagonal snow crystal sprite (3 delicate variations; soft cool shadow keeps crystals crisp on light day skies). */
function buildCrystalSprite(variant: 0 | 1 | 2, softShadow: boolean): HTMLCanvasElement {
	const size = 64;
	const c = document.createElement("canvas");
	c.width = size;
	c.height = size;
	const g = c.getContext("2d")!;
	const cx = size / 2;
	const cy = size / 2;
	const R = 24;

	// Soft icy halo around the crystal core
	const halo = g.createRadialGradient(cx, cy, 0, cx, cy, R * 1.15);
	halo.addColorStop(0, "rgba(255, 255, 255, 0.6)");
	halo.addColorStop(0.45, "rgba(230, 244, 255, 0.18)");
	halo.addColorStop(1, "rgba(230, 244, 255, 0)");
	g.fillStyle = halo;
	g.beginPath();
	g.arc(cx, cy, R * 1.15, 0, Math.PI * 2);
	g.fill();

	g.translate(cx, cy);
	if (softShadow) {
		g.shadowColor = "rgba(52, 92, 142, 0.34)";
		g.shadowBlur = 4;
		g.shadowOffsetY = 1;
	}
	g.strokeStyle = "rgba(255, 255, 255, 0.96)";
	g.lineCap = "round";

	for (let i = 0; i < 6; i++) {
		g.save();
		g.rotate((i * Math.PI) / 3);
		g.lineWidth = variant === 2 ? 2.1 : 1.7;
		g.beginPath();
		g.moveTo(0, 0);
		g.lineTo(0, -R);
		g.stroke();

		// Delicate dendritic side branches
		g.lineWidth = variant === 2 ? 1.5 : 1.25;
		const branches = variant === 0 ? [0.42, 0.72] : variant === 1 ? [0.35, 0.6, 0.82] : [0.5, 0.76];
		for (const pos of branches) {
			const y = -R * pos;
			const len = R * (variant === 1 ? 0.28 : 0.34) * (1.15 - pos * 0.55);
			g.beginPath();
			g.moveTo(0, y);
			g.lineTo(-len * 0.78, y - len * 0.62);
			g.moveTo(0, y);
			g.lineTo(len * 0.78, y - len * 0.62);
			g.stroke();
		}
		if (variant === 2) {
			// Inner hexagonal ring
			g.lineWidth = 1.2;
			g.beginPath();
			g.moveTo(-4, -8);
			g.lineTo(4, -8);
			g.stroke();
		}
		g.restore();
	}

	g.fillStyle = "#ffffff";
	g.beginPath();
	g.arc(0, 0, 2.2, 0, Math.PI * 2);
	g.fill();
	return c;
}

/** Soft pre-blurred bokeh snow sprite (zero hard edges). */
function buildBokehSprite(): HTMLCanvasElement {
	const size = 64;
	const c = document.createElement("canvas");
	c.width = size;
	c.height = size;
	const g = c.getContext("2d")!;
	const cx = size / 2;
	const rad = 28;
	const grad = g.createRadialGradient(cx, cx, 0, cx, cx, rad);
	grad.addColorStop(0, "rgba(255, 255, 255, 0.85)");
	grad.addColorStop(0.45, "rgba(240, 248, 255, 0.55)");
	grad.addColorStop(0.78, "rgba(218, 236, 255, 0.18)");
	grad.addColorStop(1, "rgba(218, 236, 255, 0)");
	g.fillStyle = grad;
	g.beginPath();
	g.arc(cx, cx, rad, 0, Math.PI * 2);
	g.fill();
	return c;
}

/** Draw a realistic optical glass raindrop (contact shadow + sky refraction + lower caustic + crisp specular). */
function drawGlassDrop(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, elongation: number, night: boolean, alpha = 1) {
	ctx.save();
	ctx.globalAlpha = alpha;
	ctx.translate(x, y);
	ctx.scale(1, elongation);

	// 1. Soft directional drop shadow underneath (gives unmistakable 3D dome depth on glass)
	const sh = ctx.createRadialGradient(r * 0.22, r * 0.42, r * 0.1, r * 0.22, r * 0.42, r * 1.6);
	sh.addColorStop(0, night ? "rgba(2, 6, 16, 0.62)" : "rgba(12, 26, 48, 0.38)");
	sh.addColorStop(1, "rgba(0, 0, 0, 0)");
	ctx.fillStyle = sh;
	ctx.beginPath();
	ctx.arc(r * 0.22, r * 0.42, r * 1.6, 0, Math.PI * 2);
	ctx.fill();

	// 2. Refracted droplet body (dark inverted top sky, luminous lower caustic)
	const body = ctx.createRadialGradient(0, r * 0.45, r * 0.08, 0, 0, r);
	body.addColorStop(0, night ? "rgba(215, 236, 255, 0.68)" : "rgba(248, 252, 255, 0.78)");
	body.addColorStop(0.52, night ? "rgba(110, 146, 196, 0.24)" : "rgba(166, 200, 234, 0.28)");
	body.addColorStop(1, night ? "rgba(12, 22, 42, 0.46)" : "rgba(38, 62, 94, 0.34)");
	ctx.fillStyle = body;
	ctx.beginPath();
	ctx.arc(0, 0, r, 0, Math.PI * 2);
	ctx.fill();

	// 3. Subtle bright lower meniscus rim
	ctx.strokeStyle = night ? "rgba(224, 240, 255, 0.52)" : "rgba(255, 255, 255, 0.68)";
	ctx.lineWidth = Math.max(0.75, r * 0.14);
	ctx.beginPath();
	ctx.arc(0, 0, r * 0.9, 0.24 * Math.PI, 0.84 * Math.PI);
	ctx.stroke();

	// 4. Crisp upper-left specular highlight
	ctx.fillStyle = night ? "rgba(244, 250, 255, 0.88)" : "rgba(255, 255, 255, 0.96)";
	ctx.beginPath();
	ctx.arc(-r * 0.32, -r * 0.34, Math.max(0.9, r * 0.24), 0, Math.PI * 2);
	ctx.fill();

	ctx.restore();
}

/** Soft pre-blurred organic cloud texture with generous padding so edges never clip into straight lines. */
function buildCloudSprite(r: number, g: number, b: number, highlightRgb?: [number, number, number]): HTMLCanvasElement {
	const w = 320;
	const h = 180;
	const c = document.createElement("canvas");
	c.width = w;
	c.height = h;
	const ctx = c.getContext("2d")!;
	// Every puff stays strictly inside [0.08..0.92] so its radial gradient reaches alpha=0 well before canvas edges.
	const puffs: [number, number, number, number, number][] = [
		[0.3, 0.56, 0.17, 0.24, 0.48],
		[0.43, 0.46, 0.19, 0.29, 0.66],
		[0.57, 0.44, 0.2, 0.3, 0.72],
		[0.7, 0.54, 0.17, 0.25, 0.54],
		[0.5, 0.58, 0.28, 0.22, 0.56],
	];
	const hr = highlightRgb ? highlightRgb[0] : Math.min(255, r + 24);
	const hg = highlightRgb ? highlightRgb[1] : Math.min(255, g + 24);
	const hb = highlightRgb ? highlightRgb[2] : Math.min(255, b + 24);
	for (const [px, py, rx, ry, a] of puffs) {
		ctx.save();
		ctx.translate(px * w, py * h);
		ctx.scale(1, (ry * h) / (rx * w));
		const rad = rx * w;
		const grad = ctx.createRadialGradient(0, -rad * 0.12, rad * 0.04, 0, 0, rad);
		grad.addColorStop(0, `rgba(${hr},${hg},${hb},${a})`);
		grad.addColorStop(0.5, `rgba(${r},${g},${b},${a * 0.52})`);
		grad.addColorStop(0.85, `rgba(${r},${g},${b},${a * 0.12})`);
		grad.addColorStop(1, `rgba(${r},${g},${b},0)`);
		ctx.fillStyle = grad;
		ctx.beginPath();
		ctx.arc(0, 0, rad, 0, Math.PI * 2);
		ctx.fill();
		ctx.restore();
	}
	return c;
}

function WeatherCanvas({ scene, variant }: { scene: Scene; variant: "card" | "page" }) {
	const canvasRef = useRef<HTMLCanvasElement>(null);

	useEffect(() => {
		const canvas = canvasRef.current;
		if (!canvas) return;
		const ctx = canvas.getContext("2d");
		if (!ctx) return;

		const fxSet = new Set<SceneFx>(scene.fx);
		const isPage = variant === "page";
		const isNightScene = scene.id.endsWith("-night") || scene.id === "storm";
		const isStorm = scene.id === "storm";

		let width = 0;
		let height = 0;
		let dpr = 1;
		let elapsed = 0;

		let stars: Star[] = [];
		let meteor: Meteor | null = null;
		let nextMeteorAt = 4;
		let clouds: Cloud[] = [];
		let fogBands: FogBand[] = [];
		let curtains: RainCurtain[] = [];
		let drops: Raindrop[] = [];
		let splashes: Splash[] = [];
		let glassDrops: GlassDrop[] = [];
		let trailBeads: TrailBead[] = [];
		let flakes: Snowflake[] = [];
		let motes: SunMote[] = [];
		let moonImg: HTMLCanvasElement | null = null;
		let cloudSprite: HTMLCanvasElement | null = null;
		let cloudSpriteDark: HTMLCanvasElement | null = null;
		let crystalSprites: HTMLCanvasElement[] = [];
		let bokehSprite: HTMLCanvasElement | null = null;
		let lightning: Lightning = { nextAt: 3.5, activeUntil: 0, startedAt: 0, x: 0, y: 0, bolts: [], strength: 0 };

		const initScene = () => {
			const rand = mulberry32(hashSeed(`${scene.id}:${variant}`));

			// ── Stars (also subtle cold stars in snow-night!) ──
			stars = [];
			const showStars = fxSet.has("stars") || scene.id === "snow-night";
			if (showStars) {
				const count = scene.id === "snow-night" ? (isPage ? 65 : 20) : isPage ? 160 : 46;
				const palette = ["#ffffff", "#ffffff", "#e2edff", "#cde0ff", "#fff2d6"];
				for (let i = 0; i < count; i++) {
					const mag = Math.pow(rand(), 3.2);
					const r = (isPage ? 0.55 : 0.45) + mag * (isPage ? 1.85 : 1.15);
					const y = Math.pow(rand(), 1.35) * height * (scene.id === "snow-night" ? 0.58 : 0.86);
					stars.push({
						x: rand() * width,
						y,
						r,
						base: (scene.id === "snow-night" ? 0.16 : 0.25) + mag * 0.65 + rand() * 0.15,
						phase: rand() * Math.PI * 2,
						speed: 0.6 + rand() * 1.6,
						color: palette[Math.floor(rand() * palette.length)],
						sparkle: mag > 0.72 && scene.id !== "snow-night",
					});
				}
				nextMeteorAt = 5 + rand() * 9;
			}

			// ── Moon ──
			moonImg = fxSet.has("moon") ? buildMoonCanvas(isPage ? clamp(Math.min(width, height) * 0.036, 22, 34) : clamp(Math.min(width, height) * 0.085, 11, 16)) : null;

			// ── Sun ambient dust motes ──
			motes = [];
			if (fxSet.has("sun")) {
				const count = isPage ? 26 : 9;
				for (let i = 0; i < count; i++) {
					motes.push({
						x: width * (0.3 + rand() * 0.7),
						y: height * rand() * 0.75,
						r: (isPage ? 1.2 : 0.9) + rand() * (isPage ? 2.6 : 1.5),
						vx: -3 - rand() * 5,
						vy: 1.5 + rand() * 3.5,
						phase: rand() * Math.PI * 2,
						alpha: 0.12 + rand() * 0.22,
					});
				}
			}

			// ── Volumetric clouds ──
			clouds = [];
			const hasClouds = fxSet.has("clouds") || fxSet.has("clouds-dim") || fxSet.has("clouds-heavy");
			if (hasClouds) {
				if (fxSet.has("clouds-heavy")) {
					cloudSprite = isNightScene ? buildCloudSprite(36, 48, 72, [76, 98, 134]) : buildCloudSprite(132, 152, 178, [196, 212, 230]);
					cloudSpriteDark = isNightScene ? buildCloudSprite(18, 26, 42, [46, 62, 90]) : buildCloudSprite(68, 86, 112, [118, 138, 164]);
				} else if (fxSet.has("clouds-dim")) {
					cloudSprite = buildCloudSprite(126, 146, 186, [176, 196, 232]);
					cloudSpriteDark = buildCloudSprite(68, 84, 118, [112, 130, 166]);
				} else {
					cloudSprite = buildCloudSprite(246, 250, 255, [255, 255, 255]);
					cloudSpriteDark = buildCloudSprite(214, 226, 242, [242, 248, 255]);
				}
				const count = fxSet.has("clouds-heavy") ? (isPage ? 12 : 6) : isPage ? 8 : 5;
				for (let i = 0; i < count; i++) {
					const layerIdx: 0 | 1 = i < count / 2 ? 0 : 1;
					const w = width * (layerIdx === 0 ? 0.36 + rand() * 0.24 : 0.46 + rand() * 0.32);
					const h = w * (0.42 + rand() * 0.14);
					const maxY = fxSet.has("clouds-heavy") ? height * 0.36 : height * 0.54;
					clouds.push({
						x: rand() * (width + w) - w * 0.5,
						y: -h * 0.38 + rand() * maxY,
						w,
						h,
						speed: (layerIdx === 0 ? 3.5 : 8.0) * (isPage ? 1 : 0.45) * (0.75 + rand() * 0.5),
						alpha: fxSet.has("clouds-dim")
							? layerIdx === 0
								? 0.2
								: 0.28
							: fxSet.has("clouds-heavy")
								? layerIdx === 0
									? 0.52
									: 0.68
								: layerIdx === 0
									? 0.42
									: 0.58,
						layer: layerIdx,
					});
				}
			}

			// ── Drifting fog bands (also gentle winter mist in snow!) ──
			fogBands = [];
			if (fxSet.has("fog") || (fxSet.has("snow") && isPage)) {
				const snowMist = !fxSet.has("fog");
				const count = snowMist ? 4 : isPage ? 7 : 4;
				for (let i = 0; i < count; i++) {
					const rx = width * (0.45 + rand() * 0.48);
					const ry = height * (snowMist ? 0.14 + rand() * 0.1 : 0.14 + rand() * 0.16);
					fogBands.push({
						x: rand() * (width + rx) - rx * 0.5,
						y: snowMist ? height * (0.64 + (i / count) * 0.34) : height * (0.18 + (i / count) * 0.72),
						rx,
						ry,
						speed: (snowMist ? 1 : i % 2 === 0 ? 1 : -1) * (6 + rand() * 9) * (isPage ? 1 : 0.4),
						alpha: snowMist ? (isNightScene ? 0.08 : 0.18) : (isNightScene ? 0.14 : 0.32) + rand() * (isNightScene ? 0.08 : 0.16),
						phase: rand() * Math.PI * 2,
					});
				}
			}

			// ── Rain: atmospheric curtains + 3-depth streaks + splash micro-beads + optical glass raindrops ──
			curtains = [];
			drops = [];
			splashes = [];
			glassDrops = [];
			trailBeads = [];
			if (fxSet.has("rain") || fxSet.has("drizzle")) {
				const isDrizzle = fxSet.has("drizzle") && !fxSet.has("rain");
				const windRatio = isStorm ? -0.28 : isDrizzle ? -0.12 : -0.19;

				// Distant rain curtains (sweeping translucent shower sheets)
				if (isPage) {
					const cCount = isDrizzle ? 3 : 5;
					for (let i = 0; i < cCount; i++) {
						curtains.push({
							x: rand() * width,
							w: width * (0.18 + rand() * 0.24),
							speed: -(12 + rand() * 18),
							alpha: (isDrizzle ? 0.04 : 0.07) + rand() * 0.05,
							phase: rand() * Math.PI * 2,
						});
					}
				}

				// 3-depth rain streaks (clearly legible luminous strokes across day & night skies)
				const count = isDrizzle ? (isPage ? 120 : 40) : isStorm ? (isPage ? 240 : 78) : isPage ? 190 : 64;
				for (let i = 0; i < count; i++) {
					const depth = Math.pow(rand(), 1.2);
					const vy = (isDrizzle ? 310 : isStorm ? 780 : 620) * (0.5 + depth * 0.85) * (isPage ? 1 : 0.65);
					const len = (isDrizzle ? 22 : isStorm ? 56 : 44) * (0.55 + depth * 1.1) * (isPage ? 1 : 0.58);
					drops.push({
						x: rand() * (width + 260) - 60,
						y: rand() * height,
						len,
						vx: vy * windRatio,
						vy,
						alpha: (isPage ? 0.3 : 0.32) + depth * (isDrizzle ? 0.34 : 0.52),
						width: (isDrizzle ? 0.85 : 1.05) + depth * (isDrizzle ? 0.75 : 1.35),
						depth,
					});
				}

				// Optical glass-window droplets (page wallpaper only, framing the glass with natural depth)
				if (isPage) {
					const staticCount = isDrizzle ? 44 : 68;
					for (let i = 0; i < staticCount; i++) {
						const gx = rand();
						glassDrops.push({
							x: gx * width,
							y: rand() * height * 0.94,
							r: 2.2 + Math.pow(rand(), 1.65) * 4.8,
							elongation: 1.06 + rand() * 0.2,
							moving: false,
							vy: 0,
							wobble: 0,
							phase: rand() * Math.PI * 2,
							pauseLeft: 0,
							trailTimer: 0,
						});
					}
					const sliderCount = isDrizzle ? 6 : isStorm ? 12 : 10;
					for (let i = 0; i < sliderCount; i++) {
						glassDrops.push({
							x: (0.04 + rand() * 0.92) * width,
							y: rand() * height * 0.82,
							r: 4.8 + rand() * 3.4,
							elongation: 1.28 + rand() * 0.2,
							moving: true,
							vy: 18 + rand() * 32,
							wobble: (rand() - 0.5) * 12,
							phase: rand() * Math.PI * 2,
							pauseLeft: rand() * 2.0,
							trailTimer: 0,
						});
					}
				}
			}

			// ── Snow: distant flurries + rotating hexagonal crystals + foreground bokeh flakes ──
			flakes = [];
			if (fxSet.has("snow")) {
				const lightSky = isPage && !isNightScene;
				crystalSprites = [buildCrystalSprite(0, lightSky), buildCrystalSprite(1, lightSky), buildCrystalSprite(2, lightSky)];
				if (!bokehSprite) {
					bokehSprite = buildBokehSprite();
				}
				const total = isPage ? 175 : 58;
				for (let i = 0; i < total; i++) {
					const roll = rand();
					if (roll < 0.44) {
						// Distant fine snow dust
						const d = rand();
						flakes.push({
							x: rand() * width,
							y: rand() * height,
							r: (isPage ? 1.4 : 1.0) + d * (isPage ? 2.1 : 1.2),
							vy: (22 + d * 28) * (isPage ? 1 : 0.65),
							vx: (8 + rand() * 14) * (isPage ? 1 : 0.55),
							amp: 8 + rand() * 12,
							freq: 0.45 + rand() * 0.65,
							phase: rand() * Math.PI * 2,
							alpha: 0.52 + d * 0.38,
							kind: "dust",
							spriteIdx: 0,
							angle: 0,
							spin: 0,
						});
					} else if (roll < 0.84) {
						// Mid-ground crystalline hexagonal snowflakes (clearly readable & gently spinning)
						const d = rand();
						flakes.push({
							x: rand() * width,
							y: rand() * height,
							r: (isPage ? 8.5 : 4.5) + d * (isPage ? 12.5 : 5.5),
							vy: (30 + d * 42) * (isPage ? 1 : 0.65),
							vx: (10 + rand() * 18) * (isPage ? 1 : 0.5),
							amp: (14 + d * 26) * (isPage ? 1 : 0.55),
							freq: 0.38 + rand() * 0.55,
							phase: rand() * Math.PI * 2,
							alpha: 0.68 + d * 0.28,
							kind: "crystal",
							spriteIdx: Math.floor(rand() * 3),
							angle: rand() * Math.PI * 2,
							spin: (rand() < 0.5 ? -1 : 1) * (0.28 + rand() * 0.7),
						});
					} else {
						// Foreground shallow-depth-of-field bokeh flakes
						const d = rand();
						flakes.push({
							x: rand() * width,
							y: rand() * height,
							r: (isPage ? 15 : 7) + d * (isPage ? 20 : 7),
							vy: (48 + d * 48) * (isPage ? 1 : 0.65),
							vx: (14 + rand() * 20) * (isPage ? 1 : 0.5),
							amp: (20 + d * 28) * (isPage ? 1 : 0.5),
							freq: 0.3 + rand() * 0.4,
							phase: rand() * Math.PI * 2,
							alpha: 0.28 + d * 0.22,
							kind: "bokeh",
							spriteIdx: 0,
							angle: 0,
							spin: 0,
						});
					}
				}
			}

			lightning = { nextAt: 2.5 + rand() * 4.5, activeUntil: 0, startedAt: 0, x: width * 0.5, y: 0, bolts: [], strength: 0 };
		};

		const resize = () => {
			const rect = canvas.getBoundingClientRect();
			width = Math.max(1, Math.round(rect.width));
			height = Math.max(1, Math.round(rect.height));
			dpr = Math.min(window.devicePixelRatio || 1, isPage ? 1.5 : 2);
			canvas.width = Math.round(width * dpr);
			canvas.height = Math.round(height * dpr);
			ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
			initScene();
			renderFrame(elapsed, 0);
		};

		const renderFrame = (t: number, dt: number) => {
			ctx.clearRect(0, 0, width, height);

			// 1. Stars + subtle Milky Way + rare shooting star
			if (stars.length) {
				if (isPage && fxSet.has("stars")) {
					ctx.save();
					ctx.translate(width * 0.56, height * 0.32);
					ctx.rotate(-0.42);
					const mw = ctx.createRadialGradient(0, 0, 10, 0, 0, Math.max(width, height) * 0.52);
					mw.addColorStop(0, "rgba(155, 182, 245, 0.08)");
					mw.addColorStop(0.45, "rgba(116, 140, 212, 0.035)");
					mw.addColorStop(1, "rgba(116, 140, 212, 0)");
					ctx.scale(1.9, 0.42);
					ctx.fillStyle = mw;
					ctx.beginPath();
					ctx.arc(0, 0, Math.max(width, height) * 0.52, 0, Math.PI * 2);
					ctx.fill();
					ctx.restore();
				}
				for (const s of stars) {
					const tw = 0.55 + 0.45 * Math.sin(t * s.speed + s.phase);
					const a = s.base * tw;
					ctx.globalAlpha = a;
					ctx.fillStyle = s.color;
					ctx.beginPath();
					ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
					ctx.fill();
					if (s.sparkle && tw > 0.7) {
						ctx.globalAlpha = a * 0.35;
						ctx.strokeStyle = s.color;
						ctx.lineWidth = 0.7;
						const arm = s.r * 3.2;
						ctx.beginPath();
						ctx.moveTo(s.x - arm, s.y);
						ctx.lineTo(s.x + arm, s.y);
						ctx.moveTo(s.x, s.y - arm);
						ctx.lineTo(s.x, s.y + arm);
						ctx.stroke();
					}
				}
				ctx.globalAlpha = 1;

				if (isPage && fxSet.has("stars") && dt > 0) {
					if (!meteor && t >= nextMeteorAt) {
						meteor = {
							x: width * (0.2 + Math.random() * 0.65),
							y: height * (0.04 + Math.random() * 0.25),
							vx: -(380 + Math.random() * 240),
							vy: 150 + Math.random() * 110,
							life: 0,
							maxLife: 0.7 + Math.random() * 0.4,
						};
						nextMeteorAt = t + 10 + Math.random() * 12;
					}
					if (meteor) {
						meteor.life += dt;
						meteor.x += meteor.vx * dt;
						meteor.y += meteor.vy * dt;
						const p = meteor.life / meteor.maxLife;
						if (p >= 1) {
							meteor = null;
						} else {
							const fade = Math.sin(p * Math.PI);
							const tailX = meteor.x - meteor.vx * 0.16;
							const tailY = meteor.y - meteor.vy * 0.16;
							const g = ctx.createLinearGradient(meteor.x, meteor.y, tailX, tailY);
							g.addColorStop(0, `rgba(255, 252, 240, ${0.85 * fade})`);
							g.addColorStop(1, "rgba(190, 215, 255, 0)");
							ctx.strokeStyle = g;
							ctx.lineWidth = 1.6;
							ctx.lineCap = "round";
							ctx.beginPath();
							ctx.moveTo(meteor.x, meteor.y);
							ctx.lineTo(tailX, tailY);
							ctx.stroke();
						}
					}
				}
			}

			// 2. Moon
			if (fxSet.has("moon") && moonImg) {
				const mx = width * (isPage ? 0.82 : 0.85);
				const my = height * (isPage ? 0.15 : 0.2);
				const haloR = moonImg.width * (isPage ? 3.8 : 2.6);
				const pulse = 0.94 + 0.06 * Math.sin(t * 0.45);
				const halo = ctx.createRadialGradient(mx, my, moonImg.width * 0.15, mx, my, haloR * pulse);
				halo.addColorStop(0, "rgba(235, 242, 255, 0.24)");
				halo.addColorStop(0.35, "rgba(182, 206, 255, 0.08)");
				halo.addColorStop(1, "rgba(182, 206, 255, 0)");
				ctx.fillStyle = halo;
				ctx.beginPath();
				ctx.arc(mx, my, haloR * pulse, 0, Math.PI * 2);
				ctx.fill();
				ctx.drawImage(moonImg, mx - moonImg.width / 2, my - moonImg.height / 2);
			}

			// 3. Sun
			if (fxSet.has("sun")) {
				const sx = width * (isPage ? 0.86 : 0.89);
				const sy = height * (isPage ? 0.08 : 0.06);
				const breath = 0.95 + 0.05 * Math.sin(t * 0.55);
				const maxR = Math.max(width, height) * (isPage ? 0.46 : 0.62) * breath;

				ctx.save();
				ctx.translate(sx, sy);
				const rayCount = isPage ? 6 : 4;
				for (let i = 0; i < rayCount; i++) {
					const angle = 2.05 + i * 0.22 + Math.sin(t * 0.22 + i * 1.4) * 0.035;
					const spread = 0.055 + (i % 2) * 0.03;
					const len = maxR * (0.95 + (i % 3) * 0.22);
					const rayAlpha = (isPage ? 0.075 : 0.09) * (0.7 + 0.3 * Math.sin(t * 0.4 + i));
					const rg = ctx.createRadialGradient(0, 0, 0, 0, 0, len);
					rg.addColorStop(0, `rgba(255, 248, 220, ${rayAlpha})`);
					rg.addColorStop(0.55, `rgba(255, 236, 178, ${rayAlpha * 0.35})`);
					rg.addColorStop(1, "rgba(255, 236, 178, 0)");
					ctx.fillStyle = rg;
					ctx.beginPath();
					ctx.moveTo(0, 0);
					ctx.arc(0, 0, len, angle - spread, angle + spread);
					ctx.closePath();
					ctx.fill();
				}
				ctx.restore();

				const bloom = ctx.createRadialGradient(sx, sy, 0, sx, sy, maxR * 0.85);
				bloom.addColorStop(0, "rgba(255, 252, 234, 0.72)");
				bloom.addColorStop(0.14, "rgba(255, 240, 184, 0.36)");
				bloom.addColorStop(0.42, "rgba(255, 226, 152, 0.1)");
				bloom.addColorStop(1, "rgba(255, 226, 152, 0)");
				ctx.fillStyle = bloom;
				ctx.beginPath();
				ctx.arc(sx, sy, maxR * 0.85, 0, Math.PI * 2);
				ctx.fill();

				for (const m of motes) {
					m.x += m.vx * dt;
					m.y += m.vy * dt;
					if (m.x < -10) m.x = width + 10;
					if (m.y > height + 10) m.y = -10;
					const a = m.alpha * (0.5 + 0.5 * Math.sin(t * 0.9 + m.phase));
					const mg = ctx.createRadialGradient(m.x, m.y, 0, m.x, m.y, m.r * 2.2);
					mg.addColorStop(0, `rgba(255, 250, 225, ${a})`);
					mg.addColorStop(1, "rgba(255, 250, 225, 0)");
					ctx.fillStyle = mg;
					ctx.beginPath();
					ctx.arc(m.x, m.y, m.r * 2.2, 0, Math.PI * 2);
					ctx.fill();
				}
			}

			// 4. Organic drifting clouds
			if (clouds.length && cloudSprite && cloudSpriteDark) {
				for (const c of clouds) {
					c.x += c.speed * dt;
					if (c.x > width + c.w * 0.15) c.x = -c.w * 1.1;
					ctx.globalAlpha = c.alpha;
					ctx.drawImage(c.layer === 0 ? cloudSpriteDark : cloudSprite, c.x, c.y, c.w, c.h);
				}
				ctx.globalAlpha = 1;
			}

			// 5. Storm lightning
			if (fxSet.has("flash")) {
				if (dt > 0 && t >= lightning.nextAt) {
					const lx = width * (0.16 + Math.random() * 0.68);
					const ly = height * 0.02;
					lightning = {
						startedAt: t,
						activeUntil: t + 0.46,
						nextAt: t + (isPage ? 6.5 : 5.0) + Math.random() * 6.0,
						x: lx,
						y: ly,
						bolts: Math.random() < 0.8 ? makeBolt(lx, ly, height * (isPage ? 0.56 : 0.72), Math.random) : [],
						strength: 0.8 + Math.random() * 0.2,
					};
				}
				if (t >= lightning.startedAt && t <= lightning.activeUntil) {
					const p = (t - lightning.startedAt) / (lightning.activeUntil - lightning.startedAt);
					const pulse = p < 0.22 ? Math.sin((p / 0.22) * Math.PI) : p > 0.34 && p < 0.76 ? Math.sin(((p - 0.34) / 0.42) * Math.PI) * 0.68 : 0;
					if (pulse > 0.02) {
						const glowR = Math.max(width, height) * 0.62;
						const lg = ctx.createRadialGradient(lightning.x, lightning.y + height * 0.08, 0, lightning.x, lightning.y + height * 0.08, glowR);
						lg.addColorStop(0, `rgba(222, 236, 255, ${0.48 * pulse * lightning.strength})`);
						lg.addColorStop(0.45, `rgba(164, 194, 252, ${0.16 * pulse * lightning.strength})`);
						lg.addColorStop(1, "rgba(164, 194, 252, 0)");
						ctx.fillStyle = lg;
						ctx.fillRect(0, 0, width, height);

						if (lightning.bolts.length) {
							ctx.save();
							ctx.lineCap = "round";
							ctx.lineJoin = "round";
							lightning.bolts.forEach((pts, idx) => {
								ctx.strokeStyle = `rgba(240, 248, 255, ${(idx === 0 ? 0.88 : 0.45) * pulse})`;
								ctx.lineWidth = idx === 0 ? (isPage ? 2.1 : 1.3) : isPage ? 1.1 : 0.75;
								ctx.shadowColor = "rgba(170, 206, 255, 0.95)";
								ctx.shadowBlur = isPage ? 16 : 8;
								ctx.beginPath();
								pts.forEach(([px, py], i) => (i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py)));
								ctx.stroke();
							});
							ctx.restore();
						}
					}
				}
			}

			// 6. Soft drifting fog / winter mist ribbons
			if (fogBands.length) {
				const rgb = isNightScene ? "172, 196, 228" : "248, 252, 255";
				for (const f of fogBands) {
					f.x += f.speed * dt;
					if (f.speed > 0 && f.x - f.rx > width) f.x = -f.rx;
					if (f.speed < 0 && f.x + f.rx < 0) f.x = width + f.rx;
					const a = f.alpha * (0.8 + 0.2 * Math.sin(t * 0.35 + f.phase));
					ctx.save();
					ctx.translate(f.x, f.y);
					ctx.scale(1, f.ry / f.rx);
					const fg = ctx.createRadialGradient(0, 0, f.rx * 0.08, 0, 0, f.rx);
					fg.addColorStop(0, `rgba(${rgb}, ${a})`);
					fg.addColorStop(0.55, `rgba(${rgb}, ${a * 0.45})`);
					fg.addColorStop(1, `rgba(${rgb}, 0)`);
					ctx.fillStyle = fg;
					ctx.beginPath();
					ctx.arc(0, 0, f.rx, 0, Math.PI * 2);
					ctx.fill();
					ctx.restore();
				}
			}

			// 7. Rain: distant sweeping curtains + 3-depth streaks + bottom splashes + optical window droplets
			if (drops.length) {
				// 7a. Distant atmospheric rain curtains
				if (curtains.length) {
					for (const c of curtains) {
						c.x += c.speed * dt;
						if (c.x + c.w < -120) c.x = width + 120;
						const a = c.alpha * (0.75 + 0.25 * Math.sin(t * 0.5 + c.phase));
						ctx.save();
						ctx.translate(c.x, 0);
						ctx.transform(1, 0, -0.18, 1, 0, 0);
						const cg = ctx.createLinearGradient(0, 0, c.w, 0);
						cg.addColorStop(0, "rgba(215, 232, 250, 0)");
						cg.addColorStop(0.5, `rgba(215, 232, 250, ${a})`);
						cg.addColorStop(1, "rgba(215, 232, 250, 0)");
						ctx.fillStyle = cg;
						ctx.fillRect(0, 0, c.w, height);
						ctx.restore();
					}
				}

				// 7b. 3-depth tapered rain streaks
				ctx.lineCap = "round";
				for (const d of drops) {
					d.x += d.vx * dt;
					d.y += d.vy * dt;
					if (d.y - d.len > height) {
						// Spawn delicate bottom rebound splash for near-layer drops on the full page
						if (isPage && d.depth > 0.68 && splashes.length < 32 && dt > 0 && Math.random() < 0.45) {
							for (let k = 0; k < 2; k++) {
								splashes.push({
									x: d.x,
									y: height - 2 - Math.random() * 8,
									vx: (Math.random() - 0.5) * 42,
									vy: -(28 + Math.random() * 44),
									r: 0.9 + Math.random() * 1.1,
									life: 0,
									maxLife: 0.28 + Math.random() * 0.16,
								});
							}
						}
						d.y = -d.len - Math.random() * 50;
						d.x = Math.random() * (width + 260) - 60;
					}
					if (d.x < -80) d.x += width + 220;
					const speed = Math.hypot(d.vx, d.vy) || 1;
					const tx = d.x - (d.vx / speed) * d.len;
					const ty = d.y - (d.vy / speed) * d.len;
					const rg = ctx.createLinearGradient(tx, ty, d.x, d.y);
					if (isPage && !isNightScene) {
						// On bright daytime rain skies, blend subtle cool-slate refraction with luminous white tips
						rg.addColorStop(0, "rgba(72, 112, 158, 0)");
						rg.addColorStop(0.68, `rgba(92, 134, 182, ${d.alpha * 0.58})`);
						rg.addColorStop(1, `rgba(255, 255, 255, ${Math.min(0.95, d.alpha * 1.1)})`);
					} else {
						rg.addColorStop(0, "rgba(220, 236, 255, 0)");
						rg.addColorStop(0.75, `rgba(226, 240, 255, ${d.alpha * 0.72})`);
						rg.addColorStop(1, `rgba(244, 250, 255, ${d.alpha})`);
					}
					ctx.strokeStyle = rg;
					ctx.lineWidth = d.width;
					ctx.beginPath();
					ctx.moveTo(tx, ty);
					ctx.lineTo(d.x, d.y);
					ctx.stroke();
				}

				// 7c. Bottom rain mist & micro-splashes
				if (isPage) {
					const mist = ctx.createLinearGradient(0, height * 0.8, 0, height);
					mist.addColorStop(0, "rgba(205, 224, 245, 0)");
					mist.addColorStop(1, isNightScene ? "rgba(130, 162, 206, 0.12)" : "rgba(222, 236, 250, 0.24)");
					ctx.fillStyle = mist;
					ctx.fillRect(0, height * 0.8, width, height * 0.2);

					for (let i = splashes.length - 1; i >= 0; i--) {
						const sp = splashes[i];
						sp.life += dt;
						if (sp.life >= sp.maxLife) {
							splashes.splice(i, 1);
							continue;
						}
						sp.x += sp.vx * dt;
						sp.y += sp.vy * dt;
						sp.vy += 240 * dt;
						const fade = 1 - sp.life / sp.maxLife;
						ctx.fillStyle = `rgba(232, 244, 255, ${0.42 * fade})`;
						ctx.beginPath();
						ctx.arc(sp.x, sp.y, sp.r, 0, Math.PI * 2);
						ctx.fill();
					}

					// 7d. Optical glass-window droplets & gliding trails
					for (let i = trailBeads.length - 1; i >= 0; i--) {
						const b = trailBeads[i];
						b.alpha -= dt * 0.08;
						if (b.alpha <= 0.02) {
							trailBeads.splice(i, 1);
							continue;
						}
						drawGlassDrop(ctx, b.x, b.y, b.r, 1.05, isNightScene, b.alpha * 0.8);
					}
					for (const gd of glassDrops) {
						if (gd.moving && dt > 0) {
							if (gd.pauseLeft > 0) {
								gd.pauseLeft -= dt;
							} else {
								const stepSpeed = gd.vy * (0.55 + 0.45 * Math.sin(t * 2.2 + gd.phase));
								gd.y += stepSpeed * dt;
								gd.x += Math.sin(gd.y * 0.03 + gd.phase) * gd.wobble * dt;
								gd.trailTimer += stepSpeed * dt;
								if (gd.trailTimer > 16 && trailBeads.length < 70) {
									gd.trailTimer = 0;
									trailBeads.push({
										x: gd.x + (Math.random() - 0.5) * 1.5,
										y: gd.y - gd.r * 1.1,
										r: 0.9 + Math.random() * 1.3,
										alpha: 0.85,
									});
								}
								if (Math.random() < dt * 0.35) gd.pauseLeft = 0.5 + Math.random() * 1.8;
								if (gd.y - gd.r * 2 > height) {
									gd.y = -gd.r * 2 - Math.random() * 40;
									gd.x = (Math.random() < 0.5 ? 0.04 + Math.random() * 0.24 : 0.72 + Math.random() * 0.24) * width;
									gd.pauseLeft = 0.6 + Math.random() * 2.4;
								}
							}
						}
						drawGlassDrop(ctx, gd.x, gd.y, gd.r, gd.elongation, isNightScene, gd.moving ? 0.92 : 0.78);
					}
				}
			}

			// 8. Snow: distant dust + rotating hexagonal crystals + foreground bokeh flakes
			if (flakes.length) {
				for (const f of flakes) {
					f.y += f.vy * dt;
					f.x += (f.vx + Math.cos(t * f.freq + f.phase) * f.amp) * dt;
					f.angle += f.spin * dt;
					if (f.y - f.r * 2 > height) {
						f.y = -f.r * 2 - Math.random() * 30;
						f.x = Math.random() * width;
					}
					if (f.x < -f.r * 2 - 16) f.x = width + f.r * 2;
					if (f.x > width + f.r * 2 + 16) f.x = -f.r * 2;

					if (f.kind === "crystal" && crystalSprites[f.spriteIdx]) {
						ctx.save();
						ctx.globalAlpha = f.alpha;
						ctx.translate(f.x, f.y);
						ctx.rotate(f.angle);
						const d = f.r * 2;
						ctx.drawImage(crystalSprites[f.spriteIdx], -f.r, -f.r, d, d);
						ctx.restore();
					} else if (f.kind === "bokeh" && bokehSprite) {
						ctx.globalAlpha = f.alpha;
						const d = f.r * 2;
						ctx.drawImage(bokehSprite, f.x - f.r, f.y - f.r, d, d);
					} else {
						ctx.globalAlpha = f.alpha;
						ctx.fillStyle = "#ffffff";
						if (isPage && !isNightScene) {
							ctx.shadowColor = "rgba(62, 102, 152, 0.28)";
							ctx.shadowBlur = 3;
						}
						ctx.beginPath();
						ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
						ctx.fill();
						if (isPage && !isNightScene) {
							ctx.shadowColor = "transparent";
							ctx.shadowBlur = 0;
						}
					}
				}
				ctx.globalAlpha = 1;
			}
		};

		resize();
		const ro = new ResizeObserver(resize);
		ro.observe(canvas);

		let raf = 0;
		let last = performance.now();

		const loop = (now: number) => {
			raf = 0;
			if (document.hidden || isMotionReduced()) return;
			const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
			last = now;
			elapsed += dt;
			renderFrame(elapsed, dt);
			raf = requestAnimationFrame(loop);
		};

		const startOrDrawStatic = () => {
			if (raf) cancelAnimationFrame(raf);
			raf = 0;
			if (isMotionReduced()) {
				renderFrame(2.5, 0);
				return;
			}
			if (!document.hidden) {
				last = performance.now();
				raf = requestAnimationFrame(loop);
			}
		};

		const onVisibility = () => startOrDrawStatic();
		const mo = new MutationObserver(startOrDrawStatic);
		mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-motion"] });
		document.addEventListener("visibilitychange", onVisibility);

		startOrDrawStatic();

		return () => {
			if (raf) cancelAnimationFrame(raf);
			ro.disconnect();
			mo.disconnect();
			document.removeEventListener("visibilitychange", onVisibility);
		};
	}, [scene.id, variant]);

	return <canvas ref={canvasRef} className="wsc-canvas" aria-hidden />;
}

/** The sky & animated atmospheric canvas; `card` paints its own sky gradient, `page` layers over the wallpaper gradient. */
export function WeatherScene({ scene, variant = "card" }: { scene: Scene; variant?: "card" | "page" }) {
	return (
		<div className={`wsc wsc-${scene.id} wsc-${variant}`} style={variant === "card" ? { background: scene.card.sky } : undefined} aria-hidden>
			<WeatherCanvas scene={scene} variant={variant} />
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

const REFRESH_MS = 10 * 60_000;

/**
 * 实时天气 wallpaper: keeps the live scene in step with the user's city (or manual preview override in 外观)
 * and draws its moving atmospheric canvas over the sky gradient that appearance.ts sets as the wallpaper.
 */
export function WeatherSky() {
	const { city } = useSettings();
	const { appearance } = useShell();
	const liveId = useLiveSceneId();
	const activeId = appearance.weatherScene && appearance.weatherScene !== "auto" ? appearance.weatherScene : liveId;
	const scene = useMemo(() => sceneById(activeId), [activeId]);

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
