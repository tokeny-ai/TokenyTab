// Place search for the weather: a bundled list of Chinese cities, districts, counties and scenic spots plus cities abroad
// with Chinese names (public/places.json, built by scripts/build-places.mjs), loaded on first use. Names the list does
// not know fall back to Open-Meteo's geocoder, which matches Chinese only loosely ("厦门" finds nothing there, "青岛"
// a village in 辽宁), so it is the last resort.

import { bi, getLocale, isEn } from "../i18n";

export interface Place {
	name: string;
	/** Province / prefecture or, abroad, the country — shown beside the name. */
	adm?: string;
	lat: number;
	lon: number;
}

export interface PlaceHit extends Place {
	/** City, district / county, scenic spot or a city abroad. */
	kind: "city" | "district" | "scenic" | "abroad";
}

type Row = [name: string, adm: string, country: string, lat: number, lon: number, rank: number, kind: 0 | 1 | 2 | 3, ...aliases: string[]];

export type PlaceMatch = PlaceHit & { match: "exact" | "prefix" | "contains" };

const KINDS = ["city", "district", "scenic", "abroad"] as const;

/** 厦门市 → 厦门, 海淀区 → 海淀, 东京都 → 东京, Xiamen → xiamen; at least two characters stay (成都, 京都 keep theirs). */
export function normalizePlace(text: string): string {
	const s = text.trim().replace(/\s+/g, " ").toLowerCase();
	const m = /^(.{2,}?)(特别行政区|自治县|市|县|区|都)$/.exec(s);
	return m ? m[1] : s;
}

const regionNamesMap = new Map<string, Intl.DisplayNames>();
const countryName = (cc: string) => {
	const loc = getLocale();
	let dn = regionNamesMap.get(loc);
	if (!dn) {
		dn = new Intl.DisplayNames([loc], { type: "region" });
		regionNamesMap.set(loc, dn);
	}
	try {
		return dn.of(cc) ?? cc;
	} catch {
		return cc;
	}
};

interface Entry {
	row: Row;
	/** Normalized search keys, each with the spelling it came from (the name first, then the aliases). */
	keys: { key: string; raw: string }[];
}

let index: Promise<Entry[]> | undefined;

function loadIndex(): Promise<Entry[]> {
	index ??= fetch("/places.json")
		.then((res) => {
			if (!res.ok) throw new Error(`城市列表加载失败 ${res.status}`);
			return res.json() as Promise<{ places: Row[] }>;
		})
		.then(({ places }) =>
			places.map((row) => {
				const seen = new Set<string>();
				const keys = [row[0], ...(row.slice(7) as string[])].flatMap((raw) => {
					const key = normalizePlace(raw);
					if (seen.has(key)) return [];
					seen.add(key);
					return [{ key, raw }];
				});
				return { row, keys };
			}),
		)
		.catch((err: unknown) => {
			index = undefined;
			throw err;
		});
	return index;
}

const HAN = /^[\u3400-\u9fff\uf900-\ufaff]+$/;

/** A hit as shown: a city abroad found by one of its Chinese spellings keeps that spelling (迪拜, not the list's 杜拜). */
function hit(row: Row, spelling: string): PlaceHit {
	const [name, adm, country, lat, lon, , kind] = row;
	const abroad = kind === 3;
	return {
		name: abroad && HAN.test(spelling) ? spelling : name,
		adm: abroad ? countryName(country) : adm || (country === "CN" ? undefined : countryName(country)),
		lat,
		lon,
		kind: KINDS[kind],
	};
}

/** How well `key` answers `q`: exact beats prefix beats contains; nothing for no match. */
function matchScore(key: string, q: string): number {
	if (key === q) return 1000;
	if (key.startsWith(q)) return 600 - Math.min(100, (key.length - q.length) * 10);
	if (q.length >= 2 && key.includes(q)) return 300 - Math.min(100, (key.length - q.length) * 10);
	return 0;
}

/** Places matching what the user typed, best first: exact names, then names starting with it, then containing it. */
export async function searchPlaces(text: string, limit = 8): Promise<PlaceMatch[]> {
	const q = normalizePlace(text);
	if (!q) return [];
	const entries = await loadIndex();
	const scored: { row: Row; spelling: string; match: number; score: number }[] = [];
	for (const e of entries) {
		let match = 0;
		let spelling = e.row[0];
		for (const k of e.keys) {
			const m = matchScore(k.key, q);
			if (m > match) {
				match = m;
				spelling = k.raw;
			}
		}
		if (match) scored.push({ row: e.row, spelling, match, score: match + e.row[5] });
	}
	scored.sort((a, b) => b.score - a.score);
	return scored.slice(0, limit).map((s) => ({ ...hit(s.row, s.spelling), match: s.match >= 1000 ? "exact" : s.match >= 500 ? "prefix" : "contains" }));
}

/** Open-Meteo's geocoder for names the list lacks: "X" and "X市" both tried, seats and big places preferred. */
async function geocode(text: string, signal?: AbortSignal): Promise<Place | undefined> {
	const q = text.trim();
	const hasCjk = /[\u3400-\u9fff]/.test(q);
	const lang = !hasCjk && isEn() ? "en" : "zh";
	const variants = /[市县区都]$/.test(q) || !hasCjk ? [q] : [q, `${q}市`];
	const FEATURE: Record<string, number> = { PPLC: 6, PPLA: 5, PPLA2: 4, PPLA3: 3, PPLA4: 2, PPL: 1 };
	type Result = { name: string; latitude: number; longitude: number; feature_code?: string; population?: number; admin1?: string; country?: string; country_code?: string };
	const lists = await Promise.all(
		variants.map(async (name) => {
			const res = await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(name)}&count=10&language=${lang}`, { signal });
			if (!res.ok) throw new Error(bi(`城市查询失败 ${res.status}`, `City lookup failed (${res.status})`));
			return ((await res.json()) as { results?: Result[] }).results ?? [];
		}),
	);
	const nq = normalizePlace(q);
	const best = lists
		.flat()
		.map((r) => ({ r, score: (normalizePlace(r.name) === nq ? 100 : 0) + (FEATURE[r.feature_code ?? ""] ?? 0) * 10 + Math.log10((r.population ?? 0) + 1) }))
		.sort((a, b) => b.score - a.score)[0]?.r;
	if (!best) return undefined;
	return { name: best.name, adm: best.country_code === "CN" ? best.admin1 : best.country, lat: best.latitude, lon: best.longitude };
}

/** The place a typed name means (the settings city, a city typed into the weather card): the list first, then the web. */
export async function resolvePlace(text: string, signal?: AbortSignal): Promise<Place> {
	const hasCjk = /[\u3400-\u9fff]/.test(text);
	if (!hasCjk && isEn()) {
		const online = await geocode(text, signal).catch(() => undefined);
		if (online) return online;
	}
	const local = await searchPlaces(text, 1).catch((): PlaceMatch[] => []);
	// an exact name or one that starts with it (厦门 → 厦门, 九寨 → 九寨沟); a loose "contains" match is not trusted
	if (local[0] && local[0].match !== "contains") return local[0];
	const online = await geocode(text, signal).catch(() => undefined);
	if (online) return online;
	if (local[0]) return local[0];
	throw new Error(bi(`找不到「${text.trim()}」：换个写法试试，如「厦门」「Xiamen」「东京」`, `Could not find "${text.trim()}". Try e.g. "San Francisco", "London", or "Tokyo".`));
}
