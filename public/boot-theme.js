// Synchronous pre-paint bootstrap for newtab.html and sidepanel.html.
// Restores the last applied theme, wallpaper, CSS tokens, and UI zoom from localStorage before the
// first browser paint so opening a new tab or refreshing never flashes the default background.
(() => {
	const BOOT_KEY = "tokenytab-boot-appearance";
	const CUSTOM_WP_KEY = "tokenytab-boot-custom-wp";
	const root = document.documentElement;
	try {
		const cachedLang = localStorage.getItem("tokenytab-lang");
		if (cachedLang === "zh-CN" || cachedLang === "en") root.lang = cachedLang;
		else root.lang = (navigator.language || "").toLowerCase().startsWith("zh") ? "zh-CN" : "en";
		const raw = localStorage.getItem(BOOT_KEY);
		if (!raw) return;
		const data = JSON.parse(raw);
		const a = data && data.appearance;
		const wp = data && data.wp;
		if (!a || !wp) return;

		const isCustom = a.wallpaper === "custom" && !a.dailyWallpaper;
		let wpCss = typeof wp.css === "string" ? wp.css : "none";
		let wpId = typeof wp.id === "string" ? wp.id : "none";
		if (isCustom) {
			const cachedUrl = localStorage.getItem(CUSTOM_WP_KEY);
			if (cachedUrl) {
				wpCss = `url("${cachedUrl}")`;
				wpId = "custom";
			} else {
				wpCss = "none";
				wpId = "none";
			}
		}

		const isDark =
			a.theme !== "auto"
				? a.theme === "dark"
				: wp.toned
					? !!wp.dark
					: matchMedia("(prefers-color-scheme: dark)").matches;

		root.dataset.theme = isDark ? "dark" : "light";
		root.dataset.card = a.cardStyle || "glass";
		root.dataset.iconFill = a.iconFill || "color";
		root.dataset.labels = a.showLabels === false ? "off" : "on";
		root.dataset.updown = a.upDown || "cn";
		root.dataset.wp = wpId === "glow" || wpId === "none" ? "off" : "on";
		root.dataset.motion = a.reduceMotion ? "reduced" : "full";

		const iconSize = Number(a.iconSize) || 46;
		const iconR =
			a.iconShape === "circle"
				? "50%"
				: `${Math.round(iconSize * (a.iconShape === "square" ? 0.16 : 0.3))}px`;

		const s = root.style;
		if (a.accent) s.setProperty("--accent", a.accent);
		s.setProperty("--w", a.width ? `${a.width}px` : "calc(100vw / var(--zoom, 1) - 96px)");
		if (a.composerWidth) s.setProperty("--composer-w", `${a.composerWidth}px`);
		if (a.widgetCols) s.setProperty("--wcols", String(a.widgetCols));
		if (a.navCols) s.setProperty("--nav-cols", String(a.navCols));
		if (a.radius !== undefined) s.setProperty("--rc", `${a.radius}px`);
		s.setProperty("--icon", `${iconSize}px`);
		s.setProperty("--icon-r", iconR);
		s.setProperty("--wallpaper", wpCss);
		s.setProperty("--wp-blur", `${Number(a.wallpaperBlur) || 0}px`);
		s.setProperty("--wp-dim", String((Number(a.wallpaperDim) || 0) / 100));
		s.setProperty("--glass-alpha", `${a.glassOpacity ?? 15}%`);
		s.setProperty("--glass-blur", `${a.glassBlur ?? 24}px`);
		if (a.fontSize) s.fontSize = `${a.fontSize}px`;

		// Apply UI scale synchronously on newtab so layout never jumps on first paint.
		if (location.pathname.endsWith("newtab.html")) {
			const scale = a.autoScale
				? Math.round(Math.max(0.78, Math.min(1, innerWidth / 1440, innerHeight / 820)) * 100) / 100
				: 1;
			s.zoom = scale === 1 ? "" : String(scale);
			s.setProperty("--zoom", String(scale));
		}

		// Kick off local WebP wallpaper decoding while <head> is still parsing.
		const match = /^url\(["']?(\/wallpapers\/[^"')]+)["']?\)$/.exec(wpCss);
		if (match && document.head) {
			const link = document.createElement("link");
			link.rel = "preload";
			link.as = "image";
			link.href = match[1];
			document.head.appendChild(link);
		}
	} catch {
		/* storage unavailable or malformed cache; ShellProvider will apply normally */
	}
})();
