// Page → readable text + result items. Self-contained (no closures, no imports at runtime) so it can be
// injected into a tab with chrome.scripting.executeScript, and also run on a DOMParser document.
import type { SiteToolCards } from "./types";

export interface ExtractedItem {
	title: string;
	url: string;
	snippet?: string;
	image?: string;
	/** Image searches: the picture at a size worth processing (the largest srcset candidate up to 2400px wide). */
	full?: string;
	badge?: string;
	meta?: string[];
}

export interface ExtractedPage {
	title: string;
	url: string;
	text: string;
	items: ExtractedItem[];
}

export function extractPage(
	maxChars: number,
	linkPattern: string | null,
	baseUrl?: string | null,
	docArg?: Document | null,
	cards?: SiteToolCards | null,
	fullImages?: boolean,
): ExtractedPage {
	const doc = docArg ?? document;
	const base = baseUrl ?? doc.URL;
	const clean = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim();
	const abs = (href: string | null | undefined): string | undefined => {
		if (!href || href.startsWith("data:") || href.startsWith("blob:")) return undefined;
		try {
			const u = new URL(href, base);
			if (!/^https?:/.test(u.protocol)) return undefined;
			// Unwrap DuckDuckGo redirect links (//duckduckgo.com/l/?uddg=...)
			if (u.hostname.endsWith("duckduckgo.com") && u.pathname.startsWith("/l/")) {
				const uddg = u.searchParams.get("uddg");
				if (uddg && /^https?:/.test(uddg)) return uddg;
			}
			// Unwrap Bing click-tracking links (https://www.bing.com/ck/a?...&u=a1<base64url>)
			if (u.hostname.endsWith("bing.com") && u.pathname.startsWith("/ck/")) {
				const enc = u.searchParams.get("u");
				if (enc?.startsWith("a1")) {
					try {
						const b64 = enc.slice(2).replace(/-/g, "+").replace(/_/g, "/");
						const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
						const bytes = Uint8Array.from(atob(padded), (c) => c.charCodeAt(0));
						const decoded = new TextDecoder().decode(bytes);
						if (/^https?:/.test(decoded)) return decoded;
					} catch {
						/* keep original URL on malformed base64 */
					}
				}
			}
			return u.toString();
		} catch {
			return undefined;
		}
	};
	/** Lazy-loading sites keep the real URL in data-* or srcset until the image scrolls into view. */
	const imageOf = (scope: Element | null): string | undefined => {
		if (!scope) return undefined;
		const imgs = scope.matches("img") ? [scope as HTMLImageElement] : (Array.from(scope.querySelectorAll("img")) as HTMLImageElement[]);
		for (const img of imgs) {
			const w = Number(img.getAttribute("width")) || img.naturalWidth || 0;
			const h = Number(img.getAttribute("height")) || img.naturalHeight || 0;
			if ((w && w < 48) || (h && h < 48)) continue;
			const srcset = img.getAttribute("srcset") ?? img.closest("picture")?.querySelector("source")?.getAttribute("srcset") ?? "";
			const candidates = [
				img.getAttribute("data-src"),
				img.getAttribute("data-original"),
				img.getAttribute("data-lazy-img"),
				img.getAttribute("data-lazy-src"),
				img.currentSrc,
				img.getAttribute("src"),
				srcset.split(",")[0]?.trim().split(/\s+/)[0],
			];
			for (const c of candidates) {
				const u = abs(c);
				if (u && !/\.svg(\?|$)|placeholder|loading|blank\.|spacer|1x1/i.test(u)) return u;
			}
		}
		return undefined;
	};
	const fullOf = (scope: Element | null): string | undefined => {
		if (!fullImages || !scope) return undefined;
		for (const img of (scope.matches("img") ? [scope] : Array.from(scope.querySelectorAll("img"))) as HTMLImageElement[]) {
			// Width descriptors only: avatars and icons come as "1x, 2x" sets.
			const srcset = img.getAttribute("srcset") ?? img.closest("picture")?.querySelector("source")?.getAttribute("srcset") ?? "";
			const sizes = srcset
				.split(/,\s+(?=\S)/)
				.map((entry) => entry.trim().split(/\s+/))
				.map(([url, w]) => ({ url: abs(url), w: /^\d+w$/.test(w ?? "") ? Number.parseInt(w, 10) : 0 }))
				.filter((c): c is { url: string; w: number } => !!c.url && c.w > 0)
				.sort((a, b) => a.w - b.w);
			if (!sizes.length || sizes.at(-1)!.w < 200) continue;
			return (sizes.filter((c) => c.w <= 2400).at(-1) ?? sizes[0]).url;
		}
		return undefined;
	};
	let pattern: RegExp | null = null;
	try {
		pattern = linkPattern ? new RegExp(linkPattern) : null;
	} catch {
		pattern = null;
	}
	const candidates = Array.from(doc.querySelectorAll("main, [role=main], #content, #main")) as HTMLElement[];
	const nonEmptyMain = candidates.find(
		(el) => (el.textContent ?? "").replace(/\s+/g, " ").trim().length >= 120 || el.querySelectorAll("a[href]").length >= 3,
	);
	const root = nonEmptyMain ?? doc.body;
	if (!root) return { title: doc.title, url: base, text: "", items: [] };

	const skip = "script, style, template, noscript, svg, nav, footer, header, aside, form, iframe, [role=navigation], [aria-hidden=true]";
	const copy = root.cloneNode(true) as HTMLElement;
	for (const el of copy.querySelectorAll(skip)) el.remove();
	// Preserve meaningful alt text on content images (e.g. WolframAlpha math pods, badges) before reading text.
	for (const img of Array.from(copy.querySelectorAll("img[alt]"))) {
		const alt = clean(img.getAttribute("alt"));
		if (alt.length >= 2 && !/^(logo|icon|avatar|cover|image|photo)$/i.test(alt)) {
			img.replaceWith(doc.createTextNode(` ${alt} `));
		}
	}
	const rawText = (copy as HTMLElement).innerText || copy.textContent || "";
	const text = rawText
		.replace(/[ \t]+/g, " ")
		.replace(/\n\s*\n+/g, "\n")
		.trim()
		.slice(0, maxChars);

	const seen = new Set<string>();
	const items: ExtractedItem[] = [];

	// 1. Structured cards: one item per card element (whole document — result grids often sit outside <main>).
	if (cards?.item) {
		for (const card of Array.from(doc.querySelectorAll(cards.item))) {
			if (items.length >= 20) break;
			const anchors = Array.from(card.matches("a[href]") ? [card] : card.querySelectorAll("a[href]")) as HTMLAnchorElement[];
			const link = anchors.map((a) => abs(a.getAttribute("href"))).find((u) => u && (!pattern || pattern.test(u)));
			if (!link) continue;
			const key = link.split("#")[0];
			if (seen.has(key)) continue;
			const titleEl = cards.title ? card.querySelector(cards.title) : null;
			const title = clean(titleEl?.getAttribute("title") || (titleEl as HTMLElement | null)?.innerText || titleEl?.textContent || anchors.map((a) => clean(a.innerText || a.getAttribute("title"))).find((t) => t.length >= 2));
			if (!title) continue;
			const meta = (cards.meta ?? [])
				.map((sel) => clean((card.querySelector(sel) as HTMLElement | null)?.innerText || card.querySelector(sel)?.textContent).replace(/^[·•|/\s]+|[·•|/\s]+$/g, ""))
				.filter((m) => m && m !== title);
			const badgeEl = cards.badge ? card.querySelector(cards.badge) : null;
			items.push({
				title: title.slice(0, 160),
				url: key,
				image: imageOf(cards.image ? card.querySelector(cards.image) : card),
				full: fullOf(cards.image ? card.querySelector(cards.image) : card),
				badge: clean((badgeEl as HTMLElement | null)?.innerText || badgeEl?.textContent) || undefined,
				meta: meta.length ? meta : undefined,
			});
		}
		if (items.length) return { title: clean(doc.title), url: base, text, items };
	}

	// 2. Generic: result links inside the main content, with the surrounding block as snippet and its cover image.
	for (const a of Array.from(root.querySelectorAll("a[href]")) as HTMLAnchorElement[]) {
		if (items.length >= 20) break;
		if (a.closest(skip)) continue;
		const href = abs(a.getAttribute("href"));
		if (!href) continue;
		const title = clean(a.innerText || a.textContent || a.getAttribute("title") || a.getAttribute("aria-label"));
		if (title.length < 4 || title.length > 160) continue;
		if (pattern ? !pattern.test(href) : new URL(href).hostname === new URL(base).hostname && new URL(href).pathname.length < 2) continue;
		const key = href.split("#")[0];
		if (seen.has(key)) continue;
		seen.add(key);
		// Snippet: the nearest block around the link, minus the title itself.
		let block: HTMLElement | null = a.parentElement;
		for (let i = 0; i < 5 && block; i++) {
			const len = clean(block.innerText || block.textContent).length;
			if (len > title.length + 30) break;
			block = block.parentElement;
		}
		const snippet = clean(block?.innerText || block?.textContent)
			.replace(title, "")
			.trim()
			.slice(0, 180);
		// Cover: climb while the ancestor still belongs to this result only (no link to another result).
		let card: Element = a;
		for (let i = 0; i < 6 && card.parentElement && card.parentElement !== root; i++) {
			const parent = card.parentElement;
			const other = Array.from(parent.querySelectorAll("a[href]")).some((x) => {
				const u = abs(x.getAttribute("href"));
				return !!u && u.split("#")[0] !== key && (!pattern || pattern.test(u));
			});
			if (other) break;
			card = parent;
		}
		items.push({ title, url: key, snippet: snippet || undefined, image: imageOf(card), full: fullOf(card) });
	}
	return { title: clean(doc.title), url: base, text, items };
}
