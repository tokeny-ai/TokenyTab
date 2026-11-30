// Pure TypeScript BM25 + CJK bigram hybrid search engine for local knowledge base (notes)
// and user-selected local folders. Handles multi-term Chinese + English queries, IDF weighting,
// field-specific boosts, exact phrase bonus, and best-matching snippet extraction.

export interface Bm25Field {
	text: string;
	weight: number;
}

export interface Bm25Doc<T> {
	item: T;
	fields: Bm25Field[];
	/** Optional tie-breaker timestamp (newer wins on equal score). */
	recency?: number;
}

export interface Bm25Hit<T> {
	item: T;
	score: number;
	/** Primary query terms that matched (useful for snippet extraction). */
	matchedTerms: string[];
}

const STOPWORDS = new Set([
	"的", "了", "在", "是", "我", "有", "和", "就", "不", "人", "都", "一", "一个", "上", "也", "很", "到", "说", "要", "去", "你", "会", "着", "没有", "看", "好", "自己", "这",
	"the", "and", "for", "with", "that", "this", "from", "are", "was", "were", "have", "has", "not", "but", "you", "your",
]);

/** Tokenize Chinese (bigrams + single-char fallback) and Latin/numeric terms into lowercase tokens. */
export function tokenize(raw: string): string[] {
	const text = raw.toLowerCase();
	const tokens: string[] = [];

	// ASCII words / identifiers / versions
	for (const m of text.matchAll(/[a-z0-9][a-z0-9._+-]*/g)) {
		const w = m[0];
		if (w.length >= 2 && !STOPWORDS.has(w)) tokens.push(w);
		else if (w.length === 1 && /[0-9]/.test(w)) tokens.push(w);
	}

	// CJK character runs: overlapping bigrams capture Chinese compound words reliably without a huge dictionary.
	for (const m of text.matchAll(/[\u4e00-\u9fff]+/g)) {
		const run = m[0];
		if (run.length === 1) {
			if (!STOPWORDS.has(run)) tokens.push(run);
		} else {
			for (let i = 0; i < run.length - 1; i++) {
				const bg = run.slice(i, i + 2);
				if (!STOPWORDS.has(bg)) tokens.push(bg);
			}
		}
	}
	return tokens;
}

/** Raw query phrases (space/punctuation split) for exact-phrase bonus and snippet anchoring. */
export function queryPhrases(query: string): string[] {
	return query
		.toLowerCase()
		.split(/[\s,，。、;；:：?!？！]+/)
		.map((s) => s.trim())
		.filter((s) => s.length >= 2);
}

/**
 * Rank documents with multi-field BM25F-style scoring (k1=1.4, b=0.7) + exact-phrase boost.
 */
export function rankBm25<T>(docs: Bm25Doc<T>[], query: string, limit = 10): Bm25Hit<T>[] {
	const qTokens = [...new Set(tokenize(query))];
	const phrases = queryPhrases(query);
	if (qTokens.length === 0 && phrases.length === 0) return [];
	if (docs.length === 0) return [];

	const N = docs.length;
	const k1 = 1.4;
	const b = 0.7;

	// Precompute weighted term frequencies and effective doc length per document.
	const docStats = docs.map((doc) => {
		const tf = new Map<string, number>();
		let length = 0;
		const lowerFields: { text: string; weight: number }[] = [];
		for (const field of doc.fields) {
			if (!field.text) continue;
			lowerFields.push({ text: field.text.toLowerCase(), weight: field.weight });
			const toks = tokenize(field.text);
			length += toks.length * Math.sqrt(Math.max(0.5, field.weight));
			for (const tok of toks) {
				tf.set(tok, (tf.get(tok) ?? 0) + field.weight);
			}
		}
		return { doc, tf, length: Math.max(1, length), lowerFields };
	});

	const avgLen = docStats.reduce((sum, d) => sum + d.length, 0) / N || 1;

	// Document frequency per query token.
	const df = new Map<string, number>();
	for (const tok of qTokens) {
		let count = 0;
		for (const d of docStats) if (d.tf.has(tok)) count++;
		df.set(tok, count);
	}

	const hits: Bm25Hit<T>[] = [];
	for (const d of docStats) {
		let score = 0;
		const matched = new Set<string>();
		for (const tok of qTokens) {
			const f = d.tf.get(tok) ?? 0;
			if (f <= 0) continue;
			matched.add(tok);
			const n = df.get(tok) ?? 0;
			// Robertson-Sparck Jones IDF with +1 smoothing (always non-negative even on tiny corpora).
			const idf = Math.log(1 + (N - n + 0.5) / (n + 0.5));
			const denom = f + k1 * (1 - b + b * (d.length / avgLen));
			score += idf * ((f * (k1 + 1)) / denom);
		}
		// Exact phrase bonus (boosts documents containing the verbatim multi-character query phrase).
		for (const p of phrases) {
			for (const f of d.lowerFields) {
				if (f.text.includes(p)) {
					score += 1.5 * f.weight;
					matched.add(p);
				}
			}
		}
		if (score > 0) {
			hits.push({ item: d.doc.item, score, matchedTerms: [...matched] });
		}
	}

	return hits
		.sort((a, b) => {
			if (Math.abs(b.score - a.score) > 1e-6) return b.score - a.score;
			const ra = docs.find((d) => d.item === a.item)?.recency ?? 0;
			const rb = docs.find((d) => d.item === b.item)?.recency ?? 0;
			return rb - ra;
		})
		.slice(0, limit);
}

/** Extract the densest matching snippet (~240 chars) around matched terms from a text body. */
export function extractSnippet(text: string, terms: string[], maxLen = 240): string {
	const clean = text.replace(/\s+/g, " ").trim();
	if (clean.length <= maxLen) return clean;
	const lower = clean.toLowerCase();
	let bestPos = -1;
	// Prefer longer matched phrases first.
	const ordered = [...terms].sort((a, b) => b.length - a.length);
	for (const t of ordered) {
		const idx = lower.indexOf(t.toLowerCase());
		if (idx >= 0) {
			bestPos = idx;
			break;
		}
	}
	if (bestPos < 0) return clean.slice(0, maxLen);
	const start = Math.max(0, bestPos - 70);
	const slice = clean.slice(start, start + maxLen);
	return `${start > 0 ? "…" : ""}${slice}${start + maxLen < clean.length ? "…" : ""}`;
}
