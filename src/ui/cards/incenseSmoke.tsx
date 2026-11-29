// 上香 smoke: thin wavy strands rise from the three lit sticks and drift up past the card's edge, so they are drawn on
// a page-wide canvas (portalled to <body>, under the topbar) rather than inside the card, which clips. Every puff is
// placed relative to its stick's tip as read from the DOM this frame, so the whole plume moves with the card when the
// page scrolls, a tile is dragged or zoomed. Puffs born a moment apart drift sideways at different speeds, which bends
// each strand into the slow curls of incense smoke before it thins out.
import { type RefObject, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { uiZoom } from "../../shared/appearance";

interface Puff {
	born: number;
	strand: number;
	/** Sideways speed (px/s), from the strand's sway at birth. */
	vx: number;
}

const LIFE_MS = 6500;
const EMIT_MS = 55;
const RISE = 34;
const SPRITE = 64;

/** A soft round puff in the smoke colour, drawn once and stamped with drawImage. */
function sprite(rgb: string): HTMLCanvasElement {
	const c = document.createElement("canvas");
	c.width = c.height = SPRITE;
	const g = c.getContext("2d")!;
	const grad = g.createRadialGradient(SPRITE / 2, SPRITE / 2, 0, SPRITE / 2, SPRITE / 2, SPRITE / 2);
	grad.addColorStop(0, `rgb(${rgb} / 100%)`);
	grad.addColorStop(0.45, `rgb(${rgb} / 45%)`);
	grad.addColorStop(1, `rgb(${rgb} / 0%)`);
	g.fillStyle = grad;
	g.fillRect(0, 0, SPRITE, SPRITE);
	return c;
}

/** Tips of the lit sticks in viewport px: the outer sticks lean out, so their tips are the top outer corners. */
function tips(host: HTMLElement): { x: number; y: number }[] {
	const sticks = host.querySelectorAll<HTMLElement>(".inc-stick");
	return [...sticks].map((s, i) => {
		const r = s.getBoundingClientRect();
		return { x: i === 0 ? r.left + 1 : i === sticks.length - 1 ? r.right - 1 : r.left + r.width / 2, y: r.top + 1 };
	});
}

export function IncenseSmoke({ sticks }: { sticks: RefObject<HTMLElement | null> }) {
	const canvasRef = useRef<HTMLCanvasElement>(null);

	useEffect(() => {
		const canvas = canvasRef.current;
		const ctx = canvas?.getContext("2d");
		if (!canvas || !ctx) return;
		const puffs: Puff[] = [];
		const phases = [0, 2.1, 4.3];
		let dark = document.documentElement.dataset.theme === "dark";
		let stamp = sprite(dark ? "226 226 234" : "112 112 124");
		let lastEmit = 0;
		const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
		let frame = 0;

		const resize = () => {
			const z = uiZoom();
			const dpr = devicePixelRatio || 1;
			canvas.style.width = `${innerWidth / z}px`;
			canvas.style.height = `${innerHeight / z}px`;
			canvas.width = Math.round(innerWidth * dpr);
			canvas.height = Math.round(innerHeight * dpr);
			ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
		};
		resize();
		window.addEventListener("resize", resize);

		const draw = (now: number) => {
			frame = requestAnimationFrame(draw);
			const host = sticks.current;
			const isDark = document.documentElement.dataset.theme === "dark";
			if (isDark !== dark) {
				dark = isDark;
				stamp = sprite(dark ? "226 226 234" : "112 112 124");
			}
			// A card that zooms open sits above the page layers: the smoke goes with it.
			const z = host?.closest(".w-zoom") ? "72" : "";
			if (canvas.style.zIndex !== z) canvas.style.zIndex = z;
			// 减少动画 (ours, switchable while it burns, or the system's): the embers glow, no smoke.
			if (document.documentElement.dataset.motion === "reduced" || reducedMotion.matches) {
				puffs.length = 0;
				ctx.clearRect(0, 0, innerWidth, innerHeight);
				return;
			}

			// Tips this frame; hidden (dragged, collapsed) or off screen (the other page) tips give no smoke.
			const onScreen = (tip: { x: number; y: number }) => tip.y > 0 && tip.x > 0 && tip.x < innerWidth && tip.y < innerHeight;
			const tipsNow = host ? tips(host).map((tip) => (onScreen(tip) ? tip : undefined)) : [];
			if (now - lastEmit >= EMIT_MS) {
				lastEmit = now;
				tipsNow.forEach((tip, strand) => {
					if (!tip) return;
					const t = now / 1000 + phases[strand];
					const vx = 7 * Math.sin(t * 1.15) + 4 * Math.sin(t * 0.47 + strand) + 2;
					puffs.push({ born: now, strand, vx });
				});
			}
			while (puffs.length && now - puffs[0].born > LIFE_MS) puffs.shift();

			ctx.clearRect(0, 0, innerWidth, innerHeight);
			const at = (p: Puff) => {
				const tip = tipsNow[p.strand];
				if (!tip) return undefined;
				const age = (now - p.born) / 1000;
				// rises a little slower as it cools; the sideways drift grows with age (the strand widens into curls)
				return { x: tip.x + p.vx * age + Math.sin(age * 1.9 + p.strand) * age * 3, y: tip.y - RISE * age + age * age * 1.2, k: (now - p.born) / LIFE_MS };
			};
			// thin strands near the tips: consecutive puffs of a stick joined
			ctx.lineCap = "round";
			const last: ({ x: number; y: number; k: number } | undefined)[] = [];
			for (const p of puffs) {
				const q = at(p);
				if (!q) continue;
				const prev = last[p.strand];
				last[p.strand] = q;
				if (!prev || q.k > 0.55) continue;
				ctx.strokeStyle = dark ? `rgb(226 226 234 / ${(0.42 * (1 - q.k / 0.55)).toFixed(3)})` : `rgb(112 112 124 / ${(0.36 * (1 - q.k / 0.55)).toFixed(3)})`;
				ctx.lineWidth = 0.9 + q.k * 5;
				ctx.beginPath();
				ctx.moveTo(prev.x, prev.y);
				ctx.lineTo(q.x, q.y);
				ctx.stroke();
			}
			// the strands thin out into soft puffs
			for (const p of puffs) {
				const q = at(p);
				if (!q) continue;
				const size = 3 + q.k * 34;
				ctx.globalAlpha = Math.min(1, q.k * 6) * (1 - q.k) ** 1.6 * (dark ? 0.16 : 0.13);
				ctx.drawImage(stamp, q.x - size / 2, q.y - size / 2, size, size);
			}
			ctx.globalAlpha = 1;
		};
		frame = requestAnimationFrame(draw);
		return () => {
			cancelAnimationFrame(frame);
			window.removeEventListener("resize", resize);
		};
	}, [sticks]);

	return createPortal(<canvas ref={canvasRef} className="inc-smoke-layer" aria-hidden />, document.body);
}
