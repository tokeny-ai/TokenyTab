// Renderer for TokenyTab v3 RichCardSpec widgets: responsive 5-tier sizing, rich backdrops,
// 22 standard visual/interactive components, smooth SVG charts, and AI iteration trigger.
import { Check, Cloud, CloudDrizzle, CloudFog, CloudLightning, CloudRain, CloudSun, Minus, Pause, Play, Plus, RotateCcw, RotateCw, Snowflake, Sun, Trash2, WandSparkles, X } from "lucide-react";
import { Component, createElement, type CSSProperties, type ErrorInfo, type ReactNode, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { cardPalette, isDarkColor, luminance, parseColor } from "../../shared/cardColor";
import {
	type CardBackdrop,
	type CardBackdropPreset,
	type CardCheckItem,
	type CardEvalContext,
	type CardHabitItem,
	type CardListItem,
	type CardNode,
	type CardSizeTier,
	type CardTone,
	isNodeVisible,
	type RichCardSpec,
	resolveBodyForTier,
	resolveNumber,
	resolveSvgMarkup,
	resolveText,
	resolveValue,
	sizeTierFor,
} from "../../shared/cardDsl";
import { deleteWidget } from "../../shared/cards";
import { newId } from "../../shared/db";
import { bi } from "../../shared/i18n";
import type { Widget } from "../../shared/types";
import { Markdown } from "../components/Markdown";
import { Icon, type IconName } from "../shell/Icon";
import { CardFrame, IconButton, TONES, type Tone } from "./CardFrame";
import { useCanvas } from "./context";
import { Favicon } from "./parts";
import { type RichCardRuntime, useRichCardRuntime } from "./useRichCardRuntime";
import "./richWidget.css";

// ── Automatic Theme & Material Adaptation ───────────────────────────

interface HostAppearance {
	theme: "light" | "dark";
	cardStyle: "glass" | "solid" | "outline";
	hasWallpaper: boolean;
}

function readHostAppearance(): HostAppearance {
	if (typeof document === "undefined") return { theme: "light", cardStyle: "solid", hasWallpaper: false };
	const root = document.documentElement;
	const theme = root.getAttribute("data-theme") === "dark" ? "dark" : "light";
	const rawCard = root.getAttribute("data-card");
	const cardStyle = rawCard === "glass" || rawCard === "outline" ? rawCard : "solid";
	const hasWallpaper = root.getAttribute("data-wp") === "on";
	return { theme, cardStyle, hasWallpaper };
}

function useHostAppearance(): HostAppearance {
	const [app, setApp] = useState<HostAppearance>(readHostAppearance);
	useEffect(() => {
		const root = document.documentElement;
		const sync = () => {
			const next = readHostAppearance();
			setApp((prev) =>
				prev.theme === next.theme && prev.cardStyle === next.cardStyle && prev.hasWallpaper === next.hasWallpaper ? prev : next,
			);
		};
		sync();
		const obs = new MutationObserver(sync);
		obs.observe(root, { attributes: true, attributeFilter: ["data-theme", "data-card", "data-wp", "style"] });
		return () => obs.disconnect();
	}, []);
	return app;
}

interface PresetPalette {
	/** Vivid scenic gradient (rich dark/editorial mood). */
	vivid: string;
	vividDark: boolean;
	/** Auto-adaptive light-mode solid gradient. */
	lightSolid: string;
	/** Auto-adaptive dark-mode solid gradient. */
	darkSolid: string;
	/** Auto-adaptive translucent glow overlay (mixed over host glass or outline). */
	glassLight: string;
	glassDark: string;
	outlineAura: string;
}

const BACKDROP_PRESETS: Record<CardBackdropPreset, PresetPalette> = {
	accent: {
		vivid: "radial-gradient(120% 90% at 15% 10%, color-mix(in srgb, var(--accent) 55%, transparent) 0%, transparent 60%), linear-gradient(140deg, color-mix(in srgb, var(--accent) 22%, #131626) 0%, #151828 100%)",
		vividDark: true,
		lightSolid: "radial-gradient(120% 90% at 12% 8%, color-mix(in srgb, var(--accent) 20%, transparent) 0%, transparent 58%), linear-gradient(145deg, color-mix(in srgb, var(--accent) 6%, #ffffff) 0%, color-mix(in srgb, var(--accent) 11%, #f7f8fc) 100%)",
		darkSolid: "radial-gradient(120% 90% at 12% 8%, color-mix(in srgb, var(--accent) 36%, transparent) 0%, transparent 58%), linear-gradient(145deg, color-mix(in srgb, var(--accent) 14%, #121521) 0%, #141724 100%)",
		glassLight: "radial-gradient(120% 90% at 15% 10%, color-mix(in srgb, var(--accent) 24%, transparent) 0%, transparent 62%), var(--glass-sheen), var(--glass-tint)",
		glassDark: "radial-gradient(120% 90% at 15% 10%, color-mix(in srgb, var(--accent) 34%, transparent) 0%, transparent 62%), var(--glass-sheen), var(--glass-tint)",
		outlineAura: "radial-gradient(110% 80% at 12% 10%, color-mix(in srgb, var(--accent) 16%, transparent) 0%, transparent 58%)",
	},
	aurora: {
		vivid: "radial-gradient(120% 90% at 15% 10%, #5b4bff 0%, transparent 55%), radial-gradient(90% 80% at 88% 85%, #00b8a9 0%, transparent 55%), linear-gradient(135deg, #131630 0%, #1d1b42 100%)",
		vividDark: true,
		lightSolid: "radial-gradient(115% 85% at 14% 10%, rgb(124 107 255 / 22%) 0%, transparent 56%), radial-gradient(95% 85% at 88% 88%, rgb(20 184 166 / 20%) 0%, transparent 56%), linear-gradient(140deg, #f6f4ff 0%, #eefaf9 100%)",
		darkSolid: "radial-gradient(120% 90% at 15% 10%, rgb(91 75 255 / 52%) 0%, transparent 56%), radial-gradient(90% 80% at 88% 85%, rgb(0 184 169 / 44%) 0%, transparent 56%), linear-gradient(135deg, #13162b 0%, #1b1a3b 100%)",
		glassLight: "radial-gradient(115% 85% at 14% 10%, rgb(118 98 255 / 26%) 0%, transparent 58%), radial-gradient(95% 85% at 88% 88%, rgb(16 185 168 / 22%) 0%, transparent 58%), var(--glass-sheen), var(--glass-tint)",
		glassDark: "radial-gradient(115% 85% at 14% 10%, rgb(112 94 255 / 38%) 0%, transparent 58%), radial-gradient(95% 85% at 88% 88%, rgb(20 184 166 / 30%) 0%, transparent 58%), var(--glass-sheen), var(--glass-tint)",
		outlineAura: "radial-gradient(110% 80% at 15% 10%, rgb(107 90 255 / 16%) 0%, transparent 56%), radial-gradient(90% 80% at 88% 88%, rgb(20 184 166 / 14%) 0%, transparent 56%)",
	},
	sunset: {
		vivid: "radial-gradient(110% 80% at 18% 12%, #ff9a5a 0%, transparent 55%), radial-gradient(100% 90% at 85% 90%, #d9468f 0%, transparent 58%), linear-gradient(135deg, #2d1436 0%, #4b1d3f 100%)",
		vividDark: true,
		lightSolid: "radial-gradient(110% 85% at 16% 12%, rgb(255 154 90 / 28%) 0%, transparent 56%), radial-gradient(100% 85% at 86% 90%, rgb(236 72 153 / 18%) 0%, transparent 58%), linear-gradient(140deg, #fff6ef 0%, #fdf0f7 100%)",
		darkSolid: "radial-gradient(110% 80% at 18% 12%, rgb(255 148 82 / 46%) 0%, transparent 56%), radial-gradient(100% 90% at 85% 90%, rgb(217 70 143 / 46%) 0%, transparent 58%), linear-gradient(135deg, #281330 0%, #3d1836 100%)",
		glassLight: "radial-gradient(110% 85% at 16% 12%, rgb(255 148 82 / 30%) 0%, transparent 58%), radial-gradient(100% 85% at 86% 90%, rgb(232 74 146 / 22%) 0%, transparent 58%), var(--glass-sheen), var(--glass-tint)",
		glassDark: "radial-gradient(110% 85% at 16% 12%, rgb(255 148 82 / 36%) 0%, transparent 58%), radial-gradient(100% 85% at 86% 90%, rgb(217 70 143 / 34%) 0%, transparent 58%), var(--glass-sheen), var(--glass-tint)",
		outlineAura: "radial-gradient(110% 80% at 16% 12%, rgb(255 148 82 / 18%) 0%, transparent 56%), radial-gradient(95% 80% at 86% 90%, rgb(217 70 143 / 14%) 0%, transparent 56%)",
	},
	ocean: {
		vivid: "radial-gradient(100% 80% at 20% 15%, #38bdf8 0%, transparent 55%), radial-gradient(95% 85% at 85% 90%, #2563eb 0%, transparent 58%), linear-gradient(145deg, #0b1e3b 0%, #12335e 100%)",
		vividDark: true,
		lightSolid: "radial-gradient(105% 85% at 18% 12%, rgb(56 189 248 / 26%) 0%, transparent 56%), radial-gradient(95% 85% at 86% 90%, rgb(59 130 246 / 18%) 0%, transparent 58%), linear-gradient(145deg, #f0f9ff 0%, #eaf2ff 100%)",
		darkSolid: "radial-gradient(100% 80% at 20% 15%, rgb(56 189 248 / 44%) 0%, transparent 56%), radial-gradient(95% 85% at 85% 90%, rgb(37 99 235 / 48%) 0%, transparent 58%), linear-gradient(145deg, #0c1d36 0%, #122d52 100%)",
		glassLight: "radial-gradient(105% 85% at 18% 12%, rgb(56 189 248 / 28%) 0%, transparent 58%), radial-gradient(95% 85% at 86% 90%, rgb(59 130 246 / 20%) 0%, transparent 58%), var(--glass-sheen), var(--glass-tint)",
		glassDark: "radial-gradient(105% 85% at 18% 12%, rgb(56 189 248 / 34%) 0%, transparent 58%), radial-gradient(95% 85% at 86% 90%, rgb(37 99 235 / 34%) 0%, transparent 58%), var(--glass-sheen), var(--glass-tint)",
		outlineAura: "radial-gradient(105% 80% at 18% 12%, rgb(56 189 248 / 18%) 0%, transparent 56%)",
	},
	midnight: {
		vivid: "radial-gradient(110% 75% at 80% 10%, #4338ca 0%, transparent 55%), linear-gradient(150deg, #0b0e1c 0%, #15192e 100%)",
		vividDark: true,
		lightSolid: "radial-gradient(110% 80% at 82% 10%, rgb(99 102 241 / 22%) 0%, transparent 56%), linear-gradient(150deg, #f3f4ff 0%, #eceeff 100%)",
		darkSolid: "radial-gradient(110% 75% at 80% 10%, rgb(99 102 241 / 42%) 0%, transparent 56%), linear-gradient(150deg, #0d1020 0%, #161b33 100%)",
		glassLight: "radial-gradient(110% 80% at 80% 10%, rgb(99 102 241 / 24%) 0%, transparent 58%), var(--glass-sheen), var(--glass-tint)",
		glassDark: "radial-gradient(110% 80% at 80% 10%, rgb(99 102 241 / 34%) 0%, transparent 58%), var(--glass-sheen), var(--glass-tint)",
		outlineAura: "radial-gradient(110% 75% at 80% 10%, rgb(99 102 241 / 16%) 0%, transparent 56%)",
	},
	forest: {
		vivid: "radial-gradient(100% 80% at 15% 15%, #10b981 0%, transparent 55%), radial-gradient(90% 80% at 90% 90%, #0d9488 0%, transparent 58%), linear-gradient(145deg, #092620 0%, #103b31 100%)",
		vividDark: true,
		lightSolid: "radial-gradient(105% 85% at 15% 15%, rgb(16 185 129 / 22%) 0%, transparent 56%), radial-gradient(90% 80% at 90% 90%, rgb(20 184 166 / 18%) 0%, transparent 58%), linear-gradient(145deg, #effcf6 0%, #e7f8f3 100%)",
		darkSolid: "radial-gradient(100% 80% at 15% 15%, rgb(16 185 129 / 40%) 0%, transparent 56%), radial-gradient(90% 80% at 90% 90%, rgb(13 148 136 / 40%) 0%, transparent 58%), linear-gradient(145deg, #0b231e 0%, #11352c 100%)",
		glassLight: "radial-gradient(105% 85% at 15% 15%, rgb(16 185 129 / 24%) 0%, transparent 58%), var(--glass-sheen), var(--glass-tint)",
		glassDark: "radial-gradient(105% 85% at 15% 15%, rgb(16 185 129 / 34%) 0%, transparent 58%), var(--glass-sheen), var(--glass-tint)",
		outlineAura: "radial-gradient(105% 80% at 15% 15%, rgb(16 185 129 / 16%) 0%, transparent 56%)",
	},
	amber: {
		vivid: "radial-gradient(110% 80% at 85% 10%, #fde68a 0%, transparent 55%), linear-gradient(140deg, #fff7e6 0%, #fde9c9 100%)",
		vividDark: false,
		lightSolid: "radial-gradient(110% 80% at 85% 10%, rgb(251 191 36 / 30%) 0%, transparent 56%), linear-gradient(140deg, #fff9ec 0%, #fdf0d5 100%)",
		darkSolid: "radial-gradient(110% 80% at 85% 10%, rgb(245 158 11 / 38%) 0%, transparent 56%), linear-gradient(145deg, #241b0f 0%, #302312 100%)",
		glassLight: "radial-gradient(110% 80% at 85% 10%, rgb(251 191 36 / 30%) 0%, transparent 58%), var(--glass-sheen), var(--glass-tint)",
		glassDark: "radial-gradient(110% 80% at 85% 10%, rgb(245 158 11 / 32%) 0%, transparent 58%), var(--glass-sheen), var(--glass-tint)",
		outlineAura: "radial-gradient(110% 80% at 85% 10%, rgb(245 158 11 / 18%) 0%, transparent 56%)",
	},
	rose: {
		vivid: "radial-gradient(100% 80% at 15% 15%, #fecdd3 0%, transparent 58%), linear-gradient(140deg, #fff1f5 0%, #f5e6ff 100%)",
		vividDark: false,
		lightSolid: "radial-gradient(100% 80% at 15% 15%, rgb(251 113 133 / 24%) 0%, transparent 58%), linear-gradient(140deg, #fff3f6 0%, #f9eefc 100%)",
		darkSolid: "radial-gradient(105% 80% at 15% 15%, rgb(244 63 94 / 38%) 0%, transparent 58%), linear-gradient(145deg, #27131d 0%, #2a162b 100%)",
		glassLight: "radial-gradient(105% 80% at 15% 15%, rgb(244 63 94 / 22%) 0%, transparent 58%), var(--glass-sheen), var(--glass-tint)",
		glassDark: "radial-gradient(105% 80% at 15% 15%, rgb(244 63 94 / 32%) 0%, transparent 58%), var(--glass-sheen), var(--glass-tint)",
		outlineAura: "radial-gradient(105% 80% at 15% 15%, rgb(244 63 94 / 16%) 0%, transparent 56%)",
	},
	slate: {
		vivid: "radial-gradient(100% 80% at 85% 10%, #e2e8f0 0%, transparent 55%), linear-gradient(145deg, #f8fafc 0%, #eef2f6 100%)",
		vividDark: false,
		lightSolid: "radial-gradient(100% 80% at 85% 10%, rgb(148 163 184 / 22%) 0%, transparent 56%), linear-gradient(145deg, #f8fafc 0%, #eff3f8 100%)",
		darkSolid: "radial-gradient(100% 80% at 85% 10%, rgb(148 163 184 / 22%) 0%, transparent 56%), linear-gradient(145deg, #161a24 0%, #1c2230 100%)",
		glassLight: "radial-gradient(100% 80% at 85% 10%, rgb(148 163 184 / 18%) 0%, transparent 58%), var(--glass-sheen), var(--glass-tint)",
		glassDark: "radial-gradient(100% 80% at 85% 10%, rgb(148 163 184 / 20%) 0%, transparent 58%), var(--glass-sheen), var(--glass-tint)",
		outlineAura: "radial-gradient(100% 80% at 85% 10%, rgb(148 163 184 / 14%) 0%, transparent 56%)",
	},
};

function sanitizeColor(raw: string | undefined): string | undefined {
	if (!raw) return undefined;
	const s = raw.trim();
	return /^(#[0-9a-f]{3,8}|rgb\([0-9.,/\s%]+\)|hsl\([0-9.,/\s%deg]+\))$/i.test(s) ? s : undefined;
}

function backdropVars(dark: boolean): CSSProperties {
	return (
		dark
			? {
					"--fg": "#f7f8fc",
					"--fg-2": "rgb(245 247 255 / 86%)",
					"--muted": "rgb(230 235 255 / 68%)",
					"--border": "rgb(255 255 255 / 16%)",
					"--border-2": "rgb(255 255 255 / 28%)",
					"--surface-2": "rgb(255 255 255 / 12%)",
				}
			: {
					"--fg": "#18181c",
					"--fg-2": "#3f414d",
					"--muted": "#666875",
					"--border": "rgb(20 24 48 / 10%)",
					"--border-2": "rgb(20 24 48 / 18%)",
					"--surface-2": "rgb(255 255 255 / 58%)",
				}
	) as CSSProperties;
}

function resolveBackdrop(
	backdrop: CardBackdrop | undefined,
	appearance: HostAppearance,
): { layer: ReactNode; vars: CSSProperties; dark: boolean } | undefined {
	if (!backdrop || backdrop.mode === "surface") return undefined;

	const hostDark = appearance.theme === "dark";
	const mode = backdrop.mode ?? "auto";
	const preset = backdrop.preset ? BACKDROP_PRESETS[backdrop.preset] : undefined;
	const from = sanitizeColor(backdrop.from);
	const to = sanitizeColor(backdrop.to);

	// 1. Custom from/to gradient with WCAG auto-contrast & dark-mode glare protection
	if (from && to) {
		const angle = Number(backdrop.angle) || 135;
		const parsedFrom = parseColor(from);
		const parsedTo = parseColor(to);
		const avgLum = parsedFrom && parsedTo ? (luminance(parsedFrom) + luminance(parsedTo)) / 2 : undefined;
		const autoDark = avgLum !== undefined ? avgLum < 0.42 : isDarkColor(from);
		// In auto mode + dark theme, soften blindingly bright custom gradients into deep translucent tint
		const softenForDark = mode === "auto" && hostDark && !autoDark;
		const dark = backdrop.dark ?? (softenForDark ? true : autoDark);
		const palette = parsedFrom ? cardPalette(from, {}, dark) : undefined;
		const bg = softenForDark
			? `radial-gradient(120% 85% at 15% 12%, color-mix(in srgb, ${from} 34%, transparent) 0%, transparent 60%), radial-gradient(100% 85% at 88% 88%, color-mix(in srgb, ${to} 30%, transparent) 0%, transparent 60%), linear-gradient(${angle}deg, #141724 0%, #1c2030 100%)`
			: `linear-gradient(${angle}deg, ${from}, ${to})`;
		const layerStyle: CSSProperties = {
			position: "absolute",
			inset: 0,
			background: bg,
			boxShadow: dark ? "inset 0 0 0 1px rgb(255 255 255 / 12%)" : "inset 0 0 0 1px rgb(20 24 48 / 8%)",
		};
		return {
			dark,
			vars: (palette ? { ...backdropVars(dark), ...palette } : backdropVars(dark)) as CSSProperties,
			layer: <div style={layerStyle} />,
		};
	}

	if (!preset) return undefined;

	// 2. Vivid scenic mode: preserves expressive gradient, while preventing bright-white glare in Dark Mode
	if (mode === "vivid") {
		const dark = hostDark ? true : (backdrop.dark ?? preset.vividDark);
		const bg = hostDark && !preset.vividDark ? preset.darkSolid : preset.vivid;
		return {
			dark,
			vars: backdropVars(dark),
			layer: (
				<div
					style={{
						position: "absolute",
						inset: 0,
						background: bg,
						boxShadow: dark ? "inset 0 0 0 1px rgb(255 255 255 / 12%)" : "inset 0 0 0 1px rgb(20 24 48 / 8%)",
					}}
				/>
			),
		};
	}

	// 3. Auto theme-adaptive mode (default): seamlessly adapts to Light/Dark AND Glass/Solid/Outline!
	const dark = hostDark;
	if (appearance.cardStyle === "glass") {
		const bg = hostDark ? preset.glassDark : preset.glassLight;
		return {
			dark,
			vars: backdropVars(dark),
			layer: (
				<div
					style={{
						position: "absolute",
						inset: 0,
						background: bg,
						WebkitBackdropFilter: "var(--glass-filter)",
						backdropFilter: "var(--glass-filter)",
						boxShadow: "inset 0 0 0 1px var(--glass-line)",
					}}
				/>
			),
		};
	}

	if (appearance.cardStyle === "outline") {
		return {
			dark,
			vars: {},
			layer: (
				<div
					style={{
						position: "absolute",
						inset: 0,
						background: preset.outlineAura,
						boxShadow: "inset 0 0 0 1px var(--border-2)",
					}}
				/>
			),
		};
	}

	// Solid mode: soft luminous pastel in Light Mode, deep velvet gradient in Dark Mode
	return {
		dark,
		vars: backdropVars(dark),
		layer: (
			<div
				style={{
					position: "absolute",
					inset: 0,
					background: hostDark ? preset.darkSolid : preset.lightSolid,
					boxShadow: hostDark ? "inset 0 0 0 1px rgb(255 255 255 / 11%)" : "inset 0 0 0 1px rgb(20 24 48 / 8%)",
				}}
			/>
		),
	};
}

function toneVar(tone?: CardTone): CSSProperties | undefined {
	return tone && TONES[tone] ? ({ "--rw-tone": TONES[tone] } as CSSProperties) : undefined;
}

function deltaTone(raw: string): "up" | "down" | "flat" {
	const t = raw.trim();
	if (t.startsWith("+")) return "up";
	if (t.startsWith("-") || t.startsWith("−")) return "down";
	const n = Number(t.replace(/[% ,]/g, ""));
	if (Number.isFinite(n) && n !== 0) return n > 0 ? "up" : "down";
	return "flat";
}

// ── Individual component renderers ──────────────────────────────────

function CountdownNode({ node, ctx }: { node: Extract<CardNode, { type: "countdown" }>; ctx: CardEvalContext }) {
	const [now, setNow] = useState(Date.now());
	useEffect(() => {
		const t = setInterval(() => setNow(Date.now()), 1000);
		return () => clearInterval(t);
	}, []);
	const targetStr = resolveText(node.target, ctx);
	const targetMs = Date.parse(targetStr);
	if (Number.isNaN(targetMs)) return <div className="rw-status err">无效日期：{targetStr}</div>;
	const diff = targetMs - now;
	const abs = Math.abs(diff);
	const days = Math.floor(abs / 86400_000);
	const hours = Math.floor((abs % 86400_000) / 3600_000);
	const mins = Math.floor((abs % 3600_000) / 60_000);
	const secs = Math.floor((abs % 60_000) / 1000);

	let pct: number | undefined;
	if (node.showProgress && node.start) {
		const startMs = Date.parse(resolveText(node.start, ctx));
		if (Number.isFinite(startMs) && targetMs > startMs) {
			pct = Math.max(0, Math.min(100, Math.round(((now - startMs) / (targetMs - startMs)) * 100)));
		}
	}

	const label = resolveText(node.label, ctx);
	const showHours = node.unit === "full" || days < 7;
	const showMins = showHours && ctx.tier !== "xs";
	const showSecs = showMins && node.unit === "full" && !ctx.isNarrow;
	return (
		<div className="rw-cd" style={toneVar(node.tone)}>
			{label && <span className="rw-eyebrow">{label}</span>}
			<div className="rw-cd-main">
				{diff < 0 && <span className="rw-cd-unit">{bi("已过", "Past")}</span>}
				<span className="rw-cd-num">{days}</span>
				<span className="rw-cd-unit">{bi("天", "d")}</span>
				{showHours && (
					<>
						<span className="rw-cd-num">{String(hours).padStart(2, "0")}</span>
						<span className="rw-cd-unit">{bi("时", "h")}</span>
						{showMins && (
							<>
								<span className="rw-cd-num">{String(mins).padStart(2, "0")}</span>
								<span className="rw-cd-unit">{bi("分", "m")}</span>
								{showSecs && (
									<>
										<span className="rw-cd-num">{String(secs).padStart(2, "0")}</span>
										<span className="rw-cd-unit">{bi("秒", "s")}</span>
									</>
								)}
							</>
						)}
					</>
				)}
			</div>
			{pct !== undefined && (
				<div className="rw-prog" style={toneVar(node.tone)}>
					<div className="rw-prog-track">
						<div className="rw-prog-fill" style={{ width: `${pct}%` }} />
					</div>
				</div>
			)}
			<div className="rw-cd-sub">{new Date(targetMs).toLocaleDateString(bi("zh-CN", "en-US"), { year: "numeric", month: "numeric", day: "numeric" })}</div>
		</div>
	);
}

/** Build a smooth Catmull-Rom cubic Bezier SVG path clamped within [minY, maxY] to prevent overshoot. */
function buildChartLinePath(pts: { x: number; y: number }[], smooth: boolean, minY: number, maxY: number): string {
	if (pts.length === 0) return "";
	if (!smooth || pts.length < 3) {
		return `M${pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" L")}`;
	}
	const clampY = (v: number) => Math.max(minY, Math.min(maxY, v));
	let d = `M${pts[0].x.toFixed(1)},${pts[0].y.toFixed(1)}`;
	for (let i = 0; i < pts.length - 1; i++) {
		const p0 = pts[Math.max(0, i - 1)];
		const p1 = pts[i];
		const p2 = pts[i + 1];
		const p3 = pts[Math.min(pts.length - 1, i + 2)];
		const cp1x = p1.x + (p2.x - p0.x) / 6;
		const cp1y = clampY(p1.y + (p2.y - p0.y) / 6);
		const cp2x = p2.x - (p3.x - p1.x) / 6;
		const cp2y = clampY(p2.y - (p3.y - p1.y) / 6);
		d += ` C${cp1x.toFixed(1)},${cp1y.toFixed(1)} ${cp2x.toFixed(1)},${cp2y.toFixed(1)} ${p2.x.toFixed(1)},${p2.y.toFixed(1)}`;
	}
	return d;
}

function ChartNode({ node, ctx }: { node: Extract<CardNode, { type: "chart" }>; ctx: CardEvalContext }) {
	const gradId = useId();
	const resolvedSeries = typeof node.series === "string" ? resolveValue(node.series, ctx) : node.series;
	const values = Array.isArray(resolvedSeries) ? resolvedSeries.map((v) => Number(v)).filter((n) => Number.isFinite(n)) : [];
	const W = 240;
	const defaultH =
		ctx.tier === "xs"
			? 48
			: ctx.tier === "wide"
				? ctx.compactH
					? 52
					: 60
				: ctx.tier === "tall"
					? 92
					: ctx.tier === "lg"
						? 108
						: 152;
	const rawH = node.height ?? defaultH;
	const H = Math.max(40, Math.min(ctx.isShort ? (ctx.compactH ? 56 : 68) : 180, rawH));
	const color = node.tone ? TONES[node.tone] : "var(--accent)";
	if (values.length === 0) return <div className="rw-chart-empty">{bi("等待采集数据…", "Waiting for data…")}</div>;
	if (values.length === 1) {
		const midY = Math.round(H * 0.55);
		return (
			<div className="rw-chart" style={toneVar(node.tone)}>
				<svg className="rw-chart-svg" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" style={{ height: H }}>
					<line x1={0} y1={midY} x2={W - 6} y2={midY} stroke={color} strokeWidth={1.8} strokeDasharray="4 4" opacity={0.45} />
					<circle cx={W - 6} cy={midY} r={4} fill={color} />
				</svg>
				<div className="rw-chart-labels">
					<span>{bi("已记录首点 · 后续刷新自动绘制曲线", "First point recorded")}</span>
					<span>{values[0].toLocaleString("zh-CN", { maximumFractionDigits: 2 })}</span>
				</div>
			</div>
		);
	}

	const resolvedLabels = typeof node.labels === "string" ? resolveValue(node.labels, ctx) : node.labels;
	const labels = Array.isArray(resolvedLabels) ? resolvedLabels.map(String) : [];

	const min = Math.min(...values);
	const max = Math.max(...values);
	const mid = (min + max) / 2;
	const range = Math.max(max - min, Math.max(Math.abs(mid) * 0.14, 4));
	const floor = mid - range / 2;
	const padY = 8;
	const y = (v: number) => H - padY - ((v - floor) / range) * (H - padY * 2);
	const mode = node.chartType ?? "area";
	const smooth = node.smooth !== false;

	return (
		<div className="rw-chart" style={toneVar(node.tone)}>
			<svg className="rw-chart-svg" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" style={{ height: H }}>
				{mode === "area" && (
					<defs>
						<linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
							<stop offset="0%" stopColor={color} stopOpacity={0.3} />
							<stop offset="100%" stopColor={color} stopOpacity={0.01} />
						</linearGradient>
					</defs>
				)}
				{mode === "bar" ? (
					values.map((v, i) => {
						const step = W / values.length;
						const bw = Math.max(3, step - 4);
						const top = y(v);
						return <rect key={i} x={i * step + 2} y={top} width={bw} height={Math.max(2, H - top)} rx={2.5} fill={color} opacity={0.45 + (0.55 * (i + 1)) / values.length} />;
					})
				) : (
					<>
						{(() => {
							const pts = values.map((v, i) => ({ x: (i * W) / (values.length - 1), y: y(v) }));
							const d = buildChartLinePath(pts, smooth, padY - 2, H - 2);
							const last = pts[pts.length - 1];
							return (
								<>
									{mode === "area" && <path d={`${d} L${W} ${H} L0 ${H} Z`} fill={`url(#${gradId})`} />}
									<path d={d} fill="none" stroke={color} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
									<circle cx={last.x} cy={last.y} r={5.5} fill={color} opacity={0.2} />
									<circle cx={last.x} cy={last.y} r={3.2} fill={color} />
								</>
							);
						})()}
					</>
				)}
			</svg>
			{(labels.length > 0 || node.showValues) && (
				<div className="rw-chart-labels">
					<span>{labels[0] ?? min.toLocaleString("zh-CN", { maximumFractionDigits: 2 })}</span>
					{labels.length > 2 && <span>{labels[Math.floor(labels.length / 2)]}</span>}
					<span>{labels.at(-1) ?? max.toLocaleString("zh-CN", { maximumFractionDigits: 2 })}</span>
				</div>
			)}
		</div>
	);
}

/** Crisp colored weather sky icon mapped from WMO weather_code (0..99). */
function WmoGlyph({ code, size = "sm" }: { code: number; size?: "sm" | "lg" | "xl" }) {
	const cls = `rw-wmo ${size}`;
	if (code === 0) return <Sun className={`${cls} clear`} />;
	if (code === 1 || code === 2) return <CloudSun className={`${cls} partly`} />;
	if (code === 3) return <Cloud className={`${cls} cloudy`} />;
	if (code === 45 || code === 48) return <CloudFog className={`${cls} fog`} />;
	if (code >= 51 && code <= 57) return <CloudDrizzle className={`${cls} drizzle`} />;
	if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return <CloudRain className={`${cls} rain`} />;
	if ((code >= 71 && code <= 77) || (code >= 85 && code <= 86)) return <Snowflake className={`${cls} snow`} />;
	if (code >= 95) return <CloudLightning className={`${cls} storm`} />;
	return <CloudSun className={`${cls} partly`} />;
}

/** Auto-humanize bare YYYY-MM-DD strings in list row titles ("2026-12-05" -> "今天 · 周六" / "周一 12/07"). */
function humanizeIsoDateTitle(text: string): string {
	const m = text.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
	if (!m) return text;
	const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
	if (Number.isNaN(d.getTime())) return text;
	const zhWd = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"][d.getDay()];
	const enWd = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][d.getDay()];
	const wd = bi(zhWd, enWd);
	const now = new Date();
	const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
	const diff = Math.round((d.getTime() - today) / 86_400_000);
	if (diff === 0) return bi("今天", "Today");
	if (diff === 1) return bi("明天", "Tmrw");
	return `${wd} ${m[2]}/${m[3]}`;
}

function visualWidthUnits(s: string): number {
	let n = 0;
	for (const ch of s) n += ch.charCodeAt(0) > 255 ? 1.9 : 1;
	return n;
}

/** Miniature day/night analog clock dial (matches built-in 世界时钟 visual craft). */
function MiniDial({ time, isDay }: { time: string; isDay: boolean }) {
	const [hh, mm] = time.split(":").map((n) => Number(n) || 0);
	const hAngle = ((hh % 12) + mm / 60) * 30;
	const mAngle = mm * 6;
	return (
		<svg className={`rw-dial${isDay ? "" : " night"}`} viewBox="0 0 30 30" aria-hidden="true">
			<circle cx="15" cy="15" r="13.5" />
			<circle className="tick" cx="15" cy="4.2" r="0.9" />
			<circle className="tick" cx="25.8" cy="15" r="0.9" />
			<circle className="tick" cx="15" cy="25.8" r="0.9" />
			<circle className="tick" cx="4.2" cy="15" r="0.9" />
			<line className="hh" x1="15" y1="15" x2="15" y2="8" transform={`rotate(${hAngle} 15 15)`} />
			<line className="mh" x1="15" y1="15" x2="15" y2="5.5" transform={`rotate(${mAngle} 15 15)`} />
			<circle className="pin" cx="15" cy="15" r="1.4" />
		</svg>
	);
}

const WEEK_LABELS = ["一", "二", "三", "四", "五", "六", "日"];

function currentWeekDays(): { iso: string; wd: string; dayNum: number; isToday: boolean; isFuture: boolean }[] {
	const now = new Date();
	const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
	const dow = (now.getDay() + 6) % 7; // Mon=0 .. Sun=6
	const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - dow);
	return Array.from({ length: 7 }, (_, i) => {
		const d = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i);
		const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
		return { iso, wd: WEEK_LABELS[i], dayNum: d.getDate(), isToday: iso === todayIso, isFuture: iso > todayIso };
	});
}

