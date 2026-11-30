// Direct pointer drag-to-reorder for site tiles (NavSites & SitesCard):
// No long-press required — moving >= 6px after left pointer-down starts dragging immediately with a
// lifted floating ghost, static grid-slot hit-testing (immune to FLIP animation oscillation), live FLIP
// sibling gliding, optimistic order persistence (no snap-back flash while IndexedDB writes), and a
// smooth automatic landing animation into the destination slot on release.
import { type PointerEvent as ReactPointerEvent, type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import { uiZoom } from "../../shared/appearance";
import type { NavSite } from "../../shared/nav";

const DRAG_THRESHOLD = 6;
const SETTLE_MS = 180;
const COMMIT_FALLBACK_MS = 1500;
const reducedMotion = () => document.documentElement.dataset.motion === "reduced";

const orderKey = (list: NavSite[]) => list.map((x) => x.id).join("\0");

function sameIdSet(a: NavSite[], b: NavSite[]): boolean {
	if (a.length !== b.length) return false;
	const ids = new Set(a.map((x) => x.id));
	return b.every((x) => ids.has(x.id));
}

function syncItems(order: NavSite[], source: NavSite[]): NavSite[] {
	const byId = new Map(source.map((x) => [x.id, x]));
	return order.map((x) => byId.get(x.id) ?? x);
}

export function reorderSiteList<T extends { id: string }>(items: T[], fromId: string, toId: string): T[] {
	const a = items.findIndex((i) => i.id === fromId);
	const b = items.findIndex((i) => i.id === toId);
	if (a < 0 || b < 0 || a === b) return items;
	const copy = [...items];
	const [moved] = copy.splice(a, 1);
	copy.splice(b, 0, moved);
	return copy;
}

interface PendingCommit {
	orderKey: string;
	baseOrderKey: string;
	timer: number;
}

interface PendingSettle {
	ghost: HTMLElement;
	id: string;
	started: boolean;
	complete?: () => void;
}

interface SlotBox {
	left: number;
	top: number;
	right: number;
	bottom: number;
	cx: number;
	cy: number;
	w: number;
	h: number;
}

export function useSiteDrag({
	sites,
	enabled,
	gridRef,
	onCommit,
}: {
	sites: NavSite[];
	enabled: boolean;
	gridRef: RefObject<HTMLElement | null>;
	onCommit: (next: NavSite[]) => void;
}) {
	const [dragId, setDragId] = useState<string>();
	const [settling, setSettling] = useState(false);
	const [liveSites, setLiveSites] = useState<NavSite[] | null>(null);

	const sitesRef = useRef(sites);
	sitesRef.current = sites;
	const onCommitRef = useRef(onCommit);
	onCommitRef.current = onCommit;
	const activeDragRef = useRef(false);
	const pendingCommitRef = useRef<PendingCommit | null>(null);
	const pendingSettleRef = useRef<PendingSettle | null>(null);
	const flipRects = useRef<Map<string, DOMRect>>(undefined);
	const cleanupRef = useRef<(() => void) | undefined>(undefined);

	// Derive the displayed list: while dragging/settling, or while waiting for async IndexedDB commit to
	// round-trip back through `sites`, keep the optimistic order so tiles never snap back and flash.
	// If `sites` switches to a different ID set (e.g. changing nav group), drop the optimistic order immediately.
	const orderedSites =
		liveSites && (dragId !== undefined || sameIdSet(liveSites, sites)) ? (dragId !== undefined ? liveSites : syncItems(liveSites, sites)) : sites;
	const orderedSitesRef = useRef(orderedSites);
	orderedSitesRef.current = orderedSites;

	// Clear the optimistic order once persisted `sites` catches up (or changes externally).
	useEffect(() => {
		const pending = pendingCommitRef.current;
		if (!pending) {
			if (!activeDragRef.current && !pendingSettleRef.current && liveSites !== null) {
				setLiveSites(null);
			}
			return;
		}
		const incomingKey = orderKey(sites);
		const arrived = incomingKey === pending.orderKey;
		const changedExternally = incomingKey !== pending.baseOrderKey || (liveSites !== null && !sameIdSet(liveSites, sites));
		if (arrived || changedExternally) {
			window.clearTimeout(pending.timer);
			pendingCommitRef.current = null;
			if (!activeDragRef.current) setLiveSites(null);
		}
	}, [sites, liveSites]);

	// FLIP animation whenever tiles reorder during drag (or revert on Escape).
	useLayoutEffect(() => {
		const before = flipRects.current;
		flipRects.current = undefined;
		const grid = gridRef.current;
		if (!before || !grid || reducedMotion()) return;
		const z = uiZoom();
		for (const el of grid.querySelectorAll<HTMLElement>("[data-site-id]")) {
			const id = el.dataset.siteId;
			if (!id || id === dragId) continue;
			const a = before.get(id);
			if (!a || !a.width) continue;
			// Cancel any in-flight FLIP animation before measuring the true resting layout rect `b`.
			for (const anim of el.getAnimations()) anim.cancel();
			const b = el.getBoundingClientRect();
			if (!b.width) continue;
			const dx = (a.left - b.left) / z;
			const dy = (a.top - b.top) / z;
			if (Math.abs(dx) < 1 && Math.abs(dy) < 1) continue;
			el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], {
				duration: 200,
				easing: "cubic-bezier(.2,.8,.2,1)",
			});
		}
	}, [orderedSites, dragId, gridRef]);

	// Smoothly glide the lifted ghost into its destination slot rect on drop before revealing the real tile.
	useLayoutEffect(() => {
		if (!settling) return;
		const job = pendingSettleRef.current;
		if (!job || job.started) return;
		job.started = true;

		const { ghost, id } = job;
		let done = false;
		let anim: Animation | undefined;
		let timer: number | undefined;

		const complete = () => {
			if (done) return;
			done = true;
			if (timer !== undefined) window.clearTimeout(timer);
			anim?.cancel();
			ghost.remove();
			if (pendingSettleRef.current === job) pendingSettleRef.current = null;
			setDragId(undefined);
			setSettling(false);
		};
		job.complete = complete;

		const grid = gridRef.current;
		const target = grid?.querySelector<HTMLElement>(`[data-site-id="${CSS.escape(id)}"]`);
		if (!target || reducedMotion()) {
			complete();
			return;
		}

		const z = uiZoom();
		const targetRect = target.getBoundingClientRect();
		const destLeft = targetRect.left / z;
		const destTop = targetRect.top / z;
		const curLeft = parseFloat(ghost.style.left);
		const curTop = parseFloat(ghost.style.top);
		const dx = Number.isFinite(curLeft) ? destLeft - curLeft : 0;
		const dy = Number.isFinite(curTop) ? destTop - curTop : 0;

		ghost.style.transition = "none";
		ghost.style.left = `${destLeft}px`;
		ghost.style.top = `${destTop}px`;
		ghost.style.transform = "none";
		ghost.style.opacity = "1";
		ghost.style.filter = "none";

		anim = ghost.animate(
			[
				{
					transform: `translate(${-dx}px, ${-dy}px) scale(1.08)`,
					opacity: 0.96,
					filter: "drop-shadow(0 14px 24px rgb(0 0 0 / 26%))",
				},
				{
					transform: "translate(0px, 0px) scale(1)",
					opacity: 1,
					filter: "drop-shadow(0 0 0 rgb(0 0 0 / 0%))",
				},
			],
			{ duration: SETTLE_MS, easing: "cubic-bezier(.2, .8, .2, 1)", fill: "forwards" },
		);
		anim.onfinish = complete;
		anim.oncancel = complete;
		timer = window.setTimeout(complete, SETTLE_MS + 60);
	}, [settling, dragId, gridRef]);

	useEffect(
		() => () => {
			cleanupRef.current?.();
			pendingSettleRef.current?.complete?.();
			if (pendingCommitRef.current) {
				window.clearTimeout(pendingCommitRef.current.timer);
				pendingCommitRef.current = null;
			}
		},
		[],
	);

	const captureFlip = () => {
		const grid = gridRef.current;
		if (!grid) return;
		const map = new Map<string, DOMRect>();
		for (const el of grid.querySelectorAll<HTMLElement>("[data-site-id]")) {
			if (el.dataset.siteId) map.set(el.dataset.siteId, el.getBoundingClientRect());
		}
		flipRects.current = map;
	};

	const onPointerDown = (s: NavSite) => (e: ReactPointerEvent<HTMLElement>) => {
		if (!enabled || e.button !== 0) return;
		if ((e.target as Element).closest(".rm-site")) return;
		// Prevent parent BoardGrid card drag when dragging a site icon inside SitesCard.
		e.stopPropagation();

		// Finish any in-flight landing animation immediately so rapid back-to-back drags stay crisp.
		pendingSettleRef.current?.complete?.();

		const tile = e.currentTarget;
		const startX = e.clientX;
		const startY = e.clientY;
		const rect = tile.getBoundingClientRect();
		const offsetX = startX - rect.left;
		const offsetY = startY - rect.top;

		let active = false;
		let moved = false;
		let ghost: HTMLElement | undefined;
		let currentList: NavSite[] = [...orderedSitesRef.current];
		let slotBoxes: SlotBox[] = [];

		const placeGhost = (clientX: number, clientY: number) => {
			if (!ghost) return;
			const z = uiZoom();
			ghost.style.left = `${(clientX - offsetX) / z}px`;
			ghost.style.top = `${(clientY - offsetY) / z}px`;
		};

		// Hit-test against the static grid slots captured before any FLIP transforms, so gliding siblings
		// can never intercept the pointer and cause back-and-forth oscillation.
		const hitSlotIndex = (clientX: number, clientY: number): number => {
			const grid = gridRef.current;
			if (!grid || slotBoxes.length === 0) return -1;
			const gr = grid.getBoundingClientRect();
			const x = clientX - gr.left;
			const y = clientY - gr.top;
			const pad = 4;
			for (let i = 0; i < slotBoxes.length; i++) {
				const b = slotBoxes[i];
				if (x >= b.left - pad && x <= b.right + pad && y >= b.top - pad && y <= b.bottom + pad) {
					return i;
				}
			}
			const gridPad = 24;
			if (x < -gridPad || x > gr.width + gridPad || y < -gridPad || y > gr.height + gridPad) {
				return -1;
			}
			let bestIdx = -1;
			let bestDist = Infinity;
			for (let i = 0; i < slotBoxes.length; i++) {
				const b = slotBoxes[i];
				const dist = Math.hypot(x - b.cx, y - b.cy);
				const maxDist = Math.max(b.w, b.h) * 1.1;
				if (dist < bestDist && dist <= maxDist) {
					bestDist = dist;
					bestIdx = i;
				}
			}
			return bestIdx;
		};

		const moveToIndex = (targetIdx: number): boolean => {
			const fromIdx = currentList.findIndex((item) => item.id === s.id);
			if (fromIdx < 0 || targetIdx < 0 || targetIdx >= currentList.length || fromIdx === targetIdx) return false;
			captureFlip();
			const next = [...currentList];
			const [item] = next.splice(fromIdx, 1);
			next.splice(targetIdx, 0, item);
			currentList = next;
			moved = true;
			setLiveSites(next);
			return true;
		};

		const activate = (clientX: number, clientY: number) => {
			active = true;
			activeDragRef.current = true;
			if (pendingCommitRef.current) {
				window.clearTimeout(pendingCommitRef.current.timer);
				pendingCommitRef.current = null;
			}
			const grid = gridRef.current;
			if (grid) {
				const gr = grid.getBoundingClientRect();
				slotBoxes = [...grid.querySelectorAll<HTMLElement>("[data-site-id]")].map((el) => {
					for (const a of el.getAnimations()) a.cancel();
					const r = el.getBoundingClientRect();
					return {
						left: r.left - gr.left,
						top: r.top - gr.top,
						right: r.right - gr.left,
						bottom: r.bottom - gr.top,
						cx: r.left - gr.left + r.width / 2,
						cy: r.top - gr.top + r.height / 2,
						w: r.width,
						h: r.height,
					};
				});
			}

			const z = uiZoom();
			const cs = getComputedStyle(tile);
			const clone = tile.cloneNode(true) as HTMLElement;
			clone.classList.remove("dragging");
			clone.removeAttribute("data-site-drag");
			clone.classList.add("site-drag-ghost");
			clone.setAttribute("aria-hidden", "true");
			clone.style.boxSizing = "border-box";
			clone.style.width = `${rect.width / z}px`;
			clone.style.height = `${rect.height / z}px`;
			clone.style.padding = cs.padding;
			clone.style.gap = cs.gap;
			clone.style.alignContent = cs.alignContent;
			clone.style.color = cs.color;
			clone.style.setProperty("--icon", cs.getPropertyValue("--icon").trim() || "54px");
			clone.style.setProperty("--icon-r", cs.getPropertyValue("--icon-r").trim() || "14px");
			document.body.append(clone);
			ghost = clone;
			placeGhost(clientX, clientY);
			document.body.classList.add("site-dragging");
			setSettling(false);
			setDragId(s.id);
			setLiveSites(currentList);
		};

		const onMove = (ev: PointerEvent) => {
			if (!active) {
				if (Math.hypot(ev.clientX - startX, ev.clientY - startY) < DRAG_THRESHOLD) return;
				activate(ev.clientX, ev.clientY);
			}
			ev.preventDefault();
			placeGhost(ev.clientX, ev.clientY);

			const targetIdx = hitSlotIndex(ev.clientX, ev.clientY);
			if (targetIdx >= 0) moveToIndex(targetIdx);
		};

		const finish = (cancelled: boolean) => {
			window.removeEventListener("pointermove", onMove);
			window.removeEventListener("pointerup", onUp);
			window.removeEventListener("pointercancel", onCancel);
			window.removeEventListener("keydown", onKey, true);
			cleanupRef.current = undefined;

			if (!active) return;
			activeDragRef.current = false;
			document.body.classList.remove("site-dragging");

			// Suppress the trailing click emitted on mouseup after dragging so the link never opens accidentally.
			const blockClick = (ev: MouseEvent) => {
				ev.preventDefault();
				ev.stopPropagation();
			};
			window.addEventListener("click", blockClick, { capture: true, once: true });
			setTimeout(() => window.removeEventListener("click", blockClick, { capture: true }), 120);

			if (!cancelled && moved) {
				// Keep liveSites pinned to the committed order until async storage persistence catches up.
				const committed = currentList;
				const key = orderKey(committed);
				const baseKey = orderKey(sitesRef.current);
				if (pendingCommitRef.current) window.clearTimeout(pendingCommitRef.current.timer);
				const timer = window.setTimeout(() => {
					if (pendingCommitRef.current?.orderKey === key) {
						pendingCommitRef.current = null;
						if (!activeDragRef.current) setLiveSites(null);
					}
				}, COMMIT_FALLBACK_MS);
				pendingCommitRef.current = { orderKey: key, baseOrderKey: baseKey, timer };
				setLiveSites(committed);
				onCommitRef.current(committed);
			} else {
				if (cancelled && moved) captureFlip();
				setLiveSites(null);
			}

			if (ghost) {
				pendingSettleRef.current = { ghost, id: s.id, started: false };
				ghost = undefined;
				setSettling(true);
			} else {
				setDragId(undefined);
				setSettling(false);
			}
		};

		const onUp = (ev: PointerEvent) => {
			if (active) {
				const targetIdx = hitSlotIndex(ev.clientX, ev.clientY);
				if (targetIdx >= 0) moveToIndex(targetIdx);
			}
			finish(false);
		};
		const onCancel = () => finish(true);
		const onKey = (ev: KeyboardEvent) => {
			if (ev.key === "Escape") {
				ev.preventDefault();
				ev.stopPropagation();
				finish(true);
			}
		};

		cleanupRef.current?.();
		cleanupRef.current = () => finish(true);
		window.addEventListener("pointermove", onMove, { passive: false });
		window.addEventListener("pointerup", onUp);
		window.addEventListener("pointercancel", onCancel);
		window.addEventListener("keydown", onKey, true);
	};

	const itemProps = (s: NavSite) => ({
		"data-site-id": s.id,
		"data-site-drag": dragId === s.id ? (settling ? "settling" : "dragging") : undefined,
		draggable: false,
		onPointerDown: enabled ? onPointerDown(s) : undefined,
	});

	return {
		orderedSites,
		dragId,
		itemProps,
	};
}
