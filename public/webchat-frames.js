// Runs in the page's own world at document_start on the web AI chat sites TokenyTab drives (manifest content_scripts).
// Chrome renders no frames in background tabs: requestAnimationFrame callbacks wait until the tab is shown, so sites
// that stream text or finish sending on the next frame (Claude, Grok, Gemini) look frozen to TokenyTab.
// Callbacks requested while the page is hidden are kept here, as Chrome would keep them. Each TokenyTab probe
// (every 160–300ms while it waits for a reply) dispatches `tokenytab:frame`, which runs them once, as one frame; a
// callback that asks for the next frame waits for the next probe. No loop of its own: when TokenyTab is not polling,
// the page behaves exactly as Chrome leaves it, and the queue goes to real frames once the tab is shown.
(() => {
	if (window.__tokenytabFrames) return;
	window.__tokenytabFrames = true;

	const nativeRaf = window.requestAnimationFrame;
	const nativeCancel = window.cancelAnimationFrame;
	let pending = new Map();
	let nextId = 1;

	window.requestAnimationFrame = function requestAnimationFrame(cb) {
		if (!document.hidden) return nativeRaf.call(window, cb);
		const id = -nextId++;
		pending.set(id, cb);
		return id;
	};
	window.cancelAnimationFrame = function cancelAnimationFrame(id) {
		if (id < 0) pending.delete(id);
		else nativeCancel.call(window, id);
	};

	document.addEventListener("tokenytab:frame", () => {
		if (!document.hidden || pending.size === 0) return;
		const now = performance.now();
		const callbacks = pending;
		pending = new Map();
		for (const cb of callbacks.values()) {
			try {
				cb(now);
			} catch (err) {
				queueMicrotask(() => {
					throw err;
				});
			}
		}
	});
	// The tab became visible again: hand queued callbacks to real frames.
	document.addEventListener("visibilitychange", () => {
		if (document.hidden || pending.size === 0) return;
		const callbacks = pending;
		pending = new Map();
		for (const cb of callbacks.values()) nativeRaf.call(window, cb);
	});
})();