function calcStreak(days: string[] | undefined): number {
	if (!days?.length) return 0;
	const set = new Set(days);
	const now = new Date();
	let count = 0;
	for (let i = 0; i < 365; i++) {
		const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
		const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
		if (set.has(iso)) count++;
		else if (i === 0) continue; // Allow streak through yesterday before today is checked
		else break;
	}
	return count;
}

function HabitGridNode({ node, runtime }: { node: Extract<CardNode, { type: "habitGrid" }>; runtime: RichCardRuntime }) {
	const [draft, setDraft] = useState("");
	const raw = runtime.state[node.stateKey];
	const items: CardHabitItem[] = Array.isArray(raw)
		? raw.map((entry, i) =>
				typeof entry === "string"
					? { id: `h${i}`, name: entry, days: [] }
					: {
							id: String((entry as Record<string, unknown>)?.id ?? `h${i}`),
							name: String((entry as Record<string, unknown>)?.name ?? (entry as Record<string, unknown>)?.text ?? ""),
							days: Array.isArray((entry as Record<string, unknown>)?.days) ? ((entry as Record<string, unknown>).days as unknown[]).map(String) : [],
						},
			)
		: [];
	const week = currentWeekDays();

	return (
		<div className="rw-habit" style={toneVar(node.tone ?? "green")}>
			<div className="rw-habit-grid">
				<span className="rw-habit-pad" />
				{week.map((d) => (
					<span key={d.iso} className={`rw-habit-wd${d.isToday ? " today" : ""}`}>
						<span>{d.wd}</span>
						<small>{d.dayNum}</small>
					</span>
				))}
				<span className="rw-habit-wd">连签</span>

				{items.map((h) => {
					const set = new Set(h.days ?? []);
					const streak = calcStreak(h.days);
					return (
						<div key={h.id} className="rw-habit-row">
							<span className="rw-habit-name">
								<span className="ellipsis">{h.name}</span>
								{node.allowAdd && (
									<button type="button" className="rw-check-rm" title="移除习惯" onClick={() => runtime.removeHabitItem(node.stateKey, h.id)}>
										<X className="i s" />
									</button>
								)}
							</span>
							{week.map((d) => {
								const on = set.has(d.iso);
								return (
									<button
										key={d.iso}
										type="button"
										disabled={d.isFuture}
										className={`rw-habit-cell${on ? " on" : ""}${d.isToday ? " today" : ""}`}
										aria-pressed={on}
										aria-label={`${h.name} ${d.iso}`}
										onClick={() => runtime.toggleHabitDay(node.stateKey, h.id, d.iso)}
									>
										{on && <Check className="i s" />}
									</button>
								);
							})}
							<span className={`rw-habit-streak${streak > 0 ? " on" : ""}`}>{streak > 0 ? `🔥${streak}天` : "—"}</span>
						</div>
					);
				})}
			</div>
			{node.allowAdd && (
				<form
					className="rw-check-add"
					onSubmit={(e) => {
						e.preventDefault();
						if (!draft.trim()) return;
						runtime.addHabitItem(node.stateKey, draft);
						setDraft("");
					}}
				>
					<input value={draft} placeholder={node.placeholder ?? "添加新习惯，回车确认…"} onChange={(e) => setDraft(e.target.value)} />
				</form>
			)}
		</div>
	);
}

