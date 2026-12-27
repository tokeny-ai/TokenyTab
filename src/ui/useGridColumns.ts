import { type RefObject, useLayoutEffect, useState } from "react";

/** The configured column count is an upper bound. Resizing never writes to saved layout settings. */
export function useGridColumns(grid: RefObject<HTMLElement | null>, limit: number, minCell: number) {
	const [capacity, setCapacity] = useState(Infinity);
	useLayoutEffect(() => {
		const el = grid.current;
		if (!el) return;
		const css = getComputedStyle(el);
		const gap = parseFloat(css.columnGap) || 0;
		const update = (width: number) => {
			if (width > 0) setCapacity(Math.max(1, Math.floor((width + gap) / (minCell + gap))));
		};
		update(el.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight));
		const observer = new ResizeObserver(([entry]) => update(entry.contentRect.width));
		observer.observe(el);
		return () => observer.disconnect();
	}, [grid, minCell]);
	return Math.min(limit, capacity);
}
