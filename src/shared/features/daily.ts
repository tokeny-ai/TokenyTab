// Daily photo (Bing) and daily poem / quote: cached in kv per day and locale.
import { kvGet, kvSet } from "../db";
import { bi, getLocale, isEn } from "../i18n";
import { today } from "../settings";

export interface DailyImage {
	/** YYYY-MM-DD the image was featured. */
	date: string;
	title: string;
	copyright: string;
	/** 1920×1080 for display. */
	url: string;
	/** Original UHD file. */
	full: string;
	link?: string;
}

/** Bing's last 8 daily images, newest first; fetched once per day per locale. */
export async function getDailyImages(signal?: AbortSignal): Promise<DailyImage[]> {
	const locale = getLocale();
	const mkt = locale === "en" ? "en-US" : "zh-CN";
	const key = `bing:${mkt}:${today()}`;
	const cached = await kvGet<DailyImage[]>(key);
	if (cached?.length) return cached;
	const res = await fetch(`https://www.bing.com/HPImageArchive.aspx?format=js&idx=0&n=8&mkt=${mkt}`, { signal });
	if (!res.ok) throw new Error(bi(`必应返回 ${res.status}`, `Bing returned ${res.status}`));
	const d = (await res.json()) as { images: { startdate: string; title: string; copyright: string; urlbase: string; copyrightlink?: string }[] };
	const images = d.images.map((i) => ({
		date: `${i.startdate.slice(0, 4)}-${i.startdate.slice(4, 6)}-${i.startdate.slice(6, 8)}`,
		title: i.title,
		copyright: i.copyright,
		url: `https://www.bing.com${i.urlbase}_1920x1080.jpg`,
		full: `https://www.bing.com${i.urlbase}_UHD.jpg`,
		link: i.copyrightlink,
	}));
	await kvSet(key, images);
	return images;
}

export type PoemMode = "poem" | "hitokoto";

export interface Poem {
	mode: PoemMode;
	text: string;
	/** "杨万里《晓出净慈寺送林子方》" / "Marcus Aurelius" */
	source?: string;
	day: string;
}

const EN_FALLBACK_QUOTES: { text: string; source: string }[] = [
	{ text: "Simplicity is the ultimate sophistication.", source: "Leonardo da Vinci" },
	{ text: "The details are not the details. They make the design.", source: "Charles Eames" },
	{ text: "We are what we repeatedly do. Excellence, then, is not an act, but a habit.", source: "Will Durant" },
	{ text: "You have power over your mind—not outside events. Realize this, and you will find strength.", source: "Marcus Aurelius" },
	{ text: "Stay hungry, stay foolish.", source: "Stewart Brand" },
	{ text: "Make things as simple as possible, but not simpler.", source: "Albert Einstein" },
	{ text: "Well begun is half done.", source: "Aristotle" },
	{ text: "The best way to predict the future is to invent it.", source: "Alan Kay" },
	{ text: "Attention is the rarest and purest form of generosity.", source: "Simone Weil" },
	{ text: "What we observe is not nature itself, but nature exposed to our method of questioning.", source: "Werner Heisenberg" },
];

async function fetchEnglishQuote(signal?: AbortSignal): Promise<Omit<Poem, "day" | "mode">> {
	try {
		const res = await fetch("https://dummyjson.com/quotes/random", { signal });
		if (res.ok) {
			const d = (await res.json()) as { quote?: string; author?: string };
			if (d.quote) return { text: d.quote, source: d.author || undefined };
		}
	} catch (err) {
		if (signal?.aborted) throw err;
	}
	const pick = EN_FALLBACK_QUOTES[Math.floor(Math.random() * EN_FALLBACK_QUOTES.length)];
	return { text: pick.text, source: pick.source };
}

async function fetchPoem(signal?: AbortSignal): Promise<Omit<Poem, "day" | "mode">> {
	const res = await fetch("https://v1.jinrishici.com/all.json", { signal });
	if (!res.ok) throw new Error(`今日诗词返回 ${res.status}`);
	const d = (await res.json()) as { content: string; origin?: string; author?: string };
	return { text: d.content, source: `${d.author ?? ""}${d.origin ? `《${d.origin}》` : ""}` || undefined };
}

async function fetchHitokoto(signal?: AbortSignal): Promise<Omit<Poem, "day" | "mode">> {
	// d 文学 · i 诗词 · k 哲学 · h 影视
	const res = await fetch("https://v1.hitokoto.cn/?c=d&c=i&c=k&c=h", { signal });
	if (!res.ok) throw new Error(`一言返回 ${res.status}`);
	const d = (await res.json()) as { hitokoto: string; from?: string; from_who?: string | null };
	return { text: d.hitokoto, source: `${d.from_who ?? ""}${d.from ? `《${d.from}》` : ""}` || undefined };
}

/** Today's line for `mode`; a new one each day or on `force`. English locale serves literary/philosophy quotes. */
export async function getPoem(mode: PoemMode, options: { force?: boolean; signal?: AbortSignal } = {}): Promise<Poem> {
	const en = isEn();
	const key = `poem:${en ? "en" : mode}`;
	const day = today();
	if (!options.force) {
		const cached = await kvGet<Poem>(key);
		if (cached?.day === day) return cached;
	}
	let line: Omit<Poem, "day" | "mode">;
	if (en) {
		line = await fetchEnglishQuote(options.signal);
	} else if (mode === "hitokoto") {
		line = await fetchHitokoto(options.signal);
	} else {
		try {
			line = await fetchPoem(options.signal);
		} catch (err) {
			if (options.signal?.aborted) throw err;
			line = await fetchHitokoto(options.signal);
		}
	}
	const poem: Poem = { ...line, mode, day };
	await kvSet(key, poem);
	return poem;
}