function ChecklistNode({ node, ctx, runtime }: { node: Extract<CardNode, { type: "checklist" }>; ctx: CardEvalContext; runtime: RichCardRuntime }) {
	const [draft, setDraft] = useState("");
	const raw = runtime.state[node.stateKey];
	const items: CardCheckItem[] = Array.isArray(raw)
		? raw.map((entry, i) =>
				typeof entry === "string"
					? { id: `c${i}`, text: entry, done: false }
					: {
							id: String((entry as Record<string, unknown>)?.id ?? `c${i}`),
							text: String((entry as Record<string, unknown>)?.text ?? (entry as Record<string, unknown>)?.title ?? ""),
							done: Boolean((entry as Record<string, unknown>)?.done),
						},
			)
		: [];
	const doneCount = items.filter((i) => i.done).length;
	const showHead = Boolean(node.title || (node.showProgress && items.length > 0));
	const visibleItems = ctx.tier === "xs" ? items.slice(0, 3) : ctx.tier === "wide" && ctx.compactH ? items.slice(0, 4) : items;

	return (
		<div className={`rw-check${ctx.isShort ? " compact" : ""}`}>
			{showHead && (
				<div className="rw-check-head">
					<span className="rw-check-title">{node.title ?? bi("待办清单", "Checklist")}</span>
					{node.showProgress && items.length > 0 && (
						<span className={`rw-check-badge${doneCount === items.length ? " all" : ""}`}>
							{doneCount} / {items.length}
						</span>
					)}
				</div>
			)}
			<div className="rw-check-items">
				{visibleItems.map((item) => (
					<div key={item.id} className={`rw-check-row${item.done ? " done" : ""}`}>
						<button type="button" className={`rw-check-btn${item.done ? " on" : ""}`} aria-pressed={item.done} onClick={() => runtime.toggleChecklistItem(node.stateKey, item.id)}>
							<Check className="i s" />
						</button>
						<span className="rw-check-text" onClick={() => runtime.toggleChecklistItem(node.stateKey, item.id)}>
							{item.text}
						</span>
						{node.allowAdd && (
							<button type="button" className="rw-check-rm" title={bi("移除", "Remove")} onClick={() => runtime.removeChecklistItem(node.stateKey, item.id)}>
								<X className="i s" />
							</button>
						)}
					</div>
				))}
			</div>
			{node.allowAdd && ctx.tier !== "xs" && (
				<form
					className="rw-check-add"
					onSubmit={(e) => {
						e.preventDefault();
						if (!draft.trim()) return;
						runtime.addChecklistItem(node.stateKey, draft);
						setDraft("");
					}}
				>
					<input value={draft} placeholder={node.placeholder ?? bi("+ 添加一项，回车确认", "+ Add item, press Enter")} onChange={(e) => setDraft(e.target.value)} />
				</form>
			)}
		</div>
	);
}

function TabsNode({ node, ctx, runtime }: { node: Extract<CardNode, { type: "tabs" }>; ctx: CardEvalContext; runtime: RichCardRuntime }) {
	const raw = node as Extract<CardNode, { type: "tabs" }> & { tabs?: Array<{ id?: string; label?: string; content?: CardNode; body?: CardNode }> };
	const items = (Array.isArray(raw.items) ? raw.items : Array.isArray(raw.tabs) ? raw.tabs : []).map((t, i) => ({
		id: t.id ?? `t${i}`,
		label: t.label ?? `标签 ${i + 1}`,
		content: t.content ?? (t as { body?: CardNode }).body,
	}));
	const [localTab, setLocalTab] = useState(items[0]?.id ?? "");
	const activeId = node.stateKey ? String(runtime.state[node.stateKey] ?? items[0]?.id ?? "") : localTab || items[0]?.id || "";
	const active = items.find((t) => t.id === activeId) ?? items[0];
	const selectTab = (id: string) => {
		if (node.stateKey) runtime.setStateKey(node.stateKey, () => id);
		else setLocalTab(id);
	};
	if (!items.length) return null;
	return (
		<div className="rw-tabs">
			<div className="rw-tab-bar" role="tablist">
				{items.map((tab) => (
					<button
						key={tab.id}
						type="button"
						role="tab"
						aria-selected={tab.id === active?.id}
						className={`rw-tab-btn${tab.id === active?.id ? " on" : ""}`}
						onClick={() => selectTab(tab.id)}
					>
						{tab.label}
					</button>
				))}
			</div>
			{active?.content && <RenderNode node={active.content} ctx={ctx} runtime={runtime} />}
		</div>
	);
}

interface PersistedTimerState {
	durationSec: number;
	remainingSec: number;
	running: boolean;
	endsAt?: number;
}

