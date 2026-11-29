// Deep web-app capability handlers: turn specialized websites and local rendering engines into
// real AI capabilities (charts, architecture diagrams, LaTeX images, sandboxed code execution,
// code-card screenshots, Bilibili video + top comments analysis, and GitHub repo deep inspection).
import type { SiteResultItem, SiteTool, SiteToolResult } from "./types";

export type BuiltinOutput = Omit<SiteToolResult, "toolId" | "durationMs">;

export interface CapabilityHelpers {
	blobToDataUrl: (blob: Blob) => Promise<string>;
	kb: (bytes: number) => string;
}

export type CapabilityHandler = (
	tool: SiteTool,
	args: Record<string, string>,
	signal: AbortSignal | undefined,
	helpers: CapabilityHelpers,
) => Promise<BuiltinOutput>;

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

const formatCount = (n: unknown): string => {
	const v = Number(n);
	if (!Number.isFinite(v)) return "";
	return v >= 1e8 ? `${(v / 1e8).toFixed(1)}亿` : v >= 1e4 ? `${(v / 1e4).toFixed(1)}万` : String(v);
};

const formatDuration = (sec: unknown): string => {
	const s = Math.round(Number(sec));
	if (!Number.isFinite(s) || s < 0) return "";
	const h = Math.floor(s / 3600);
	const m = Math.floor((s % 3600) / 60);
	const r = s % 60;
	return h ? `${h}:${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}` : `${m}:${String(r).padStart(2, "0")}`;
};

const stripCodeFence = (raw: string): string =>
	raw
		.trim()
		.replace(/^```[\w-]*\r?\n/, "")
		.replace(/\r?\n```$/, "")
		.trim();

