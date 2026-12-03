// A website tool turns a site (search page, JSON API, web app) into something the agent can call.

export interface SiteToolParam {
	name: string;
	description: string;
	required?: boolean;
	default?: string;
	enum?: string[];
}

/**
 * - api:     GET a JSON endpoint, map items with field templates
 * - page:    fetch HTML (with cookies) and extract readable text + result links
 * - tab:     open a background tab (full JS, the user's login), extract, close
 * - app:     open the site in a visible tab for the agent to operate with browser_* tools
 * - builtin: a handler implemented in code (Photopea, diagrams, weather…)
 */
export type SiteToolMode = "api" | "page" | "tab" | "app" | "builtin";

/** read: returns data · act: changes something on the site · app: a web app the agent drives */
export type SiteToolKind = "read" | "act" | "app";

export interface SiteToolItems {
	/** Dot path to the array in the JSON response; "" = the response itself. */
	path: string;
	/** Templates over each item: "{name}", "https://x/{id}", "{price.final|cents}". */
	title: string;
	url?: string;
	snippet?: string;
	meta?: string[];
	/** Cover / thumbnail URL template. */
	image?: string;
	/** Short overlay text on the cover: duration, price, rating. */
	badge?: string;
}

/** How results with images render: video 16:9, banner ≈2.1:1 (game capsules), note 3:4 (小红书), product 1:1, poster 2:3, image gallery. */
export type MediaLayout = "video" | "banner" | "note" | "product" | "poster" | "image";

/** tab mode: CSS selectors for one result card, so items carry cover, badge and stats instead of bare links. */
export interface SiteToolCards {
	item: string;
	title?: string;
	image?: string;
	badge?: string;
	meta?: string[];
}

export interface SiteTool {
	id: string;
	site: string;
	action: string;
	category: string;
	/** Short label for the letter tile when no favicon is available. */
	icon: string;
	color: string;
	/** Hostname used for favicons and matching navigation sites. */
	domain: string;
	description: string;
	example: string;
	mode: SiteToolMode;
	kind: SiteToolKind;
	/** URL template with {param} placeholders. */
	url?: string;
	params: SiteToolParam[];
	items?: SiteToolItems;
	/** page/tab: regex an anchor's href must match to count as a result. */
	linkPattern?: string;
	/** tab: CSS selector to wait for before extracting. */
	waitFor?: string;
	/** tab: structured result cards (falls back to generic link extraction when nothing matches). */
	cards?: SiteToolCards;
	/** Results render as a media grid in this layout when they carry images. */
	display?: MediaLayout;
	/** act/app: what the agent should do after the page opens. */
	instructions?: string;
	builtin?: string;
	login?: boolean;
	confirm?: boolean;
	free?: boolean;
	defaultOn?: boolean;
	/** Enabled by default when the UI locale is English / international. */
	defaultOnEn?: boolean;
	/** "cn" for mainland China-centric sites, "global" for worldwide / English sites. */
	region?: "cn" | "global";
	/** Optional English display overrides for international locale. */
	siteEn?: string;
	actionEn?: string;
	descriptionEn?: string;
	exampleEn?: string;
	/** Created by the user (stored in IndexedDB) rather than shipped in the catalog. */
	custom?: boolean;
	/** Saved by the AI from a task it did (save_site_tool), not written by hand. */
	learned?: boolean;
	createdAt?: number;
}

export interface SiteResultItem {
	title: string;
	url?: string;
	snippet?: string;
	meta?: string[];
	image?: string;
	badge?: string;
}

/** A picture or clip an AI generation site made for the user (remote URL on the site's CDN). */
export interface GenMedia {
	type: "image" | "video";
	src: string;
	poster?: string;
}

export interface SiteToolResult {
	toolId: string;
	url: string;
	title: string;
	items: SiteResultItem[];
	/** Readable text handed to the model (truncated). */
	text: string;
	image?: { src: string; alt: string; download?: string };
	/** AI generation tools: the pictures / clips made on the user's account. */
	media?: GenMedia[];
	/** app/act tools: the tab left open for browser_* follow-up. */
	tabId?: number;
	snapshot?: string;
	durationMs: number;
}