function TimerNode({ node, ctx, runtime }: { node: Extract<CardNode, { type: "timer" }>; ctx: CardEvalContext; runtime: RichCardRuntime }) {
	const key = node.stateKey || "_timer";
	const defaultMins = Math.max(1, Math.min(240, Math.round(resolveNumber(node.durationMinutes, ctx, 25))));
	const defaultSec = defaultMins * 60;
	const raw = runtime.state[key] as Partial<PersistedTimerState> | undefined;
	const durationSec = typeof raw?.durationSec === "number" && raw.durationSec > 0 ? raw.durationSec : defaultSec;
	const running = Boolean(raw?.running && raw?.endsAt);

	const prevDefaultSecRef = useRef(defaultSec);
	useEffect(() => {
		if (prevDefaultSecRef.current !== defaultSec) {
			prevDefaultSecRef.current = defaultSec;
			runtime.setStateKey(key, () => ({ durationSec: defaultSec, remainingSec: defaultSec, running: false } satisfies PersistedTimerState));
		}
	}, [defaultSec, key, runtime]);

	const [, setTick] = useState(0);
	useEffect(() => {
		if (!running) return;
		const id = setInterval(() => setTick((n) => n + 1), 250);
		return () => clearInterval(id);
	}, [running]);

	const remainingSec = running && raw?.endsAt ? Math.max(0, Math.ceil((raw.endsAt - Date.now()) / 1000)) : Math.max(0, raw?.remainingSec ?? durationSec);

	useEffect(() => {
		if (running && remainingSec <= 0) {
			runtime.setStateKey(key, () => ({ durationSec, remainingSec: 0, running: false } satisfies PersistedTimerState));
		}
	}, [running, remainingSec, durationSec, key, runtime]);

	const toggleRun = () => {
		if (running) {
			runtime.setStateKey(key, () => ({ durationSec, remainingSec, running: false } satisfies PersistedTimerState));
		} else {
			const startFrom = remainingSec > 0 ? remainingSec : durationSec;
			runtime.setStateKey(key, () => ({
				durationSec,
				remainingSec: startFrom,
				running: true,
				endsAt: Date.now() + startFrom * 1000,
			} satisfies PersistedTimerState));
		}
	};

	const resetTimer = (mins?: number) => {
		const nextDur = mins ? mins * 60 : durationSec;
		runtime.setStateKey(key, () => ({ durationSec: nextDur, remainingSec: nextDur, running: false } satisfies PersistedTimerState));
	};

	const mm = String(Math.floor(remainingSec / 60)).padStart(2, "0");
	const ss = String(remainingSec % 60).padStart(2, "0");
	const progressPct = durationSec > 0 ? Math.max(0, Math.min(100, ((durationSec - remainingSec) / durationSec) * 100)) : 0;
	const label = resolveText(node.label, ctx) || bi("专注倒计时", "Focus Timer");
	const statusText = running ? bi("专注中", "Running") : remainingSec === 0 ? bi("已完成", "Done") : bi("就绪", "Ready");
	const boundToExternalState = typeof node.durationMinutes === "string" && node.durationMinutes.includes("state.");
	const presets = !boundToExternalState && Array.isArray(node.presets) && node.presets.length > 0 ? node.presets.slice(0, 4) : undefined;
	const isCompactXs = ctx.tier === "xs";
	const ringPx = ctx.tier === "wide" ? (ctx.compactH ? 68 : 76) : ctx.tier === "tall" ? 82 : 90;
	const stroke = ringPx <= 76 ? 6.5 : 7;
	const r = (ringPx - stroke) / 2;
	const c = 2 * Math.PI * r;
	const offset = c * (1 - progressPct / 100);

	if (isCompactXs) {
		return (
			<div className="rw-timer xs-bento" style={toneVar(node.tone)}>
				<div className="rw-timer-xs-top">
					<div className="rw-timer-xs-left">
						<span className="rw-timer-digits big">{`${mm}:${ss}`}</span>
						<span className="rw-eyebrow">{label}</span>
					</div>
					<div className="rw-timer-btns">
						<button type="button" className={`rw-btn ${running ? "soft" : "primary"} sm`} onClick={toggleRun}>
							{running ? <Pause className="i s" /> : <Play className="i s" />}
							{running ? bi("暂停", "Pause") : bi("开始", "Start")}
						</button>
						<button type="button" className="rw-step-btn" title={bi("重置", "Reset")} aria-label={bi("重置", "Reset")} onClick={() => resetTimer()}>
							<RotateCcw className="i s" />
						</button>
					</div>
				</div>
				<div className="rw-prog-track">
					<div className="rw-prog-fill" style={{ width: `${progressPct}%` }} />
				</div>
			</div>
		);
	}

	return (
		<div className="rw-timer bento" style={toneVar(node.tone)}>
			<div className="rw-ring-wrap" style={{ width: ringPx, height: ringPx }}>
				<svg className="rw-ring-svg" width={ringPx} height={ringPx} viewBox={`0 0 ${ringPx} ${ringPx}`}>
					<circle className="rw-ring-track" cx={ringPx / 2} cy={ringPx / 2} r={r} strokeWidth={stroke} />
					<circle className="rw-ring-bar" cx={ringPx / 2} cy={ringPx / 2} r={r} strokeWidth={stroke} strokeDasharray={c} strokeDashoffset={offset} />
				</svg>
				<div className="rw-ring-center">
					<b className="rw-timer-digits">{`${mm}:${ss}`}</b>
				</div>
			</div>
			<div className="rw-timer-controls">
				<div className="rw-timer-status-row">
					<b className="rw-timer-title">{label}</b>
					<span className={`rw-timer-state${running ? " on" : ""}`}>{statusText}</span>
				</div>
				{presets && (
					<div className="rw-timer-presets">
						{presets.map((m) => {
							const active = Math.round(durationSec / 60) === m;
							return (
								<button key={m} type="button" className={`rw-timer-pill${active ? " on" : ""}`} onClick={() => resetTimer(m)}>
									{m}m
								</button>
							);
						})}
					</div>
				)}
				<div className="rw-timer-btns full">
					<button type="button" className={`rw-btn ${running ? "soft" : "primary"} sm grow`} onClick={toggleRun}>
						{running ? <Pause className="i s" /> : <Play className="i s" />}
						{running ? bi("暂停", "Pause") : remainingSec === 0 ? bi("再来一轮", "Restart") : bi("开始专注", "Start")}
					</button>
					<button type="button" className="rw-step-btn" title={bi("重置", "Reset")} aria-label={bi("重置", "Reset")} onClick={() => resetTimer()}>
						<RotateCcw className="i s" />
					</button>
				</div>
			</div>
		</div>
	);
}

function InputNode({ node, ctx, runtime }: { node: Extract<CardNode, { type: "input" }>; ctx: CardEvalContext; runtime: RichCardRuntime }) {
	const rawVal = runtime.state[node.stateKey];
	const strVal = rawVal === undefined || rawVal === null ? "" : String(rawVal);
	const label = resolveText(node.label, ctx);
	const prefix = resolveText(node.prefix, ctx);
	const suffix = resolveText(node.suffix, ctx);
	const placeholder = node.placeholder ? resolveText(node.placeholder, ctx) : "";

	return (
		<form
			className="rw-input-wrap"
			onSubmit={(e) => {
				e.preventDefault();
				if (node.submitAction) runtime.runAction(node.submitAction, ctx);
			}}
		>
			{label && <span className="rw-kpi-label">{label}</span>}
			<div className="rw-input-box">
				{prefix && <span className="rw-input-affix">{prefix}</span>}
				<input
					type={node.inputType === "number" ? "number" : "text"}
					step="any"
					value={strVal}
					placeholder={placeholder}
					onChange={(e) => {
						const v = e.target.value;
						if (node.inputType === "number") {
							const n = Number(v);
							runtime.setStateKey(node.stateKey, () => (v.trim() === "" ? 0 : Number.isFinite(n) ? n : v));
						} else {
							runtime.setStateKey(node.stateKey, () => v);
						}
					}}
				/>
				{suffix && <span className="rw-input-affix">{suffix}</span>}
			</div>
		</form>
	);
}

class CardErrorBoundary extends Component<{ children: ReactNode }, { err?: string }> {
	state: { err?: string } = {};
	static getDerivedStateFromError(error: Error) {
		return { err: error?.message || "卡片渲染出错" };
	}
	componentDidCatch(_error: Error, _info: ErrorInfo) {
		// Contained inside the card so one malformed generated widget never crashes the board.
	}
	render() {
		if (this.state.err) return <div className="rw-status err">卡片渲染异常：{this.state.err}</div>;
		return this.props.children;
	}
}

/** Accept either row arrays or columnar API objects (e.g. Open-Meteo `daily: { time: [...], temperature_2m_max: [...] }`). */
function normalizeListItems(raw: unknown): unknown[] {
	if (Array.isArray(raw)) return raw;
	if (raw && typeof raw === "object") {
		const entries = Object.entries(raw as Record<string, unknown>).filter(([, v]) => Array.isArray(v));
		if (entries.length > 0) {
			const len = Math.max(...entries.map(([, v]) => (v as unknown[]).length));
			return Array.from({ length: len }, (_, i) => {
				const row: Record<string, unknown> = {};
				for (const [k, arr] of entries) row[k] = (arr as unknown[])[i];
				if (row.date === undefined && row.time !== undefined) row.date = row.time;
				return row;
			});
		}
	}
	return [];
}

