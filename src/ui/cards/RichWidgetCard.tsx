// Renderer for TokenyTab v2 RichCardSpec widgets: responsive 5-tier sizing, rich backdrops,
// 14+ standard visual/interactive components, and AI iteration trigger.
import { Check, Minus, Plus, RotateCw, Trash2, WandSparkles, X } from "lucide-react";
import { Component, type CSSProperties, type ErrorInfo, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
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
	resolveNumber,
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
	return (
		<div className="rw-cd" style={toneVar(node.tone)}>
			{label && <span className="rw-eyebrow">{label}</span>}
			<div className="rw-cd-main">
				{diff < 0 && <span className="rw-cd-unit">已过</span>}
				<span className="rw-cd-num">{days}</span>
				<span className="rw-cd-unit">天</span>
				{(node.unit === "full" || days < 7) && (
					<>
						<span className="rw-cd-num">{String(hours).padStart(2, "0")}</span>
						<span className="rw-cd-unit">时</span>
						{ctx.tier !== "xs" && (
							<>
								<span className="rw-cd-num">{String(mins).padStart(2, "0")}</span>
								<span className="rw-cd-unit">分</span>
								{node.unit === "full" && (
									<>
										<span className="rw-cd-num">{String(secs).padStart(2, "0")}</span>
										<span className="rw-cd-unit">秒</span>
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
			<div className="rw-cd-sub">{new Date(targetMs).toLocaleDateString("zh-CN", { year: "numeric", month: "numeric", day: "numeric" })}</div>
		</div>
	);
}

function ChartNode({ node, ctx }: { node: Extract<CardNode, { type: "chart" }>; ctx: CardEvalContext }) {
	const resolvedSeries = typeof node.series === "string" ? resolveValue(node.series, ctx) : node.series;
	const values = Array.isArray(resolvedSeries) ? resolvedSeries.map((v) => Number(v)).filter((n) => Number.isFinite(n)) : [];
	const W = 240;
	const H = Math.max(40, Math.min(180, node.height ?? (ctx.tier === "xs" ? 52 : ctx.tier === "lg" || ctx.tier === "zoom" ? 104 : 64)));
	const color = node.tone ? TONES[node.tone] : "var(--accent)";
	if (values.length === 0) return <div className="rw-chart-empty">等待采集数据…</div>;
	if (values.length === 1) {
		const midY = Math.round(H * 0.55);
		return (
			<div className="rw-chart" style={toneVar(node.tone)}>
				<svg className="rw-chart-svg" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" style={{ height: H }}>
					<line x1={0} y1={midY} x2={W - 6} y2={midY} stroke={color} strokeWidth={1.8} strokeDasharray="4 4" opacity={0.45} />
					<circle cx={W - 6} cy={midY} r={4} fill={color} />
				</svg>
				<div className="rw-chart-labels">
					<span>已记录首点 · 后续刷新自动绘制曲线</span>
					<span>{values[0].toLocaleString("zh-CN", { maximumFractionDigits: 2 })}</span>
				</div>
			</div>
		);
	}

	const resolvedLabels = typeof node.labels === "string" ? resolveValue(node.labels, ctx) : node.labels;
	const labels = Array.isArray(resolvedLabels) ? resolvedLabels.map(String) : [];

	const min = Math.min(...values);
	const max = Math.max(...values);
	const range = max - min || 1;
	const padY = 6;
	const y = (v: number) => H - padY - ((v - min) / range) * (H - padY * 2);
	const mode = node.chartType ?? "area";

	return (
		<div className="rw-chart" style={toneVar(node.tone)}>
			<svg className="rw-chart-svg" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" style={{ height: H }}>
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
							const pts = values.map((v, i) => `${((i * W) / (values.length - 1)).toFixed(1)},${y(v).toFixed(1)}`);
							const d = `M${pts.join(" L")}`;
							const lastX = W;
							const lastY = y(values[values.length - 1]);
							return (
								<>
									{mode === "area" && <path d={`${d} L${W} ${H} L0 ${H} Z`} fill={color} opacity={0.16} />}
									<path d={d} fill="none" stroke={color} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" />
									<circle cx={lastX} cy={lastY} r={3.5} fill={color} />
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

function ChecklistNode({ node, runtime }: { node: Extract<CardNode, { type: "checklist" }>; runtime: RichCardRuntime }) {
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

	return (
		<div className="rw-check">
			{showHead && (
				<div className="rw-check-head">
					<span className="rw-check-title">{node.title ?? "待办清单"}</span>
					{node.showProgress && items.length > 0 && (
						<span className={`rw-check-badge${doneCount === items.length ? " all" : ""}`}>
							{doneCount} / {items.length}
						</span>
					)}
				</div>
			)}
			<div className="rw-check-items">
				{items.map((item) => (
					<div key={item.id} className={`rw-check-row${item.done ? " done" : ""}`}>
						<button type="button" className={`rw-check-btn${item.done ? " on" : ""}`} aria-pressed={item.done} onClick={() => runtime.toggleChecklistItem(node.stateKey, item.id)}>
							<Check className="i s" />
						</button>
						<span className="rw-check-text" onClick={() => runtime.toggleChecklistItem(node.stateKey, item.id)}>
							{item.text}
						</span>
						{node.allowAdd && (
							<button type="button" className="rw-check-rm" title="移除" onClick={() => runtime.removeChecklistItem(node.stateKey, item.id)}>
								<X className="i s" />
							</button>
						)}
					</div>
				))}
			</div>
			{node.allowAdd && (
				<form
					className="rw-check-add"
					onSubmit={(e) => {
						e.preventDefault();
						if (!draft.trim()) return;
						runtime.addChecklistItem(node.stateKey, draft);
						setDraft("");
					}}
				>
					<input value={draft} placeholder={node.placeholder ?? "+ 添加一项，回车确认"} onChange={(e) => setDraft(e.target.value)} />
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
			const resolvedDir = node.dir === "auto" ? (ctx.tier === "wide" || ctx.tier === "lg" || ctx.tier === "zoom" ? "row" : "col") : (node.dir ?? "col");
			const rawGap: unknown = node.gap;
			const gapClass = typeof rawGap === "string" ? `gap-${rawGap}` : typeof rawGap === "number" ? "" : "gap-sm";
			const normAlign = typeof node.align === "string" ? node.align.replace(/^flex-/, "") : "";
			const normJustify = typeof node.justify === "string" ? node.justify.replace(/^space-/, "").replace(/^flex-/, "") : "";
			const cls = [
				"rw-stack",
				resolvedDir,
				gapClass,
				normAlign ? `align-${normAlign}` : "",
				normJustify ? `justify-${normJustify}` : "",
				node.wrap ? "wrap" : "",
			]
				.filter(Boolean)
				.join(" ");
			const children = Array.isArray(node.children) ? node.children : [];
			return (
				<div className={cls} style={typeof rawGap === "number" ? { gap: Math.max(2, Math.min(28, rawGap)) } : undefined}>
					{children.map((child, i) => (
						<RenderNode key={i} node={child} ctx={ctx} runtime={runtime} />
					))}
				</div>
			);
		}
		case "grid": {
			const cols =
				node.cols === "auto" || !node.cols
					? `repeat(auto-fit, minmax(min(100%, ${node.minColWidth ?? (ctx.tier === "xs" ? 96 : 120)}px), 1fr))`
					: `repeat(${ctx.tier === "xs" ? Math.min(2, node.cols) : node.cols}, minmax(0, 1fr))`;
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
			const value = resolveText(node.value, ctx);
			const unit = resolveText(node.unit, ctx);
			const delta = node.delta !== undefined ? resolveText(node.delta, ctx) : "";
			const sub = resolveText(node.sub, ctx);
			return (
				<div className={`rw-hero${node.align === "center" ? " center" : ""}`} style={toneVar(node.tone)}>
					{label && <span className="rw-eyebrow">{label}</span>}
					<div className="rw-hero-row">
						<span className="rw-hero-val">{value}</span>
						{unit && <span className="rw-hero-unit">{unit}</span>}
						{delta && delta !== "—" && <span className={`rw-delta ${deltaTone(delta)}`}>{delta}</span>}
					</div>
					{sub && <span className="rw-hero-sub">{sub}</span>}
				</div>
			);
		}
		case "kpi": {
			const label = resolveText(node.label, ctx);
			const value = resolveText(node.value, ctx);
			const unit = resolveText(node.unit, ctx);
			const delta = node.delta !== undefined ? resolveText(node.delta, ctx) : "";
			const sub = resolveText(node.sub, ctx);
			const isLong = value.length > 16;
			return (
				<div className={`rw-kpi${isLong ? " prose" : ""}`} style={toneVar(node.tone)}>
					<span className="rw-kpi-label">{label}</span>
					<div className="rw-kpi-row">
						<span className={`rw-kpi-val${isLong ? " long" : ""}`}>{value}</span>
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
			const px = ctx.compactH ? Math.min(basePx, 62) : ctx.tier === "xs" ? Math.min(basePx, 74) : basePx;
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
			return (
				<div className={`rw-ring${ctx.tier === "xs" ? " compact" : ""}`} style={toneVar(node.tone)}>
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
					{(label || sub) && (
						<div className="rw-ring-meta">
							{label && <b>{label}</b>}
							{sub && <span>{sub}</span>}
						</div>
					)}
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
			const listArr = Array.isArray(rawItems) ? rawItems : [];
			const defaultLimit = ctx.tier === "xs" ? 3 : ctx.tier === "wide" ? 4 : ctx.tier === "tall" ? 7 : 10;
			const sliced = listArr.slice(0, node.limit ?? defaultLimit);
			if (!sliced.length) return <div className="rw-status">{node.emptyText ?? "暂无内容"}</div>;
			return (
				<div className={`rw-list${node.compact ? " compact" : ""}`}>
					{sliced.map((rawItem, idx) => {
						const itemCtx: CardEvalContext = { ...ctx, item: rawItem, $index: idx };
						let resolved: CardListItem;
						if (node.template) {
							resolved = {
								title: resolveText(node.template.title, itemCtx),
								sub: node.template.sub ? resolveText(node.template.sub, itemCtx) : undefined,
								value: node.template.value ? resolveText(node.template.value, itemCtx) : undefined,
								badge: node.template.badge ? resolveText(node.template.badge, itemCtx) : undefined,
								url: node.template.url ? resolveText(node.template.url, itemCtx) : undefined,
								tone: node.template.tone,
							};
						} else if (rawItem && typeof rawItem === "object") {
							const o = rawItem as Record<string, unknown>;
							resolved = {
								title: resolveText(String(o.title ?? o.label ?? o.city ?? ""), itemCtx),
								sub: o.sub ? resolveText(String(o.sub), itemCtx) : undefined,
								value: o.value !== undefined ? resolveText(String(o.value), itemCtx) : o.time !== undefined ? resolveText(String(o.time), itemCtx) : undefined,
								badge: o.badge ? resolveText(String(o.badge), itemCtx) : undefined,
								url: o.url ? resolveText(String(o.url), itemCtx) : undefined,
								tone: o.tone as CardTone | undefined,
							};
						} else {
							resolved = { title: String(rawItem) };
						}
						const safeUrl = resolved.url && /^https?:\/\//i.test(resolved.url) ? resolved.url : undefined;
						const rawObj = rawItem && typeof rawItem === "object" ? (rawItem as Record<string, unknown>) : undefined;
						const hasClockDial = rawObj && typeof rawObj.time === "string" && typeof rawObj.isDay === "boolean";
						const inner = (
							<>
								{safeUrl ? (
									<Favicon url={safeUrl} />
								) : hasClockDial ? (
									<MiniDial time={String(rawObj.time)} isDay={Boolean(rawObj.isDay)} />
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
								{resolved.value && <span className={`rw-list-val${hasClockDial ? " clock" : ""}`}>{resolved.value}</span>}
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
			return <ChecklistNode node={node} runtime={runtime} />;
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
			return (
				<div className="rw-step">
					{node.label && <span className="rw-step-label">{resolveText(node.label, ctx)}</span>}
					<button
						type="button"
						className="rw-step-btn"
						disabled={atMin}
						aria-label="减少"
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
						className="rw-step-btn"
						disabled={atMax}
						aria-label="增加"
						onClick={() => runtime.runAction({ kind: "inc", key: node.stateKey, by: step, min: node.min, max: node.max }, ctx)}
					>
						<Plus className="i s" />
					</button>
				</div>
			);
		}
	}
}

// ── Main RichWidgetCard shell ───────────────────────────────────────

export function RichWidgetCard({ widget, spec }: { widget: Widget; spec: RichCardSpec }) {
	const canvas = useCanvas();
	const runtime = useRichCardRuntime(widget.id, spec);
	const rootRef = useRef<HTMLDivElement>(null);
	const [layout, setLayout] = useState<{ tier: CardSizeTier; compactH: boolean }>(() => {
		const [cw = 1, ch = 1] = spec.size?.default ?? [1, 1];
		const initTier: CardSizeTier = cw >= 2 && ch >= 2 ? "lg" : cw >= 2 ? "wide" : ch >= 2 ? "tall" : "xs";
		return { tier: initTier, compactH: ch <= 1 && !spec.bare };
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
			if (isFixedTile && tile) {
				// Exact usable vertical height inside the tile after subtracting .w-head (if visible) and .w-foot!
				const head = tile.querySelector<HTMLElement>(":scope > .w-head:not(.bare)");
				const foot = tile.querySelector<HTMLElement>(":scope > .w-foot");
				const headH = head?.offsetHeight ?? 0;
				const footH = foot?.offsetHeight ?? 0;
				bodyH = Math.max(0, tile.clientHeight - headH - footH - padY);
			} else {
				// Conversation `.card` or `.w-zoom` grows naturally; don't artificially constrain height.
				bodyH = zoomed ? Math.max(body.clientHeight - padY, 420) : Math.max(body.clientHeight - padY, 320);
			}

			const nextTier = sizeTierFor(bodyW, bodyH, zoomed);
			const nextCompactH = isFixedTile && bodyH > 0 && bodyH < 185;
			setLayout((prev) => (prev.tier === nextTier && prev.compactH === nextCompactH ? prev : { tier: nextTier, compactH: nextCompactH }));
		};
		measure();
		const obs = new ResizeObserver(measure);
		const tile = el.closest<HTMLElement>(".w, .card");
		const body = el.closest<HTMLElement>(".w-body, .card-body");
		if (tile) obs.observe(tile);
		if (body && body !== tile) obs.observe(body);
		if (!tile && !body) obs.observe(el);
		return () => obs.disconnect();
	}, [spec.bare, spec.footer]);

	const appearance = useHostAppearance();
	const ctx: CardEvalContext = {
		state: runtime.state,
		data: runtime.data,
		series: runtime.series,
		tier: layout.tier,
		compactH: layout.compactH,
		theme: appearance.theme,
		cardStyle: appearance.cardStyle,
	};

	const hasRefreshable = (spec.sources ?? []).some((s) => s.kind === "json" || s.kind === "feed" || s.kind === "ai" || s.kind === "local");
	const icon = (spec.icon as IconName | undefined) ?? "sparkles";
	const tone: Tone = spec.tone ?? "indigo";
	const backdrop = resolveBackdrop(spec.backdrop, appearance);
	const effectiveDark = backdrop ? backdrop.dark : appearance.theme === "dark";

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
			bare={spec.bare}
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
			footer={spec.footer ? <CardErrorBoundary><RenderNode node={spec.footer} ctx={ctx} runtime={runtime} /></CardErrorBoundary> : undefined}
		>
			<div
				ref={rootRef}
				className="rw-root"
				data-tier={layout.tier}
				data-compact-h={layout.compactH ? "true" : "false"}
				data-dark={effectiveDark ? "true" : "false"}
				data-theme={appearance.theme}
				data-card-style={appearance.cardStyle}
				data-backdrop={backdrop ? "on" : "off"}
			>
				{runtime.error && <div className="rw-status err">{runtime.error}</div>}
				<CardErrorBoundary>
					<RenderNode node={spec.body} ctx={ctx} runtime={runtime} />
				</CardErrorBoundary>
			</div>
		</CardFrame>
	);
}