const safeFilename = (name: string, fallback: string, ext: string): string => {
	const clean = name
		.replace(/[\\/:*?"<>|\r\n]+/g, "-")
		.replace(/^-+|-+$/g, "")
		.slice(0, 60);
	return `${clean || fallback}.${ext}`;
};

// ── 1. QuickChart (Chart.js cloud renderer) ──────────────────────────

async function runQuickChart(_tool: SiteTool, args: Record<string, string>, signal: AbortSignal | undefined, { blobToDataUrl, kb }: CapabilityHelpers): Promise<BuiltinOutput> {
	const raw = stripCodeFence(args.config);
	let chart: unknown;
	try {
		chart = JSON.parse(raw);
	} catch (err) {
		throw new Error(`Chart.js 配置不是合法 JSON：${(err as Error).message}`);
	}
	const width = clamp(Number(args.width) || 900, 320, 1600);
	const height = clamp(Number(args.height) || 520, 240, 1200);
	const backgroundColor = args.background || "white";
	const res = await fetch("https://quickchart.io/chart", {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({ width, height, devicePixelRatio: 2, format: "png", backgroundColor, chart }),
		signal,
	});
	if (!res.ok) throw new Error(`QuickChart 渲染失败（${res.status}）：${(await res.text()).slice(0, 200)}`);
	const blob = await res.blob();
	const src = await blobToDataUrl(blob);
	const title = args.title || "统计图表";
	return {
		url: "https://quickchart.io/",
		title,
		items: [],
		text: `QuickChart 已生成统计图表「${title}」（${width}×${height} @2x PNG，${kb(blob.size)}），已展示给用户。后续图片工具不传 image 时可继续处理这张图。`,
		image: { src, alt: title, download: safeFilename(title, "chart", "png") },
	};
}

// ── 2. Kroki (PlantUML / Graphviz / D2 / C4 / BPMN / Vega-Lite ...) ─

const KROKI_SVG_ONLY = new Set(["d2", "excalidraw", "wavedrom", "nomnoml", "pikchr", "svgbob", "bytefield"]);

async function runKroki(_tool: SiteTool, args: Record<string, string>, signal: AbortSignal | undefined, { blobToDataUrl, kb }: CapabilityHelpers): Promise<BuiltinOutput> {
	const diagramType = (args.type || "graphviz").trim().toLowerCase();
	const source = stripCodeFence(args.source);
	if (!source) throw new Error("缺少图表源码");
	let format: "png" | "svg" = KROKI_SVG_ONLY.has(diagramType) ? "svg" : "png";
	let res = await fetch(`https://kroki.io/${encodeURIComponent(diagramType)}/${format}`, {
		method: "POST",
		headers: { "Content-Type": "text/plain; charset=utf-8" },
		body: source,
		signal,
	});
	// Fallback to SVG when a diagram engine only supports SVG output.
	if (res.status === 400 && format === "png") {
		const errText = await res.text();
		if (/must be one of.*svg/i.test(errText)) {
			format = "svg";
			res = await fetch(`https://kroki.io/${encodeURIComponent(diagramType)}/svg`, {
				method: "POST",
				headers: { "Content-Type": "text/plain; charset=utf-8" },
				body: source,
				signal,
			});
		} else {
			throw new Error(`Kroki（${diagramType}）语法错误：${errText.slice(0, 240)}`);
		}
	}
	if (!res.ok) throw new Error(`Kroki 渲染失败（${res.status}）：${(await res.text()).slice(0, 240)}`);
	const blob = await res.blob();
	const typedBlob = format === "svg" && !blob.type.includes("svg") ? new Blob([await blob.arrayBuffer()], { type: "image/svg+xml" }) : blob;
	const src = await blobToDataUrl(typedBlob);
	const title = args.title || `${diagramType} 图表`;
	return {
		url: "https://kroki.io/",
		title,
		items: [],
		text: `Kroki（${diagramType}）已渲染「${title}」（${format.toUpperCase()}，${kb(typedBlob.size)}），结果已展示给用户。`,
		image: { src, alt: title, download: safeFilename(title, diagramType, format) },
	};
}

// ── 3. CodeCogs LaTeX Formula Renderer ───────────────────────────────

async function runLatexImg(_tool: SiteTool, args: Record<string, string>, signal: AbortSignal | undefined, { blobToDataUrl, kb }: CapabilityHelpers): Promise<BuiltinOutput> {
	const formula = stripCodeFence(args.latex)
		.replace(/^\$\$|\$\$$/g, "")
		.replace(/^\$|\$$/g, "")
		.trim();
	if (!formula) throw new Error("缺少 LaTeX 公式");
	const dpi = clamp(Number(args.dpi) || 240, 120, 400);
	const bg = args.background === "transparent" ? "" : "\\bg_white ";
	const query = encodeURIComponent(`\\dpi{${dpi}} ${bg}${formula}`);
	const url = `https://latex.codecogs.com/png.image?${query}`;
	const res = await fetch(url, { signal });
	if (!res.ok) throw new Error(`LaTeX 渲染失败（${res.status}），请检查公式语法`);
	const blob = await res.blob();
	if (!blob.type.startsWith("image/")) throw new Error("LaTeX 渲染返回的不是图片，请检查公式语法");
	const src = await blobToDataUrl(blob);
	const title = args.title || "数学公式";
	return {
		url,
		title,
		items: [],
		text: `已将 LaTeX 公式渲染为高清 PNG（${dpi} DPI，${kb(blob.size)}），可直接下载贴入文档或 PPT。`,
		image: { src, alt: title, download: safeFilename(title, "formula", "png") },
	};
}

// ── 4. Sandboxed Code Execution (Codapi + Wandbox fallback) ──────────

const CODAPI_LANG: Record<string, string> = {
	python: "python",
	py: "python",
	javascript: "javascript",
	js: "javascript",
	go: "go",
	rust: "rust",
	c: "c",
	cpp: "cpp",
	"c++": "cpp",
	sqlite: "sqlite",
	sql: "sqlite",
	sh: "sh",
	bash: "sh",
};

const WANDBOX_LANG: Record<string, string> = {
	python: "Python",
	py: "Python",
	javascript: "JavaScript",
	js: "JavaScript",
	typescript: "TypeScript",
	ts: "TypeScript",
	go: "Go",
	rust: "Rust",
	c: "C",
	cpp: "C++",
	"c++": "C++",
	sh: "Bash script",
	bash: "Bash script",
};

let wandboxCache: { name: string; language: string }[] | undefined;

async function pickWandboxCompiler(langKey: string, signal?: AbortSignal): Promise<string | undefined> {
	const target = WANDBOX_LANG[langKey];
	if (!target) return undefined;
	if (!wandboxCache) {
		const res = await fetch("https://wandbox.org/api/list.json", { signal });
		if (!res.ok) return undefined;
		wandboxCache = (await res.json()) as { name: string; language: string }[];
	}
	const matches = wandboxCache.filter((c) => c.language.toLowerCase() === target.toLowerCase());
	// Prefer stable (non "-head") runtimes first.
	return matches.find((c) => !c.name.endsWith("-head"))?.name ?? matches[0]?.name;
}

async function execCodapi(sandbox: string, code: string, signal?: AbortSignal): Promise<{ engine: string; ok: boolean; durationMs?: number; stdout: string; stderr: string }> {
	const res = await fetch("https://api.codapi.org/v1/exec", {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({ sandbox, command: "run", files: { "": code } }),
		signal,
	});
	if (!res.ok) throw new Error(`Codapi 返回 ${res.status}`);
	const data = (await res.json()) as { ok?: boolean; duration?: number; stdout?: string; stderr?: string };
	return {
		engine: `Codapi (${sandbox})`,
		ok: !!data.ok,
		durationMs: data.duration,
		stdout: (data.stdout ?? "").trimEnd(),
		stderr: (data.stderr ?? "").trimEnd(),
	};
}

async function execWandbox(langKey: string, code: string, signal?: AbortSignal): Promise<{ engine: string; ok: boolean; durationMs?: number; stdout: string; stderr: string }> {
	const compiler = await pickWandboxCompiler(langKey, signal);
	if (!compiler) throw new Error(`暂不支持运行语言：${langKey}`);
	const t0 = performance.now();
	const res = await fetch("https://wandbox.org/api/compile.json", {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({ compiler, code }),
		signal,
	});
	if (!res.ok) throw new Error(`Wandbox 返回 ${res.status}`);
	const data = (await res.json()) as { status?: string; compiler_error?: string; program_output?: string; program_error?: string };
	const stderr = [data.compiler_error, data.program_error].filter(Boolean).join("\n").trimEnd();
	return {
		engine: `Wandbox (${compiler})`,
		ok: data.status === "0",
		durationMs: Math.round(performance.now() - t0),
		stdout: (data.program_output ?? "").trimEnd(),
		stderr,
	};
}

async function runCodeSandbox(_tool: SiteTool, args: Record<string, string>, signal: AbortSignal | undefined): Promise<BuiltinOutput> {
	const lang = (args.language || "python").trim().toLowerCase();
	const code = stripCodeFence(args.code);
	if (!code) throw new Error("缺少要运行的代码");

	let result: { engine: string; ok: boolean; durationMs?: number; stdout: string; stderr: string };
	const codapiSandbox = CODAPI_LANG[lang];
	if (codapiSandbox) {
		try {
			result = await execCodapi(codapiSandbox, code, signal);
		} catch (codapiErr) {
			if (WANDBOX_LANG[lang]) {
				result = await execWandbox(lang, code, signal);
			} else {
				throw codapiErr;
			}
		}
	} else {
		result = await execWandbox(lang, code, signal);
	}

	const summary = [
		`执行环境：${result.engine}`,
		`状态：${result.ok ? "成功 (exit 0)" : "失败"}${result.durationMs !== undefined ? ` · ${result.durationMs} ms` : ""}`,
		result.stdout ? `标准输出 (stdout)：\n${result.stdout.slice(0, 4000)}` : "标准输出 (stdout)：（空）",
		result.stderr ? `错误输出 (stderr)：\n${result.stderr.slice(0, 2000)}` : "",
	]
		.filter(Boolean)
		.join("\n\n");

	return {
		url: result.engine.startsWith("Codapi") ? "https://codapi.org/" : "https://wandbox.org/",
		title: `代码运行 · ${lang}`,
		items: [
			{
				title: `${result.ok ? "✓" : "✗"} ${result.engine}`,
				snippet: (result.stdout || result.stderr || "（无输出）").slice(0, 220),
				meta: [result.ok ? "成功" : "报错", result.durationMs !== undefined ? `${result.durationMs} ms` : ""].filter(Boolean),
			},
		],
		text: summary,
	};
}

// ── 5. Local Retina Code-Card PNG Generator ──────────────────────────

interface CodeTheme {
	grad: [string, string];
	windowBg: string;
	headerBg: string;
	border: string;
	text: string;
	lineNum: string;
	comment: string;
	string: string;
	keyword: string;
	number: string;
	fn: string;
}

const CODE_THEMES: Record<string, CodeTheme> = {
	aurora: {
		grad: ["#6d5efc", "#38bdf8"],
		windowBg: "#11131c",
		headerBg: "#171a26",
		border: "rgba(255,255,255,0.12)",
		text: "#e5e7eb",
		lineNum: "#565f7a",
		comment: "#6b7280",
		string: "#a5f3fc",
		keyword: "#c084fc",
		number: "#fbbf24",
		fn: "#60a5fa",
	},
	midnight: {
		grad: ["#1e293b", "#0f172a"],
		windowBg: "#0b1120",
		headerBg: "#111827",
		border: "rgba(255,255,255,0.1)",
		text: "#f1f5f9",
		lineNum: "#475569",
		comment: "#64748b",
		string: "#86efac",
		keyword: "#f472b6",
		number: "#fb923c",
		fn: "#38bdf8",
	},
	sunset: {
		grad: ["#f97316", "#ec4899"],
		windowBg: "#18121e",
		headerBg: "#211929",
		border: "rgba(255,255,255,0.14)",
		text: "#f8fafc",
		lineNum: "#6b5b7b",
		comment: "#8b7a99",
		string: "#fde047",
		keyword: "#f472b6",
		number: "#fb923c",
		fn: "#38bdf8",
	},
	ocean: {
		grad: ["#0ea5e9", "#10b981"],
		windowBg: "#0d1b24",
		headerBg: "#122430",
		border: "rgba(255,255,255,0.12)",
		text: "#e2f1f8",
		lineNum: "#4d7085",
		comment: "#62869c",
		string: "#6ee7b7",
		keyword: "#7dd3fc",
		number: "#fcd34d",
		fn: "#a5b4fc",
	},
};

const KEYWORDS = new Set([
	"async", "await", "break", "case", "catch", "class", "const", "continue", "def", "default", "delete",
	"elif", "else", "enum", "export", "extends", "false", "finally", "fn", "for", "from", "func", "function",
	"if", "impl", "import", "in", "interface", "let", "match", "mut", "new", "nil", "None", "null", "package",
	"private", "pub", "public", "return", "self", "static", "struct", "switch", "this", "throw", "true", "True",
	"False", "try", "type", "typeof", "undefined", "use", "var", "void", "while", "with", "yield", "SELECT",
	"FROM", "WHERE", "JOIN", "GROUP", "ORDER", "LIMIT",
]);

function tokenizeLine(line: string, t: CodeTheme): { text: string; color: string }[] {
	const tokens: { text: string; color: string }[] = [];
	const re = /(\/\/.*$|#.*$|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|\b\d+(?:\.\d+)?\b|\b[A-Za-z_]\w*(?=\s*\()|\b[A-Za-z_]\w*\b)/gm;
	let last = 0;
	for (const m of line.matchAll(re)) {
		const idx = m.index ?? 0;
		if (idx > last) tokens.push({ text: line.slice(last, idx), color: t.text });
		const val = m[0];
		let color = t.text;
		if (val.startsWith("//") || val.startsWith("#")) color = t.comment;
		else if (val.startsWith('"') || val.startsWith("'") || val.startsWith("`")) color = t.string;
		else if (/^\d/.test(val)) color = t.number;
		else if (KEYWORDS.has(val)) color = t.keyword;
		else if (line.slice(idx + val.length).match(/^\s*\(/)) color = t.fn;
		tokens.push({ text: val, color });
		last = idx + val.length;
	}
	if (last < line.length) tokens.push({ text: line.slice(last), color: t.text });
	return tokens;
}

function drawRoundedRect(ctx: OffscreenCanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
	ctx.beginPath();
	ctx.moveTo(x + r, y);
	ctx.arcTo(x + w, y, x + w, y + h, r);
	ctx.arcTo(x + w, y + h, x, y + h, r);
	ctx.arcTo(x, y + h, x, y, r);
	ctx.arcTo(x, y, x + w, y, r);
	ctx.closePath();
}

async function runCodeCard(_tool: SiteTool, args: Record<string, string>, _signal: AbortSignal | undefined, { blobToDataUrl, kb }: CapabilityHelpers): Promise<BuiltinOutput> {
	const code = stripCodeFence(args.code).replace(/\t/g, "  ");
	if (!code) throw new Error("缺少代码内容");
	const lines = code.split(/\r?\n/).slice(0, 60);
	const theme = CODE_THEMES[args.theme] ?? CODE_THEMES.aurora;
	const title = args.title || (args.language ? `snippet.${args.language}` : "code");

	const scale = 2;
	const fontSize = 15;
	const lineHeight = 24;
	const font = `${fontSize}px "Cascadia Code", "JetBrains Mono", "Fira Code", Consolas, "PingFang SC", "Microsoft YaHei", monospace`;

	// Measure longest line accurately on a scratch canvas.
	const probe = new OffscreenCanvas(10, 10).getContext("2d")!;
	probe.font = font;
	const maxLineW = Math.max(260, ...lines.map((l) => probe.measureText(l).width));
	const gutterW = String(lines.length).length * 10 + 26;
	const padOuter = 44;
	const padInnerX = 24;
	const padInnerY = 20;
	const headerH = 42;

	const cardW = clamp(Math.ceil(gutterW + maxLineW + padInnerX * 2), 460, 1120);
	const cardH = headerH + padInnerY * 2 + lines.length * lineHeight;
	const W = cardW + padOuter * 2;
	const H = cardH + padOuter * 2;

	const canvas = new OffscreenCanvas(W * scale, H * scale);
	const ctx = canvas.getContext("2d")!;
	ctx.scale(scale, scale);

	// Outer gradient backdrop.
	const bg = ctx.createLinearGradient(0, 0, W, H);
	bg.addColorStop(0, theme.grad[0]);
	bg.addColorStop(1, theme.grad[1]);
	ctx.fillStyle = bg;
	ctx.fillRect(0, 0, W, H);

	// Window shadow + body.
	ctx.save();
	ctx.shadowColor = "rgba(0,0,0,0.38)";
	ctx.shadowBlur = 32;
	ctx.shadowOffsetY = 14;
	drawRoundedRect(ctx, padOuter, padOuter, cardW, cardH, 14);
	ctx.fillStyle = theme.windowBg;
	ctx.fill();
	ctx.restore();

	// Header bar clipped inside card.
	ctx.save();
	drawRoundedRect(ctx, padOuter, padOuter, cardW, cardH, 14);
	ctx.clip();
	ctx.fillStyle = theme.headerBg;
	ctx.fillRect(padOuter, padOuter, cardW, headerH);

	// Traffic lights.
	const dots = ["#ff5f56", "#ffbd2e", "#27c93f"];
	dots.forEach((c, i) => {
		ctx.beginPath();
		ctx.arc(padOuter + 22 + i * 20, padOuter + headerH / 2, 6, 0, Math.PI * 2);
		ctx.fillStyle = c;
		ctx.fill();
	});

	// Window title.
	ctx.font = `600 13px system-ui, -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif`;
	ctx.fillStyle = "rgba(255,255,255,0.72)";
	ctx.textAlign = "center";
	ctx.textBaseline = "middle";
	ctx.fillText(title, padOuter + cardW / 2, padOuter + headerH / 2);

	// Code lines.
	ctx.font = font;
	ctx.textBaseline = "top";
	lines.forEach((line, i) => {
		const y = padOuter + headerH + padInnerY + i * lineHeight;
		ctx.textAlign = "right";
		ctx.fillStyle = theme.lineNum;
		ctx.fillText(String(i + 1), padOuter + padInnerX + gutterW - 18, y);

		ctx.textAlign = "left";
		let x = padOuter + padInnerX + gutterW;
		for (const tok of tokenizeLine(line, theme)) {
			ctx.fillStyle = tok.color;
			ctx.fillText(tok.text, x, y);
			x += ctx.measureText(tok.text).width;
		}
	});
	ctx.restore();

	// Subtle crisp border.
	drawRoundedRect(ctx, padOuter, padOuter, cardW, cardH, 14);
	ctx.strokeStyle = theme.border;
	ctx.lineWidth = 1;
	ctx.stroke();

	const blob = await canvas.convertToBlob({ type: "image/png" });
	const src = await blobToDataUrl(blob);
	return {
		url: "",
		title: `代码截图 · ${title}`,
		items: [],
		text: `已生成高清代码截图「${title}」（${W * scale}×${H * scale} PNG，${kb(blob.size)}），已展示给用户，可直接下载或继续用 Photopea / 图片压缩处理。`,
		image: { src, alt: title, download: safeFilename(title, "code-card", "png") },
	};
}

// ── 6. Bilibili Video Deep Analysis + Top Comments ───────────────────

async function runBilibiliVideo(_tool: SiteTool, args: Record<string, string>, signal: AbortSignal | undefined): Promise<BuiltinOutput> {
	const raw = args.video.trim();
	const bvMatch = raw.match(/BV[0-9A-Za-z]{10}/);
	const avMatch = raw.match(/(?:av|aid=)(\d+)/i);
	if (!bvMatch && !avMatch) throw new Error("请提供有效的 B 站视频链接或 BV 号（例如 BV1xx411c7mD）");

	const query = bvMatch ? `bvid=${bvMatch[0]}` : `aid=${avMatch![1]}`;
	const viewRes = await fetch(`https://api.bilibili.com/x/web-interface/view?${query}`, { signal });
	if (!viewRes.ok) throw new Error(`B 站接口返回 ${viewRes.status}`);
	const viewJson = (await viewRes.json()) as {
		code: number;
		message?: string;
		data?: {
			aid: number;
			bvid: string;
			title: string;
			pic?: string;
			desc?: string;
			tname?: string;
			duration?: number;
			pubdate?: number;
			owner?: { name?: string };
			stat?: { view?: number; danmaku?: number; reply?: number; favorite?: number; coin?: number; share?: number; like?: number };
			pages?: { page: number; part: string; duration: number }[];
		};
	};
	if (viewJson.code !== 0 || !viewJson.data) throw new Error(`无法读取 B 站视频：${viewJson.message || "视频不存在或受限"}`);

	const d = viewJson.data;
	const url = `https://www.bilibili.com/video/${d.bvid}`;
	const pic = d.pic ? d.pic.replace(/^http:\/\//, "https://") : undefined;

	// Fetch top hot comments in parallel (best-effort: comments might be disabled).
	let replies: { author: string; like: number; message: string }[] = [];
	try {
		const repRes = await fetch(`https://api.bilibili.com/x/v2/reply?type=1&oid=${d.aid}&sort=2&ps=10`, { signal });
		if (repRes.ok) {
			const repJson = (await repRes.json()) as {
				data?: { replies?: { member?: { uname?: string }; like?: number; content?: { message?: string } }[] };
			};
			replies = (repJson.data?.replies ?? [])
				.slice(0, 10)
				.map((r) => ({
					author: r.member?.uname || "用户",
					like: r.like ?? 0,
					message: (r.content?.message ?? "").replace(/\s+/g, " ").trim().slice(0, 260),
				}))
				.filter((r) => r.message);
		}
	} catch {
		/* ignore comment fetch errors */
	}

	const s = d.stat ?? {};
	const stats = [
		`▶ ${formatCount(s.view)} 播放`,
		`👍 ${formatCount(s.like)} 点赞`,
		`🪙 ${formatCount(s.coin)} 投币`,
		`⭐ ${formatCount(s.favorite)} 收藏`,
		`💬 ${formatCount(s.reply)} 评论`,
	];
	const pub = d.pubdate ? new Date(d.pubdate * 1000).toLocaleDateString("zh-CN") : "";
	const partsText =
		d.pages && d.pages.length > 1
			? `\n\n分 P 目录（共 ${d.pages.length}P）：\n${d.pages
					.slice(0, 15)
					.map((p) => `P${p.page}. ${p.part} (${formatDuration(p.duration)})`)
					.join("\n")}`
			: "";
	const commentsText = replies.length
		? `\n\n高赞热门评论：\n${replies.map((r, i) => `${i + 1}. @${r.author}（👍 ${r.like}）：${r.message}`).join("\n")}`
		: "\n\n（暂无热门评论或评论区未开放）";

	const items: SiteResultItem[] = [
		{
			title: d.title,
			url,
			image: pic,
			badge: formatDuration(d.duration),
			snippet: (d.desc || "").replace(/\s+/g, " ").slice(0, 200) || undefined,
			meta: [d.owner?.name || "", d.tname || "", pub, stats[0], stats[1]].filter(Boolean),
		},
	];

	return {
		url,
		title: `B站 · ${d.title}`,
		items,
		text: `标题：${d.title}\n链接：${url}\nUP 主：${d.owner?.name ?? ""} · 分区：${d.tname ?? ""} · 时长：${formatDuration(d.duration)} · 发布：${pub}\n数据：${stats.join(" / ")}\n简介：${(d.desc || "无").slice(0, 800)}${partsText}${commentsText}`,
	};
}

// ── 7. GitHub Repository Deep Inspector (Meta + Release + README) ────

async function runGithubRepo(_tool: SiteTool, args: Record<string, string>, signal: AbortSignal | undefined): Promise<BuiltinOutput> {
	const cleaned = args.repo
		.trim()
		.replace(/^https?:\/\/github\.com\//i, "")
		.replace(/\.git$/i, "")
		.replace(/^\/+|\/+$/g, "");
	const [owner, name] = cleaned.split("/");
	if (!owner || !name) throw new Error("请提供 GitHub 仓库（格式如 owner/repo 或仓库链接）");
	const full = `${owner}/${name}`;

	const [metaRes, relRes, readmeRes] = await Promise.all([
		fetch(`https://api.github.com/repos/${full}`, { headers: { Accept: "application/vnd.github+json" }, signal }),
		fetch(`https://api.github.com/repos/${full}/releases/latest`, { headers: { Accept: "application/vnd.github+json" }, signal }).catch(() => null),
		fetch(`https://api.github.com/repos/${full}/readme`, { headers: { Accept: "application/vnd.github.raw+json" }, signal }).catch(() => null),
	]);
	if (!metaRes.ok) throw new Error(`GitHub 仓库「${full}」读取失败（${metaRes.status}）`);

	const meta = (await metaRes.json()) as {
		full_name: string;
		html_url: string;
		description?: string;
		homepage?: string;
		language?: string;
		stargazers_count?: number;
		forks_count?: number;
		open_issues_count?: number;
		license?: { spdx_id?: string };
		topics?: string[];
		pushed_at?: string;
		created_at?: string;
	};

	let releaseInfo = "";
	if (relRes && relRes.ok) {
		const rel = (await relRes.json()) as { tag_name?: string; published_at?: string; body?: string };
		const date = rel.published_at ? new Date(rel.published_at).toLocaleDateString("zh-CN") : "";
		releaseInfo = `\n最新版本：${rel.tag_name ?? ""}${date ? `（${date}）` : ""}${rel.body ? `\n发版说明摘要：${rel.body.replace(/\s+/g, " ").slice(0, 360)}` : ""}`;
	}

	let readme = "";
	if (readmeRes && readmeRes.ok) {
		readme = (await readmeRes.text()).trim();
	}

	const badges = [
		`★ ${formatCount(meta.stargazers_count)}`,
		`Fork ${formatCount(meta.forks_count)}`,
		meta.language || "",
		meta.license?.spdx_id || "",
		meta.pushed_at ? `更新 ${new Date(meta.pushed_at).toLocaleDateString("zh-CN")}` : "",
	].filter(Boolean);

	return {
		url: meta.html_url,
		title: `GitHub · ${meta.full_name}`,
		items: [
			{
				title: meta.full_name,
				url: meta.html_url,
				snippet: meta.description || undefined,
				meta: badges,
			},
		],
		text: [
			`仓库：${meta.full_name} (${meta.html_url})`,
			`简介：${meta.description || "无"}`,
			`指标：${badges.join(" · ")} · Open Issues ${meta.open_issues_count ?? 0}`,
			meta.homepage ? `主页：${meta.homepage}` : "",
			meta.topics?.length ? `标签：${meta.topics.join(", ")}` : "",
			releaseInfo,
			readme ? `\n--- README 正文（节选） ---\n${readme.slice(0, 4200)}` : "",
		]
			.filter(Boolean)
			.join("\n"),
	};
}

export const CAPABILITY_BUILTINS: Record<string, CapabilityHandler> = {
	quickchart: runQuickChart,
	kroki: runKroki,
	"latex-img": runLatexImg,
	"code-run": runCodeSandbox,
	"code-card": runCodeCard,
	"bilibili-video": runBilibiliVideo,
	"github-repo": runGithubRepo,
};