function RenderNode({ node, ctx, runtime }: { node: CardNode | undefined; ctx: CardEvalContext; runtime: RichCardRuntime }) {
	if (!node || typeof node !== "object") return null;
	if (!isNodeVisible(node, ctx)) return null;

	switch (node.type) {
		case "panel": {
			const rawGap: unknown = node.gap;
			const gapClass = typeof rawGap === "string" ? `gap-${rawGap}` : typeof rawGap === "number" ? "" : "gap-sm";
			const normAlign = typeof node.align === "string" ? node.align.replace(/^flex-/, "") : "stretch";
			const normJustify = typeof node.justify === "string" ? node.justify.replace(/^space-/, "").replace(/^flex-/, "") : "center";
			const cls = ["rw-panel", node.variant ?? "tinted", gapClass, `align-${normAlign}`, `justify-${normJustify}`].filter(Boolean).join(" ");
			const children = Array.isArray(node.children) ? node.children : [];
			return (
				<div
					className={cls}
					style={{ ...toneVar(node.tone), gap: typeof rawGap === "number" ? Math.max(4, Math.min(24, rawGap)) : undefined }}
				>
					{children.map((child, i) => (
						<RenderNode key={i} node={child} ctx={ctx} runtime={runtime} />
					))}
				</div>
			);
		}
		case "stack": {
			const children = Array.isArray(node.children) ? node.children : [];
			const visibleChildren = children.filter((child) => child && typeof child === "object" && isNodeVisible(child, ctx));
			const blockTypes = new Set<CardNode["type"]>(["panel", "stack", "grid", "list", "checklist", "habitGrid", "chart", "tabs", "markdown", "quote", "image", "kv", "timer"]);
			const tierDir = node.dirByTier?.[ctx.tier];
			let resolvedDir: "row" | "col" =
				tierDir ?? (node.dir === "auto" ? (ctx.tier === "wide" || ctx.tier === "lg" || ctx.tier === "zoom" ? "row" : "col") : (node.dir ?? "col"));
			// Protect 1-column narrow layouts (1×1 xs & 1×2 tall) from side-by-side block panels squishing horizontally.
			if (!tierDir && resolvedDir === "row" && ctx.isNarrow && visibleChildren.filter((c) => blockTypes.has(c.type)).length >= 2) {
				resolvedDir = "col";
			}
			const rawGap: unknown = node.gap;
			const gapClass = typeof rawGap === "string" ? `gap-${rawGap}` : typeof rawGap === "number" ? "" : "gap-sm";
			const normAlign = typeof node.align === "string" ? node.align.replace(/^flex-/, "") : "";
			const normJustify = typeof node.justify === "string" ? node.justify.replace(/^space-/, "").replace(/^flex-/, "") : "";
			const cls = [
				"rw-stack",
				`dir-${resolvedDir}`,
				gapClass,
				normAlign ? `align-${normAlign}` : "",
				normJustify ? `justify-${normJustify}` : "",
				node.wrap ? "wrap" : "",
			]
				.filter(Boolean)
				.join(" ");
			return (
				<div className={cls} style={typeof rawGap === "number" ? { gap: Math.max(2, Math.min(28, rawGap)) } : undefined}>
					{visibleChildren.map((child, i) => (
						<RenderNode key={i} node={child} ctx={ctx} runtime={runtime} />
					))}
				</div>
			);
		}
		case "grid": {
			const tierCols = node.colsByTier?.[ctx.tier];
			const cols = tierCols
				? `repeat(${ctx.isNarrow ? Math.min(3, tierCols) : tierCols}, minmax(0, 1fr))`
				: node.cols === "auto" || !node.cols
					? `repeat(auto-fit, minmax(min(100%, ${node.minColWidth ?? (ctx.isNarrow ? 84 : 120)}px), 1fr))`
					: `repeat(${ctx.isNarrow ? Math.min(3, node.cols) : ctx.tier === "wide" ? Math.min(4, node.cols) : node.cols}, minmax(0, 1fr))`;
			const rawGap: unknown = node.gap;
			const gapClass = typeof rawGap === "string" ? `gap-${rawGap}` : typeof rawGap === "number" ? "" : "gap-sm";
			const children = Array.isArray(node.children) ? node.children : [];
			return (
				<div
					className={`rw-grid ${gapClass}`}
					style={{ gridTemplateColumns: cols, gap: typeof rawGap === "number" ? Math.max(2, Math.min(24, rawGap)) : undefined }}
				>
					{children.map((child, i) => (
						<RenderNode key={i} node={child} ctx={ctx} runtime={runtime} />
					))}
				</div>
			);
		}
		case "tabs":
			return <TabsNode node={node} ctx={ctx} runtime={runtime} />;
		case "divider":
			return <div className={`rw-div${node.label ? "" : " plain"}`}>{node.label && <span>{resolveText(node.label, ctx)}</span>}</div>;
		case "hero": {
			const rawHero = node as Extract<CardNode, { type: "hero" }> & { eyebrow?: string };
			const label = resolveText(node.label ?? rawHero.eyebrow, ctx);
			const rawVal = resolveText(node.value, ctx);
			const unit = resolveText(node.unit, ctx);
			const value = rawVal.endsWith("°") && unit.startsWith("°") ? rawVal.slice(0, -1) : rawVal;
			const delta = node.delta !== undefined ? resolveText(node.delta, ctx) : "";
			const sub = resolveText(node.sub, ctx);
			const rawWmo = node.weatherCode !== undefined ? resolveNumber(node.weatherCode, ctx, Number.NaN) : Number.NaN;
			const hasWmo = Number.isFinite(rawWmo);
			const useInline =
				node.align !== "center" &&
				node.layout !== "stack" &&
				Boolean(label || sub) &&
				visualWidthUnits(value) <= 6.5;

			if (useInline) {
				return (
					<div className="rw-hero inline" style={toneVar(node.tone)}>
						<span className="rw-hero-num">
							<span className="rw-hero-val">{value}</span>
							{unit && <span className="rw-hero-unit">{unit}</span>}
						</span>
						<div className="rw-hero-meta">
							{label && <b className="rw-hero-title">{label}</b>}
							{sub && <span className="rw-hero-sub">{sub}</span>}
						</div>
						{(hasWmo || (delta && delta !== "—")) && (
							<div className="rw-hero-end">
								{delta && delta !== "—" && <span className={`rw-delta ${deltaTone(delta)}`}>{delta}</span>}
								{hasWmo && (
									<span className="rw-hero-sky">
										<WmoGlyph code={rawWmo} size="xl" />
									</span>
								)}
							</div>
						)}
					</div>
				);
			}

			return (
				<div className={`rw-hero${node.align === "center" ? " center" : ""}`} style={toneVar(node.tone)}>
					{label && <span className="rw-eyebrow">{label}</span>}
					<div className="rw-hero-row">
						{hasWmo && <WmoGlyph code={rawWmo} size="lg" />}
						<span className="rw-hero-num">
							<span className="rw-hero-val">{value}</span>
							{unit && <span className="rw-hero-unit">{unit}</span>}
						</span>
						{delta && delta !== "—" && <span className={`rw-delta ${deltaTone(delta)}`}>{delta}</span>}
					</div>
					{sub && <span className="rw-hero-sub">{sub}</span>}
				</div>
			);
		}
		case "kpi": {
			const label = resolveText(node.label, ctx);
			const rawVal = resolveText(node.value, ctx);
			const unit = resolveText(node.unit, ctx);
			const value = rawVal.endsWith("°") && unit.startsWith("°") ? rawVal.slice(0, -1) : rawVal;
			const delta = node.delta !== undefined ? resolveText(node.delta, ctx) : "";
			const sub = resolveText(node.sub, ctx);
			const vw = visualWidthUnits(value);
			const isLong = vw > 18;
			const isMed = !isLong && vw > 7.5;
			return (
				<div className={`rw-kpi${isLong ? " prose" : ""}`} style={toneVar(node.tone)}>
					<span className="rw-kpi-label">{label}</span>
					<div className="rw-kpi-row">
						<span className={`rw-kpi-val${isLong ? " long" : isMed ? " med" : ""}`}>{value}</span>
						{unit && <span className="rw-kpi-unit">{unit}</span>}
						{delta && delta !== "—" && <span className={`rw-delta ${deltaTone(delta)}`}>{delta}</span>}
					</div>
					{sub && <span className="rw-kpi-sub">{sub}</span>}
				</div>
			);
		}
		case "ring": {
			const rawRing = node as Extract<CardNode, { type: "ring" }> & { centerText?: string };
			const val = resolveNumber(node.value, ctx, 0);
			const max = Math.max(0.0001, resolveNumber(node.max, ctx, 100));
			const pct = Math.max(0, Math.min(100, (val / max) * 100));
			const rawSize: unknown = node.size;
			const basePx = typeof rawSize === "number" ? Math.max(56, Math.min(132, rawSize)) : rawSize === "sm" ? 72 : rawSize === "lg" ? 112 : 94;
			const px =
				ctx.tier === "xs"
					? Math.min(basePx, ctx.compactH ? 58 : 68)
					: ctx.tier === "wide"
						? Math.min(basePx, ctx.compactH ? 60 : 72)
						: ctx.tier === "tall"
							? Math.min(basePx, 88)
							: basePx;
			const stroke = px >= 100 ? 9 : px <= 66 ? 6.5 : 8;
			const r = (px - stroke) / 2;
			const c = 2 * Math.PI * r;
			const offset = c * (1 - pct / 100);
			const label = resolveText(node.label, ctx);
			const sub = resolveText(node.sub, ctx);
			const unit = resolveText(node.unit, ctx);
			const roundedVal = Math.round(val * 10) / 10;
			const roundedMax = Math.round(max * 10) / 10;
			const centerText = rawRing.centerText ? resolveText(rawRing.centerText, ctx) : unit ? `${roundedVal}` : `${Math.round(pct)}%`;
			const centerSub = unit ? (unit === "%" ? "%" : `/ ${roundedMax} ${unit}`) : undefined;
			const hasMeta = Boolean(label || sub);
			const ringCls = `rw-ring${hasMeta ? " horizontal" : " solo"}`;
			return (
				<div className={ringCls} style={toneVar(node.tone)}>
					<div className="rw-ring-wrap" style={{ width: px, height: px }}>
						<svg className="rw-ring-svg" width={px} height={px} viewBox={`0 0 ${px} ${px}`}>
							<circle className="rw-ring-track" cx={px / 2} cy={px / 2} r={r} strokeWidth={stroke} />
							<circle className="rw-ring-bar" cx={px / 2} cy={px / 2} r={r} strokeWidth={stroke} strokeDasharray={c} strokeDashoffset={offset} />
						</svg>
						<div className="rw-ring-center">
							<b>{centerText}</b>
							{centerSub && <span>{centerSub}</span>}
						</div>
					</div>
					{hasMeta && (
						<div className="rw-ring-meta">
							{label && <b>{label}</b>}
							{sub && <span>{sub}</span>}
						</div>
					)}
					{hasMeta && unit && unit !== "%" && <span className="rw-ring-pct">{Math.round(pct)}%</span>}
				</div>
			);
		}
		case "progress": {
			const rawProg = node as Extract<CardNode, { type: "progress" }> & { showValue?: string };
			const val = resolveNumber(node.value, ctx, 0);
			const max = Math.max(0.0001, resolveNumber(node.max, ctx, 100));
			const pct = Math.max(0, Math.min(100, (val / max) * 100));
			const label = resolveText(node.label, ctx);
			const rawValText = node.valueText ?? rawProg.showValue;
			const valueText = rawValText ? resolveText(rawValText, ctx) : `${Math.round(pct)}%`;
			const segs = node.segments && node.segments > 1 && node.segments <= 24 ? node.segments : 0;
			const filledSegs = segs ? Math.round((pct / 100) * segs) : 0;
			const clickKey = node.stateKey;
			return (
				<div className="rw-prog" style={toneVar(node.tone)}>
					{(label || rawValText) && (
						<div className="rw-prog-head">
							<span>{label}</span>
							<b>{valueText}</b>
						</div>
					)}
					{segs ? (
						<div className={`rw-prog-segs${clickKey ? " interactive" : ""}`}>
							{Array.from({ length: segs }, (_, i) =>
								clickKey ? (
									<button
										key={i}
										type="button"
										className={i < filledSegs ? "on" : undefined}
										aria-label={`设为 ${i + 1}`}
										onClick={() => runtime.setStateKey(clickKey, (prev) => (Number(prev) === i + 1 ? i : i + 1))}
									/>
								) : (
									<i key={i} className={i < filledSegs ? "on" : undefined} />
								),
							)}
						</div>
					) : (
						<div className="rw-prog-track">
							<div className="rw-prog-fill" style={{ width: `${pct}%` }} />
						</div>
					)}
				</div>
			);
		}
		case "chart":
			return <ChartNode node={node} ctx={ctx} />;
		case "countdown":
			return <CountdownNode node={node} ctx={ctx} />;
		case "list": {
			const rawItems = typeof node.items === "string" ? resolveValue(node.items, ctx) : node.items;
			const listArr = normalizeListItems(rawItems);
			const tierCap = ctx.tier === "xs" ? 2 : ctx.tier === "wide" ? (ctx.compactH ? 3 : 4) : ctx.tier === "tall" ? 5 : ctx.tier === "lg" ? 6 : 14;
			const tierLimit = node.limitByTier?.[ctx.tier];
			const effectiveLimit = tierLimit ?? (node.limit !== undefined ? (ctx.isShort || ctx.tier === "tall" ? Math.min(node.limit, tierCap) : node.limit) : tierCap);
			const sliced = listArr.slice(0, effectiveLimit);
			if (!sliced.length) return <div className="rw-status">{node.emptyText ?? bi("暂无内容", "No items")}</div>;
			// Detect if rows carry daily min/max temperatures (e.g. Open-Meteo `temperature_2m_min` / `temperature_2m_max`) for Apple-Weather range bars
			const tempPairs = sliced.map((raw) => {
				if (!raw || typeof raw !== "object") return undefined;
				const o = raw as Record<string, unknown>;
				const lo = Number(o.temperature_2m_min ?? o.temp_min ?? o.minTemp);
				const hi = Number(o.temperature_2m_max ?? o.temp_max ?? o.maxTemp);
				return Number.isFinite(lo) && Number.isFinite(hi) ? { lo: Math.round(lo), hi: Math.round(hi) } : undefined;
			});
			const validTemps = tempPairs.filter((p): p is { lo: number; hi: number } => Boolean(p));
			const weekMin = validTemps.length >= 2 ? Math.min(...validTemps.map((p) => p.lo)) : 0;
			const weekMax = validTemps.length >= 2 ? Math.max(...validTemps.map((p) => p.hi)) : 0;
			const hasTempBars = validTemps.length >= 2 && weekMax > weekMin && ctx.tier !== "xs";

			return (
				<div className={`rw-list${node.compact || ctx.isShort ? " compact" : ""}`}>
					{sliced.map((rawItem, idx) => {
						const itemCtx: CardEvalContext = { ...ctx, item: rawItem, $index: idx };
						let resolved: CardListItem;
						if (node.template) {
							resolved = {
								title: humanizeIsoDateTitle(resolveText(node.template.title, itemCtx)),
								sub: node.template.sub ? resolveText(node.template.sub, itemCtx) : undefined,
								value: node.template.value ? resolveText(node.template.value, itemCtx) : undefined,
								badge: node.template.badge ? resolveText(node.template.badge, itemCtx) : undefined,
								url: node.template.url ? resolveText(node.template.url, itemCtx) : undefined,
								tone: node.template.tone,
							};
						} else if (rawItem && typeof rawItem === "object") {
							const o = rawItem as Record<string, unknown>;
							resolved = {
								title: humanizeIsoDateTitle(resolveText(String(o.title ?? o.label ?? o.city ?? o.date ?? ""), itemCtx)),
								sub: o.sub ? resolveText(String(o.sub), itemCtx) : undefined,
								value: o.value !== undefined ? resolveText(String(o.value), itemCtx) : o.time !== undefined ? resolveText(String(o.time), itemCtx) : undefined,
								badge: o.badge ? resolveText(String(o.badge), itemCtx) : undefined,
								url: o.url ? resolveText(String(o.url), itemCtx) : undefined,
								tone: o.tone as CardTone | undefined,
							};
						} else {
							resolved = { title: humanizeIsoDateTitle(String(rawItem)) };
						}
						const safeUrl = resolved.url && /^https?:\/\//i.test(resolved.url) ? resolved.url : undefined;
						const rawObj = rawItem && typeof rawItem === "object" ? (rawItem as Record<string, unknown>) : undefined;
						const hasClockDial = rawObj && typeof rawObj.time === "string" && typeof rawObj.isDay === "boolean";
						const rawWmo = rawObj ? Number(rawObj.weather_code ?? rawObj.weatherCode) : Number.NaN;
						const hasWmoIcon = Number.isFinite(rawWmo);
						const tp = hasTempBars ? tempPairs[idx] : undefined;
						const barLeft = tp ? ((tp.lo - weekMin) / (weekMax - weekMin)) * 100 : 0;
						const barWidth = tp ? Math.max(14, ((tp.hi - tp.lo) / (weekMax - weekMin)) * 100) : 0;

						const inner = (
							<>
								{safeUrl ? (
									<Favicon url={safeUrl} />
								) : hasClockDial ? (
									<MiniDial time={String(rawObj.time)} isDay={Boolean(rawObj.isDay)} />
								) : hasWmoIcon ? (
									<WmoGlyph code={rawWmo} size="sm" />
								) : (
									<span className="rw-list-dot" style={toneVar(resolved.tone)} />
								)}
								<div className="rw-list-main">
									<span className="rw-list-title">{resolved.title}</span>
									{resolved.sub && <span className="rw-list-sub">{resolved.sub}</span>}
								</div>
								{resolved.badge && (
									<span className="rw-list-badge" style={toneVar(resolved.tone)}>
										{resolved.badge}
									</span>
								)}
								{tp ? (
									<span className="rw-temp-range">
										<small>{tp.lo}°</small>
										<span className="rw-temp-track">
											<i style={{ left: `${barLeft}%`, width: `${Math.min(100 - barLeft, barWidth)}%` }} />
										</span>
										<b>{tp.hi}°</b>
									</span>
								) : (
									resolved.value && <span className={`rw-list-val${hasClockDial ? " clock" : ""}`}>{resolved.value}</span>
								)}
							</>
						);
						return safeUrl ? (
							<a key={idx} className="rw-list-row" href={safeUrl} target="_blank" rel="noreferrer" title={resolved.title}>
								{inner}
							</a>
						) : (
							<div key={idx} className="rw-list-row">
								{inner}
							</div>
						);
					})}
				</div>
			);
		}
		case "checklist":
			return <ChecklistNode node={node} ctx={ctx} runtime={runtime} />;
		case "habitGrid":
			return <HabitGridNode node={node} runtime={runtime} />;
		case "tags": {
			const tagItems = Array.isArray(node.items) ? node.items : [];
			return (
				<div className="rw-tags">
					{tagItems.map((rawTag, i) => {
						const tag = typeof rawTag === "string" ? { label: rawTag } : (rawTag as { label?: string; text?: string; tone?: CardTone; url?: string; action?: CardNode extends never ? never : Extract<CardNode, { type: "tags" }>["items"][number]["action"] });
						const label = resolveText(tag.label ?? tag.text, ctx);
						const url = tag.url ? resolveText(tag.url, ctx) : undefined;
						const safeUrl = url && /^https?:\/\//i.test(url) ? url : undefined;
						if (safeUrl) {
							return (
								<a key={i} className="rw-tag" style={toneVar(tag.tone)} href={safeUrl} target="_blank" rel="noreferrer">
									{label}
								</a>
							);
						}
						if (tag.action) {
							return (
								<button key={i} type="button" className="rw-tag" style={toneVar(tag.tone)} onClick={() => runtime.runAction(tag.action!, ctx)}>
									{label}
								</button>
							);
						}
						return (
							<span key={i} className="rw-tag" style={toneVar(tag.tone)}>
								{label}
							</span>
						);
					})}
				</div>
			);
		}
		case "markdown":
			return <Markdown text={resolveText(node.text, ctx)} className="small" />;
		case "quote": {
			const text = resolveText(node.text, ctx);
			const author = resolveText(node.author, ctx);
			const source = resolveText(node.source, ctx);
			return (
				<blockquote className="rw-quote">
					<p>{text}</p>
					{(author || source) && (
						<footer>
							{[author, source].filter(Boolean).join(" · ")}
						</footer>
					)}
				</blockquote>
			);
		}
		case "image": {
			const src = resolveText(node.src, ctx);
			if (!/^https?:\/\//i.test(src) && !src.startsWith("data:image/")) return null;
			return (
				<div className="rw-img-wrap">
					<img className={`rw-img ${node.aspect ?? "wide"}`} src={src} alt={resolveText(node.alt, ctx)} loading="lazy" />
					{node.caption && <span className="rw-img-cap">{resolveText(node.caption, ctx)}</span>}
				</div>
			);
		}
		case "button":
			return (
				<button
					type="button"
					className={`rw-btn ${node.variant ?? "soft"} ${node.size ?? "sm"}`}
					onClick={() => runtime.runAction(node.action, ctx)}
				>
					{node.icon && <Icon name={node.icon as IconName} size="s" />}
					{resolveText(node.label, ctx)}
				</button>
			);
		case "stepper": {
			const cur = Number(runtime.state[node.stateKey]) || 0;
			const step = node.step ?? 1;
			const atMin = node.min !== undefined && cur <= node.min;
			const atMax = node.max !== undefined && cur >= node.max;
			const label = node.label ? resolveText(node.label, ctx) : "";
			return (
				<div className={`rw-step${label ? " has-label" : " no-label"}`}>
					{label && <span className="rw-step-label">{label}</span>}
					<span className="rw-step-ctrl">
						<button
							type="button"
							className="rw-step-btn"
							disabled={atMin}
							aria-label={bi("减少", "Decrease")}
							onClick={() => runtime.runAction({ kind: "inc", key: node.stateKey, by: -step, min: node.min, max: node.max }, ctx)}
						>
							<Minus className="i s" />
						</button>
						<span className="rw-step-val">
							{cur}
							{node.unit ? ` ${node.unit}` : ""}
						</span>
						<button
							type="button"
							className="rw-step-btn plus"
							disabled={atMax}
							aria-label={bi("增加", "Increase")}
							onClick={() => runtime.runAction({ kind: "inc", key: node.stateKey, by: step, min: node.min, max: node.max }, ctx)}
						>
							<Plus className="i s" />
						</button>
					</span>
				</div>
			);
		}
		case "segmented": {
			const opts = Array.isArray(node.options) ? node.options : [];
			if (!opts.length) return null;
			const cur = runtime.state[node.stateKey] ?? opts[0].value;
			return (
				<div className="rw-seg" role="tablist">
					{opts.map((opt, i) => {
						const active = String(cur) === String(opt.value);
						return (
							<button
								key={i}
								type="button"
								role="tab"
								aria-selected={active}
								className={`rw-seg-btn${active ? " on" : ""}`}
								onClick={() => runtime.setStateKey(node.stateKey, () => opt.value)}
							>
								{resolveText(opt.label, ctx)}
							</button>
						);
					})}
				</div>
			);
		}
		case "input":
			return <InputNode node={node} ctx={ctx} runtime={runtime} />;
		case "timer":
			return <TimerNode node={node} ctx={ctx} runtime={runtime} />;
		case "kv": {
			const rows = Array.isArray(node.items) ? node.items : [];
			if (!rows.length) return null;
			const resolvedRows = rows.map((it) => ({
				label: resolveText(it.label, ctx),
				val: resolveText(it.value, ctx),
				badge: it.badge ? resolveText(it.badge, ctx) : undefined,
				tone: it.tone,
			}));
			const fitsTwoCols =
				resolvedRows.length >= 2 &&
				resolvedRows.length % 2 === 0 &&
				resolvedRows.every((r) => visualWidthUnits(r.label) + visualWidthUnits(r.val) <= 15);
			const cols = node.cols === 2 || fitsTwoCols ? 2 : 1;
			return (
				<div className={`rw-kv${cols === 2 ? " cols-2" : ""}`}>
					{resolvedRows.map((it, i) => (
						<div key={i} className="rw-kv-row" style={toneVar(it.tone)}>
							<span className="rw-kv-key">{it.label}</span>
							<span className="rw-kv-right">
								{it.badge && <span className="rw-list-badge">{it.badge}</span>}
								<b className="rw-kv-val">{it.val}</b>
							</span>
						</div>
					))}
				</div>
			);
		}
		case "svg":
			return <KineticSvgView node={node} ctx={ctx} runtime={runtime} />;
	}
}

// ── Kinetic Vector & Physical Animation Engine (`type: "svg"`) ──────

const SAFE_SVG_TAGS: Record<string, string> = {
	svg: "svg",
	g: "g",
	defs: "defs",
	lineargradient: "linearGradient",
	radialgradient: "radialGradient",
	stop: "stop",
	clippath: "clipPath",
	mask: "mask",
	pattern: "pattern",
	path: "path",
	rect: "rect",
	circle: "circle",
	ellipse: "ellipse",
	line: "line",
	polyline: "polyline",
	polygon: "polygon",
	text: "text",
	tspan: "tspan",
	use: "use",
};

const SVG_ATTR_MAP: Record<string, string> = {
	class: "className",
	viewbox: "viewBox",
	preserveaspectratio: "preserveAspectRatio",
	gradientunits: "gradientUnits",
	gradienttransform: "gradientTransform",
	spreadmethod: "spreadMethod",
	clippathunits: "clipPathUnits",
	maskunits: "maskUnits",
	maskcontentunits: "maskContentUnits",
	patternunits: "patternUnits",
	patterntransform: "patternTransform",
	"stroke-width": "strokeWidth",
	strokewidth: "strokeWidth",
	"stroke-linecap": "strokeLinecap",
	strokelinecap: "strokeLinecap",
	"stroke-linejoin": "strokeLinejoin",
	strokelinejoin: "strokeLinejoin",
	"stroke-dasharray": "strokeDasharray",
	strokedasharray: "strokeDasharray",
	"stroke-dashoffset": "strokeDashoffset",
	strokedashoffset: "strokeDashoffset",
	"stroke-miterlimit": "strokeMiterlimit",
	"stroke-opacity": "strokeOpacity",
	strokeopacity: "strokeOpacity",
	"fill-opacity": "fillOpacity",
	fillopacity: "fillOpacity",
	"fill-rule": "fillRule",
	fillrule: "fillRule",
	"clip-path": "clipPath",
	clippath: "clipPath",
	"clip-rule": "clipRule",
	"stop-color": "stopColor",
	stopcolor: "stopColor",
	"stop-opacity": "stopOpacity",
	stopopacity: "stopOpacity",
	"text-anchor": "textAnchor",
	textanchor: "textAnchor",
	"dominant-baseline": "dominantBaseline",
	dominantbaseline: "dominantBaseline",
	"alignment-baseline": "alignmentBaseline",
	"font-size": "fontSize",
	fontsize: "fontSize",
	"font-weight": "fontWeight",
	fontweight: "fontWeight",
	"font-family": "fontFamily",
	"letter-spacing": "letterSpacing",
	"vector-effect": "vectorEffect",
	"paint-order": "paintOrder",
	"xlink:href": "href",
};

const ALLOWED_PLAIN_SVG_ATTRS = new Set([
	"id",
	"d",
	"x",
	"y",
	"x1",
	"y1",
	"x2",
	"y2",
	"cx",
	"cy",
	"r",
	"rx",
	"ry",
	"fx",
	"fy",
	"width",
	"height",
	"points",
	"offset",
	"fill",
	"stroke",
	"opacity",
	"transform",
	"mask",
	"dx",
	"dy",
	"href",
]);

function parseInlineSvgStyle(raw: string): CSSProperties | undefined {
	const out: Record<string, string> = {};
	let count = 0;
	for (const decl of raw.split(";")) {
		const colon = decl.indexOf(":");
		if (colon <= 0) continue;
		const propRaw = decl.slice(0, colon).trim().toLowerCase();
		const val = decl.slice(colon + 1).trim();
		if (!val || /url\s*\(|expression\s*\(|javascript:/i.test(val)) continue;
		const camel = propRaw.startsWith("--")
			? propRaw
			: propRaw.replace(/-([a-z])/g, (_m, c: string) => c.toUpperCase());
		out[camel] = val;
		count++;
	}
	return count > 0 ? (out as CSSProperties) : undefined;
}

function parseSvgViewBox(vb: string | undefined): [number, number, number, number] {
	if (!vb) return [0, 0, 160, 140];
	const parts = vb
		.trim()
		.split(/[\s,]+/)
		.map(Number);
	if (parts.length === 4 && parts.every((n) => Number.isFinite(n)) && parts[2] > 0 && parts[3] > 0) {
		return [parts[0], parts[1], parts[2], parts[3]];
	}
	return [0, 0, 160, 140];
}

function KineticSvgView({
	node,
	ctx,
	runtime,
}: {
	node: Extract<CardNode, { type: "svg" }>;
	ctx: CardEvalContext;
	runtime: RichCardRuntime;
}) {
	const rawUid = useId().replace(/[^A-Za-z0-9_-]/g, "");
	const scopePrefix = `rwsvg-${rawUid}`;
	const resolvedMarkup = resolveSvgMarkup(node.svg, ctx).trim();
	if (!resolvedMarkup || typeof DOMParser === "undefined") return null;

	const wrapped = /^<svg[\s>]/i.test(resolvedMarkup)
		? resolvedMarkup
		: `<svg xmlns="http://www.w3.org/2000/svg">${resolvedMarkup}</svg>`;
	const doc = new DOMParser().parseFromString(wrapped, "text/html");
	const svgRoot = doc.querySelector("svg");
	if (!svgRoot) return null;

	const extractedVb = node.viewBox || svgRoot.getAttribute("viewBox") || svgRoot.getAttribute("viewbox") || "0 0 160 140";
	const [vbX, vbY, vbW, vbH] = parseSvgViewBox(extractedVb);
	const effectiveVb = `${vbX} ${vbY} ${vbW} ${vbH}`;

	// Scope internal IDs so 4 size tiers or multiple cards on the board never collide on #cupClip / #grad!
	const idMap = new Map<string, string>();
	for (const el of Array.from(svgRoot.querySelectorAll("[id]"))) {
		const orig = el.getAttribute("id")?.trim();
		if (orig) idMap.set(orig, `${scopePrefix}-${orig}`);
	}

	const scopeUrlValue = (val: string): string => {
		if (!val.includes("url(")) return val;
		return val.replace(/url\(\s*['"]?#([^)'"\s]+)['"]?\s*\)/gi, (_m, refId: string) => {
			const mapped = idMap.get(refId) ?? `${scopePrefix}-${refId}`;
			return `url(#${mapped})`;
		});
	};

	const hasBurnTag = Boolean(svgRoot.querySelector("burn"));
	let helperCounter = 0;

	const convertElement = (el: Element, key: string): ReactNode => {
		const lowerTag = el.tagName.toLowerCase();

		// 1) Physics-driven sloshing liquid fill (`<liquid ... />`)
		if (lowerTag === "liquid") {
			const idx = helperCounter++;
			const clipRaw = el.getAttribute("clip") || el.getAttribute("clip-path") || "";
			const clipPath = clipRaw ? scopeUrlValue(clipRaw.startsWith("#") ? `url(${clipRaw})` : clipRaw) : undefined;
			const valAttr = el.getAttribute("value");
			const maxAttr = el.getAttribute("max");
			const levelAttr = el.getAttribute("level");
			let ratio = 0.5;
			if (valAttr !== null && maxAttr !== null) {
				const mx = Number(maxAttr) || 1;
				ratio = Math.min(1, Math.max(0, (Number(valAttr) || 0) / mx));
			} else if (levelAttr !== null) {
				const lv = Number(levelAttr) || 0;
				ratio = lv > 1.02 ? Math.min(1, Math.max(0, lv / 100)) : Math.min(1, Math.max(0, lv));
			}
			const top = el.hasAttribute("top") ? Number(el.getAttribute("top")) : vbY + vbH * 0.14;
			const bottom = el.hasAttribute("bottom") ? Number(el.getAttribute("bottom")) : vbY + vbH * 0.88;
			const lx = el.hasAttribute("x") ? Number(el.getAttribute("x")) : vbX;
			const lw = el.hasAttribute("width") ? Number(el.getAttribute("width")) : vbW;
			const color = el.getAttribute("color") || (node.tone ? TONES[node.tone] : undefined) || "#3b82f6";
			const showBubbles = el.getAttribute("bubbles") !== "false";

			const spanH = Math.max(8, bottom - top);
			const fillY = ratio <= 0.004 ? bottom + 10 : bottom - ratio * spanH;
			const wl = Math.max(48, Math.round(lw * 0.95));
			const amp = Math.max(2.3, Math.min(5.2, spanH * 0.042));
			const startX = lx - wl;
			const depthY = spanH + 44;
			const gradId = `${scopePrefix}-liq-${idx}`;

			const makeWave = (a: number, closeFill: boolean) => {
				let d = `M ${startX} 0`;
				for (let p = 0; p < 3; p++) {
					const px = startX + p * wl;
					d += ` Q ${px + wl * 0.25} ${-a} ${px + wl * 0.5} 0 Q ${px + wl * 0.75} ${a} ${px + wl} 0`;
				}
				if (closeFill) d += ` L ${startX + 3 * wl} ${depthY} L ${startX} ${depthY} Z`;
				return d;
			};

			const bubbleRise = Math.max(12, Math.round(ratio * spanH * 0.82));
			const bubbleXs = [0.24, 0.39, 0.53, 0.67, 0.79].map((f) => Math.round((lx + lw * f) * 10) / 10);

			return (
				<g key={key} clipPath={clipPath}>
					<defs>
						<linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
							<stop offset="0%" stopColor={color} stopOpacity={0.78} />
							<stop offset="100%" stopColor={color} stopOpacity={0.98} />
						</linearGradient>
					</defs>
					<g
						className="rw-svg-liquid-level"
						style={
							{
								transform: `translateY(${Math.round(fillY * 100) / 100}px)`,
								opacity: ratio <= 0.004 ? 0 : 1,
								"--rw-wl": `${-wl}px`,
							} as CSSProperties
						}
					>
						<g className="rw-svg-wave-splash">
							<path className="rw-svg-wave-back" d={makeWave(amp * 0.88, true)} fill={color} fillOpacity={0.38} />
							<path className="rw-svg-wave-front" d={makeWave(amp, true)} fill={`url(#${gradId})`} />
							<path
								className="rw-svg-wave-front"
								d={makeWave(amp, false)}
								fill="none"
								stroke="rgba(255,255,255,0.58)"
								strokeWidth={1.35}
							/>
						</g>
					</g>
					{showBubbles && ratio > 0.08 && (
						<g style={{ "--rw-rise": `${-bubbleRise}px` } as CSSProperties}>
							{bubbleXs.map((bx, biIdx) => (
								<circle
									key={biIdx}
									className={`rw-svg-bubble b${biIdx + 1}`}
									cx={bx}
									cy={bottom - 5}
									r={biIdx % 2 === 0 ? 2.1 : 1.5}
									fill="rgba(255,255,255,0.68)"
								/>
							))}
						</g>
					)}
				</g>
			);
		}

		// 2) Organic drifting smoke / steam plumes (`<wisps ... />`, `<smoke ... />`, `<steam ... />`)
		if (lowerTag === "wisps" || lowerTag === "smoke" || lowerTag === "steam") {
			const wx = Number(el.getAttribute("x") ?? vbX + vbW * 0.5) || 0;
			const wy = Number(el.getAttribute("y") ?? vbY + vbH * 0.5) || 0;
			const rawInt = el.hasAttribute("intensity") ? Number(el.getAttribute("intensity")) : 0.78;
			const intensity = Math.min(1, Math.max(0, Number.isFinite(rawInt) ? rawInt : 0.78));
			const active = el.getAttribute("active") !== "false" && el.getAttribute("active") !== "0" && intensity > 0.02;
			const wColor = el.getAttribute("color") || "#94a3b8";
			const riseH = Math.max(16, Number(el.getAttribute("height") ?? 40) || 40);
			const count = Math.max(1, Math.min(3, Math.round(Number(el.getAttribute("count") ?? 3) || 3)));
			const strokeW = Math.max(1.4, Math.min(2.8, 1.4 + intensity * 1.1));
			const paths = [
				`M 0 0 C -5 ${-riseH * 0.32}, 6 ${-riseH * 0.66}, -2 ${-riseH}`,
				`M 3 -2 C 8 ${-riseH * 0.35}, -5 ${-riseH * 0.7}, 3 ${-riseH * 1.05}`,
				`M -3 -1 C -8 ${-riseH * 0.28}, 4 ${-riseH * 0.6}, -4 ${-riseH * 0.92}`,
			].slice(0, count);
			return (
				<g
					key={key}
					className="rw-svg-wisps rw-anim-transition"
					style={{
						transform: `translate(${Math.round(wx * 100) / 100}px, ${Math.round(wy * 100) / 100}px)`,
						opacity: active ? Math.max(0.32, intensity) : 0,
					}}
				>
					{paths.map((d, wi) => (
						<path
							key={wi}
							className={`rw-svg-wisp w${wi + 1}`}
							d={d}
							fill="none"
							stroke={wColor}
							strokeWidth={strokeW}
							strokeLinecap="round"
						/>
					))}
				</g>
			);
		}

		// 3) Consumptive burning rod / candle physics (`<burn ... />` — cigarettes, candles, incense)
		if (lowerTag === "burn") {
			const idx = helperCounter++;
			const variant = (el.getAttribute("variant") || "cigarette").toLowerCase();
			const valAttr = el.getAttribute("value");
			const maxAttr = el.getAttribute("max");
			const levelAttr = el.getAttribute("level");
			const rawVal = valAttr !== null ? Number(valAttr) || 0 : levelAttr !== null ? Number(levelAttr) || 0 : 0;
			const mx = maxAttr !== null ? Math.max(1, Number(maxAttr) || 1) : 1;
			const ratio = valAttr !== null && maxAttr !== null
				? Math.min(1, Math.max(0, rawVal / mx))
				: rawVal > 1.02
					? Math.min(1, Math.max(0, rawVal / 100))
					: Math.min(1, Math.max(0, rawVal));
			const isLit = el.hasAttribute("lit")
				? el.getAttribute("lit") !== "false" && el.getAttribute("lit") !== "0"
				: rawVal > 0;
			const showSmoke = el.getAttribute("smoke") !== "false";

			if (variant === "candle") {
				const cx = el.hasAttribute("x") ? Number(el.getAttribute("x")) : vbX + vbW * 0.5;
				const bottomY = el.hasAttribute("bottom") ? Number(el.getAttribute("bottom")) : vbY + vbH * 0.88;
				const fullH = el.hasAttribute("length") ? Number(el.getAttribute("length")) : vbH * 0.52;
				const w = el.hasAttribute("thickness") ? Number(el.getAttribute("thickness")) : 34;
				const curH = Math.max(14, Math.round(fullH * (1 - ratio * 0.72) * 10) / 10);
				const topY = Math.round((bottomY - curH) * 10) / 10;
				const waxColor = el.getAttribute("color") || "#fde68a";
				const waxGrad = `${scopePrefix}-wax-${idx}`;
				return (
					<g key={key}>
						<defs>
							<linearGradient id={waxGrad} x1="0" y1="0" x2="1" y2="0">
								<stop offset="0%" stopColor="#ffffff" stopOpacity={0.9} />
								<stop offset="45%" stopColor={waxColor} stopOpacity={0.95} />
								<stop offset="100%" stopColor="#f59e0b" stopOpacity={0.45} />
							</linearGradient>
						</defs>
						<line x1={cx} y1={topY - 7} x2={cx} y2={topY + 1} stroke="#334155" strokeWidth={1.8} strokeLinecap="round" className="rw-anim-transition" />
						<rect x={cx - w / 2} y={topY} width={w} height={curH} rx={5} fill={`url(#${waxGrad})`} stroke="rgba(148,163,184,0.35)" strokeWidth={1} />
						{isLit && (
							<g className="rw-anim-transition" style={{ transform: `translate(${cx}px, ${topY - 8}px)` }}>
								<path className="rw-anim-sway" d="M 0 -14 C 5 -7, 6 -1, 0 3 C -6 -1, -5 -7, 0 -14 Z" fill="#f97316" />
								<path className="rw-anim-sway" d="M 0 -9 C 2.5 -5, 3 -1, 0 2 C -3 -1, -2.5 -5, 0 -9 Z" fill="#fef08a" />
							</g>
						)}
						{isLit && showSmoke && (
							<g className="rw-svg-wisps rw-anim-transition" style={{ transform: `translate(${cx}px, ${topY - 22}px)`, opacity: 0.55 }}>
								<path className="rw-svg-wisp w1" d="M 0 0 C -4 -10, 5 -20, -2 -30" fill="none" stroke="#94a3b8" strokeWidth={1.6} strokeLinecap="round" />
								<path className="rw-svg-wisp w2" d="M 2 -2 C 6 -12, -4 -22, 2 -32" fill="none" stroke="#94a3b8" strokeWidth={1.4} strokeLinecap="round" />
							</g>
						)}
					</g>
				);
			}

			// Default: realistic stylized horizontal cigarette that burns shorter into ash with glowing cherry & drifting smoke!
			const totalLen = el.hasAttribute("length") ? Number(el.getAttribute("length")) : vbW * 0.76;
			const thick = el.hasAttribute("thickness") ? Number(el.getAttribute("thickness")) : Math.max(13, Math.min(20, vbH * 0.16));
			const startX = el.hasAttribute("x") ? Number(el.getAttribute("x")) : vbX + (vbW - totalLen) * 0.5;
			const centerY = el.hasAttribute("y") ? Number(el.getAttribute("y")) : vbY + vbH * 0.64;
			const topY = Math.round((centerY - thick / 2) * 10) / 10;
			const filterW = el.hasAttribute("filter")
				? Number(el.getAttribute("filter"))
				: Math.round(Math.min(totalLen * 0.32, Math.max(20, totalLen * 0.25)));
			const maxBodyW = Math.max(20, totalLen - filterW);
			const burnedFrac = isLit ? Math.min(0.82, Math.max(0.06, ratio * 0.82)) : 0;
			const curBodyW = Math.round(maxBodyW * (1 - burnedFrac) * 10) / 10;
			const tipX = Math.round((startX + filterW + curBodyW) * 10) / 10;
			const ashW = isLit ? Math.round(Math.min(9, Math.max(5, thick * 0.44)) * 10) / 10 : 0;
			const riseH = Math.max(24, Math.min(48, topY - vbY - 6));
			const smokeIntensity = Math.min(1, 0.42 + ratio * 0.58);

			const filterGrad = `${scopePrefix}-flt-${idx}`;
			const paperGrad = `${scopePrefix}-ppr-${idx}`;

			return (
				<g key={key}>
					<defs>
						<linearGradient id={filterGrad} x1="0" y1="0" x2="0" y2="1">
							<stop offset="0%" stopColor="#fbbf24" />
							<stop offset="48%" stopColor="#f59e0b" />
							<stop offset="100%" stopColor="#d97706" />
						</linearGradient>
						<linearGradient id={paperGrad} x1="0" y1="0" x2="0" y2="1">
							<stop offset="0%" stopColor="#ffffff" />
							<stop offset="58%" stopColor="#f8fafc" />
							<stop offset="100%" stopColor="#cbd5e1" />
						</linearGradient>
					</defs>
					{/* Soft ambient ground shadow */}
					<ellipse
						cx={startX + (filterW + curBodyW) * 0.52}
						cy={topY + thick + 6}
						rx={Math.max(16, (filterW + curBodyW) * 0.48)}
						ry={2.8}
						fill="rgba(15,23,42,0.10)"
					/>
					{/* Ghost outline showing how much of today's cigarette has already burned away */}
					{isLit && burnedFrac > 0.08 && (
						<rect
							x={startX + filterW}
							y={topY + 0.5}
							width={maxBodyW}
							height={thick - 1}
							rx={2.5}
							fill="none"
							stroke="rgba(148,163,184,0.42)"
							strokeWidth={1.15}
							strokeDasharray="3 3"
						/>
					)}
					{/* Unburned white rolling paper body (smoothly shrinks on +1 click) */}
					<rect
						x={startX + filterW - 1.5}
						y={topY}
						width={curBodyW + 1.5}
						height={thick}
						rx={2}
						fill={`url(#${paperGrad})`}
						stroke="rgba(148,163,184,0.45)"
						strokeWidth={0.9}
					/>
					<rect
						x={startX + filterW}
						y={topY + 2}
						width={Math.max(0, curBodyW - 2)}
						height={Math.max(1.5, thick * 0.18)}
						rx={1}
						fill="rgba(255,255,255,0.85)"
					/>
					{/* Cork filter + gold ring band */}
					<rect x={startX} y={topY} width={filterW} height={thick} rx={2.8} fill={`url(#${filterGrad})`} />
					<rect x={startX + filterW - 2.4} y={topY} width={2.2} height={thick} fill="#fcd34d" opacity={0.85} />
					<circle cx={startX + filterW * 0.32} cy={centerY - thick * 0.16} r={0.9} fill="#b45309" opacity={0.45} />
					<circle cx={startX + filterW * 0.62} cy={centerY + thick * 0.18} r={0.8} fill="#b45309" opacity={0.4} />
					<circle cx={startX + filterW * 0.48} cy={centerY + thick * 0.02} r={0.75} fill="#92400e" opacity={0.35} />
					{/* Live burning frontier: charcoal ash + glowing cherry ember + 3 drifting smoke curls */}
					<g
						className="rw-anim-transition"
						style={{
							transform: `translate(${tipX}px, ${centerY}px)`,
							opacity: isLit ? 1 : 0,
						}}
					>
						<rect x={-1} y={-thick / 2 + 0.5} width={ashW} height={thick - 1} rx={2} fill="#64748b" />
						<rect x={ashW * 0.45} y={-thick / 2 + 1.2} width={ashW * 0.5} height={thick - 2.4} rx={1.5} fill="#475569" />
						<g className="rw-svg-ember">
							<circle cx={1.5} cy={0} r={thick * 0.72} fill="#f97316" fillOpacity={0.28} />
							<circle cx={1} cy={0} r={thick * 0.34} fill="#ef4444" />
							<circle cx={0.8} cy={0} r={thick * 0.17} fill="#fde047" />
						</g>
						{showSmoke && (
							<g style={{ opacity: smokeIntensity }}>
								<path
									className="rw-svg-wisp w1"
									d={`M ${ashW * 0.4} ${-thick * 0.55} C ${ashW * 0.4 - 6} ${-thick * 0.55 - riseH * 0.33}, ${ashW * 0.4 + 7} ${-thick * 0.55 - riseH * 0.68}, ${ashW * 0.4 - 2} ${-thick * 0.55 - riseH}`}
									fill="none"
									stroke="#94a3b8"
									strokeWidth={1.85}
									strokeLinecap="round"
								/>
								<path
									className="rw-svg-wisp w2"
									d={`M ${ashW * 0.4 + 3.5} ${-thick * 0.6} C ${ashW * 0.4 + 9} ${-thick * 0.6 - riseH * 0.36}, ${ashW * 0.4 - 4} ${-thick * 0.6 - riseH * 0.72}, ${ashW * 0.4 + 3} ${-thick * 0.6 - riseH * 1.05}`}
									fill="none"
									stroke="#cbd5e1"
									strokeWidth={1.55}
									strokeLinecap="round"
								/>
								<path
									className="rw-svg-wisp w3"
									d={`M ${ashW * 0.4 - 2.5} ${-thick * 0.52} C ${ashW * 0.4 - 8} ${-thick * 0.52 - riseH * 0.3}, ${ashW * 0.4 + 4} ${-thick * 0.52 - riseH * 0.62}, ${ashW * 0.4 - 3} ${-thick * 0.52 - riseH * 0.92}`}
									fill="none"
									stroke="#94a3b8"
									strokeWidth={1.35}
									strokeLinecap="round"
								/>
							</g>
						)}
					</g>
				</g>
			);
		}

		// 4) Pulsing burning cherry / flame core (`<ember ... />`)
		if (lowerTag === "ember") {
			// `<burn>` already renders a position-tracked ember at the live burning frontier; skip redundant static `<ember>` siblings.
			if (hasBurnTag && el.getAttribute("keep") !== "true") return null;
			const ex = Number(el.getAttribute("x") ?? vbX + vbW * 0.5) || 0;
			const ey = Number(el.getAttribute("y") ?? vbY + vbH * 0.5) || 0;
			const er = Math.max(2, Number(el.getAttribute("r") ?? 4.8) || 4.8);
			const eColor = el.getAttribute("color") || "#f97316";
			const active = el.getAttribute("active") !== "false" && el.getAttribute("active") !== "0";
			return (
				<g
					key={key}
					className="rw-anim-transition"
					style={{
						transform: `translate(${Math.round(ex * 100) / 100}px, ${Math.round(ey * 100) / 100}px)`,
						opacity: active ? 1 : 0,
					}}
				>
					<g className="rw-svg-ember">
						<circle cx={0} cy={0} r={er * 2.4} fill={eColor} fillOpacity={0.26} />
						<circle cx={0} cy={0} r={er} fill="#ef4444" />
						<circle cx={0} cy={0} r={er * 0.5} fill="#fde047" />
					</g>
				</g>
			);
		}

		// 4) Twinkling celebration stars (`<sparkles ... />`)
		if (lowerTag === "sparkles") {
			const sx = Number(el.getAttribute("x") ?? vbX + vbW * 0.5) || 0;
			const sy = Number(el.getAttribute("y") ?? vbY + vbH * 0.35) || 0;
			const spread = Number(el.getAttribute("spread") ?? 30) || 30;
			const sColor = el.getAttribute("color") || "#fbbf24";
			const active = el.getAttribute("active") !== "false" && el.getAttribute("active") !== "0";
			const stars = [
				{ dx: -spread * 0.65, dy: -4, s: 0.9, cls: "s1" },
				{ dx: spread * 0.65, dy: -8, s: 0.75, cls: "s2" },
				{ dx: 0, dy: -spread * 0.5, s: 1.05, cls: "s3" },
			];
			return (
				<g
					key={key}
					className="rw-anim-transition"
					style={{ transform: `translate(${sx}px, ${sy}px)`, opacity: active ? 1 : 0 }}
				>
					{stars.map((st, si) => (
						<g key={si} transform={`translate(${st.dx} ${st.dy}) scale(${st.s})`}>
							<path
								className={`rw-svg-sparkle ${st.cls}`}
								d="M 0 -6 L 1.6 -1.6 L 6 0 L 1.6 1.6 L 0 6 L -1.6 1.6 L -6 0 L -1.6 -1.6 Z"
								fill={sColor}
							/>
						</g>
					))}
				</g>
			);
		}

		const reactTag = SAFE_SVG_TAGS[lowerTag];
		if (!reactTag || reactTag === "svg") return null;

		const props: Record<string, unknown> = { key };
		for (const attr of Array.from(el.attributes)) {
			const nameLower = attr.name.toLowerCase();
			if (nameLower.startsWith("on")) continue;
			if (nameLower === "style") {
				const st = parseInlineSvgStyle(attr.value);
				if (st) props.style = st;
				continue;
			}
			const mappedName = SVG_ATTR_MAP[nameLower] ?? (ALLOWED_PLAIN_SVG_ATTRS.has(nameLower) ? nameLower : undefined);
			if (!mappedName) continue;
			let val = attr.value;
			if (mappedName === "id") {
				val = idMap.get(val.trim()) ?? `${scopePrefix}-${val.trim()}`;
			} else if (mappedName === "href") {
				if (!val.trim().startsWith("#")) continue;
				const ref = val.trim().slice(1);
				val = `#${idMap.get(ref) ?? `${scopePrefix}-${ref}`}`;
			} else if (mappedName === "fill" || mappedName === "stroke" || mappedName === "clipPath" || mappedName === "mask") {
				val = scopeUrlValue(val);
			}
			props[mappedName] = val;
		}

		const children: ReactNode[] = [];
		el.childNodes.forEach((child, ci) => {
			if (child.nodeType === 1) {
				const converted = convertElement(child as Element, `${key}-${ci}`);
				if (converted !== null) children.push(converted);
			} else if (child.nodeType === 3 && (reactTag === "text" || reactTag === "tspan")) {
				children.push(child.textContent);
			}
		});
		return createElement(reactTag, props, ...children);
	};

	const svgChildren: ReactNode[] = [];
	svgRoot.childNodes.forEach((child, ci) => {
		if (child.nodeType === 1) {
			const converted = convertElement(child as Element, `n-${ci}`);
			if (converted !== null) svgChildren.push(converted);
		}
	});

	const defaultH = ctx.tier === "xs" || ctx.tier === "wide" ? 96 : ctx.tier === "tall" ? 132 : 162;
	const targetH = node.heightByTier?.[ctx.tier] ?? node.height ?? defaultH;
	const stage = node.stage ?? "none";
	const caption = node.caption ? resolveText(node.caption, ctx) : "";
	const hint = node.actionHint ? resolveText(node.actionHint, ctx) : "";
	const wrapStyle: CSSProperties = {
		...(toneVar(node.tone) ?? {}),
		...(node.width ? { "--rw-svg-w": `${node.width}px` } : {}),
		"--rw-svg-h": `${targetH}px`,
	} as CSSProperties;

	const svgCanvas = (
		<svg className="rw-svg" viewBox={effectiveVb} preserveAspectRatio="xMidYMid meet" aria-hidden={!caption && !hint}>
			{svgChildren}
		</svg>
	);

	if (node.action) {
		const action = node.action;
		return (
			<button
				type="button"
				className={`rw-svg-wrap clickable stage-${stage}`}
				style={wrapStyle}
				title={hint || caption || undefined}
				aria-label={hint || caption || bi("点击交互", "Interact")}
				onClick={() => runtime.runAction(action, ctx)}
			>
				{svgCanvas}
				{caption && <span className="rw-svg-cap">{caption}</span>}
			</button>
		);
	}

	return (
		<div className={`rw-svg-wrap stage-${stage}`} style={wrapStyle}>
			{svgCanvas}
			{caption && <span className="rw-svg-cap">{caption}</span>}
		</div>
	);
}

// ── Main RichWidgetCard shell ───────────────────────────────────────

export function RichWidgetCard({ widget, spec }: { widget: Widget; spec: RichCardSpec }) {
	const canvas = useCanvas();
	const runtime = useRichCardRuntime(widget.id, spec);
	const rootRef = useRef<HTMLDivElement>(null);
	const [layout, setLayout] = useState<{ tier: CardSizeTier; compactH: boolean; cw: number; ch: number }>(() => {
		const [cw = 1, ch = 1] = spec.size?.default ?? [1, 1];
		const initTier: CardSizeTier = cw >= 2 && ch >= 2 ? "lg" : cw >= 2 ? "wide" : ch >= 2 ? "tall" : "xs";
		return { tier: initTier, compactH: ch <= 1 && !spec.bare, cw, ch };
	});

	useLayoutEffect(() => {
		const el = rootRef.current;
		if (!el) return;
		const measure = () => {
			const tile = el.closest<HTMLElement>(".w, .card");
			const body = el.closest<HTMLElement>(".w-body, .card-body") ?? el;
			const zoomed = !!el.closest(".w-zoom");
			const isFixedTile = Boolean(tile?.classList.contains("w") && !zoomed);

			const cs = getComputedStyle(body);
			const padX = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
			const padY = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0);
			const bodyW = Math.max(0, body.clientWidth - padX);
			if (!bodyW) return;

			let bodyH: number;
			let spanCw = 0;
			let spanCh = 0;
			if (isFixedTile && tile) {
				// Exact usable vertical height inside the tile after subtracting .w-head (if visible) and .w-foot!
				const head = tile.querySelector<HTMLElement>(":scope > .w-head:not(.bare)");
				const foot = tile.querySelector<HTMLElement>(":scope > .w-foot");
				const headH = head?.offsetHeight ?? 0;
				const footH = foot?.offsetHeight ?? 0;
				bodyH = Math.max(0, tile.clientHeight - headH - footH - padY);
				const rawCw = Number(tile.dataset.cw || tile.style.getPropertyValue("--cw"));
				const rawCh = Number(tile.dataset.ch || tile.style.getPropertyValue("--ch"));
				if (Number.isFinite(rawCw) && rawCw >= 1) spanCw = Math.round(rawCw);
				if (Number.isFinite(rawCh) && rawCh >= 1) spanCh = Math.round(rawCh);
			} else {
				// Conversation `.card` or `.w-zoom` grows naturally; don't artificially constrain height.
				bodyH = zoomed ? Math.max(body.clientHeight - padY, 420) : Math.max(body.clientHeight - padY, 320);
			}

			const span = spanCw && spanCh ? { cw: spanCw, ch: spanCh } : undefined;
			const nextTier = sizeTierFor(bodyW, bodyH, zoomed, span);
			const nextCompactH = isFixedTile && bodyH > 0 && bodyH < 185;
			const nextCw = spanCw || (nextTier === "wide" || nextTier === "lg" || nextTier === "zoom" ? 2 : 1);
			const nextCh = spanCh || (nextTier === "tall" || nextTier === "lg" || nextTier === "zoom" ? 2 : 1);
			setLayout((prev) =>
				prev.tier === nextTier && prev.compactH === nextCompactH && prev.cw === nextCw && prev.ch === nextCh
					? prev
					: { tier: nextTier, compactH: nextCompactH, cw: nextCw, ch: nextCh },
			);
		};
		measure();
		const obs = new ResizeObserver(measure);
		const tile = el.closest<HTMLElement>(".w, .card");
		const body = el.closest<HTMLElement>(".w-body, .card-body");
		if (tile) obs.observe(tile);
		if (body && body !== tile) obs.observe(body);
		if (!tile && !body) obs.observe(el);
		const mut = tile ? new MutationObserver(measure) : undefined;
		if (tile && mut) mut.observe(tile, { attributes: true, attributeFilter: ["data-cw", "data-ch", "style", "class"] });
		return () => {
			obs.disconnect();
			mut?.disconnect();
		};
	}, [spec.bare, spec.footer]);

	const appearance = useHostAppearance();
	const [justActed, setJustActed] = useState(false);
	const prevStateSigRef = useRef<string | null>(null);
	useEffect(() => {
		const sig = JSON.stringify(runtime.state);
		if (prevStateSigRef.current === null) {
			prevStateSigRef.current = sig;
			return;
		}
		if (prevStateSigRef.current !== sig) {
			prevStateSigRef.current = sig;
			setJustActed(true);
			const t = setTimeout(() => setJustActed(false), 720);
			return () => clearTimeout(t);
		}
	}, [runtime.state]);
	const isNarrow = layout.tier === "xs" || layout.tier === "tall";
	const isShort = layout.tier === "xs" || layout.tier === "wide";
	const ctx: CardEvalContext = {
		state: runtime.state,
		data: runtime.data,
		series: runtime.series,
		tier: layout.tier,
		cw: layout.cw,
		ch: layout.ch,
		isNarrow,
		isShort,
		compactH: layout.compactH,
		theme: appearance.theme,
		cardStyle: appearance.cardStyle,
	};
	const activeBody = resolveBodyForTier(spec, layout.tier);
	// Auto-tuck unscoped footer on short 1-row tiles (1×1 xs & compact 2×1 wide) because the hover action bar already provides one-click Refresh!
	const footerExplicitlyAllowsShort = Boolean(spec.footer?.showOn?.includes(layout.tier));
	const autoTuckShortFooter = (layout.tier === "xs" || (layout.tier === "wide" && layout.compactH)) && !footerExplicitlyAllowsShort;
	const showFooter = Boolean(spec.footer && !autoTuckShortFooter && isNodeVisible(spec.footer, ctx));

	const hasRefreshable = (spec.sources ?? []).some(
		(s) => s.kind === "weather" || s.kind === "siteTool" || s.kind === "json" || s.kind === "feed" || s.kind === "ai" || s.kind === "local",
	);
	const isInitialHydrating =
		runtime.loading &&
		(spec.sources ?? []).some((s) => s.kind !== "clock") &&
		(spec.sources ?? []).filter((s) => s.kind !== "clock").every((s) => runtime.data[s.id] === undefined);
	const icon = (spec.icon as IconName | undefined) ?? "sparkles";
	const tone: Tone = spec.tone ?? "indigo";
	const backdrop = resolveBackdrop(spec.backdrop, appearance);
	const effectiveDark = backdrop ? backdrop.dark : appearance.theme === "dark";
	// Only hide the card header when a scenic backdrop is present so plain-surface cards always retain their title & balanced height.
	const effectiveBare = Boolean(spec.bare && backdrop);

	const editWithAi = () => {
		canvas.quote({
			id: newId(),
			label: bi(`修改卡片「${widget.title}」`, `Edit card "${widget.title}"`),
			context: bi(
				`请使用 update_widget(id="${widget.id}") 修改桌面卡片「${widget.title}」。当前 spec：\n${JSON.stringify(spec)}`,
				`Use update_widget(id="${widget.id}") to update the desktop card "${widget.title}". Current spec:\n${JSON.stringify(spec)}`,
			),
		});
		canvas.toast(bi("已将卡片引用到输入框，直接说想怎么修改即可", "Card quoted in composer — describe your changes"));
	};

	return (
		<CardFrame
			icon={icon}
			tone={tone}
			title={widget.title}
			subtitle={spec.subtitle ? resolveText(spec.subtitle, ctx) : undefined}
			bare={effectiveBare}
			backdrop={backdrop}
			actions={
				<>
					{hasRefreshable && <IconButton icon={RotateCw} label={bi("刷新数据", "Refresh")} disabled={runtime.loading} onClick={() => runtime.refreshAll(true)} />}
					<IconButton icon={WandSparkles} label={bi("让 AI 修改此卡片", "Edit with AI")} onClick={editWithAi} />
					<IconButton
						icon={Trash2}
						label={bi("删除小组件", "Delete widget")}
						onClick={() => void deleteWidget(widget.id).then(() => canvas.report(bi(`删除了小组件「${widget.title}」`, `Deleted widget "${widget.title}"`)))}
					/>
				</>
			}
			footer={showFooter && spec.footer ? <CardErrorBoundary><RenderNode node={spec.footer} ctx={ctx} runtime={runtime} /></CardErrorBoundary> : undefined}
		>
			<div
				ref={rootRef}
				className="rw-root"
				style={TONES[tone] ? ({ "--rw-card-tone": TONES[tone] } as CSSProperties) : undefined}
				data-tier={layout.tier}
				data-cw={layout.cw}
				data-ch={layout.ch}
				data-narrow={isNarrow ? "true" : "false"}
				data-short={isShort ? "true" : "false"}
				data-compact-h={layout.compactH ? "true" : "false"}
				data-dark={effectiveDark ? "true" : "false"}
				data-theme={appearance.theme}
				data-card-style={appearance.cardStyle}
				data-backdrop={backdrop ? "on" : "off"}
				data-hydrating={isInitialHydrating ? "true" : "false"}
				data-just-acted={justActed ? "true" : "false"}
			>
				{isInitialHydrating && <div className="rw-loading-bar" aria-hidden="true" />}
				{runtime.error && <div className="rw-status err">{runtime.error}</div>}
				<CardErrorBoundary>
					<RenderNode node={activeBody} ctx={ctx} runtime={runtime} />
				</CardErrorBoundary>
			</div>
		</CardFrame>
	);
}
