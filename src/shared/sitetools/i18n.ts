import { getLocale, type Locale } from "../i18n";
import type { SiteTool } from "./types";

export const TOOL_CATEGORY_EN: Record<string, string> = {
	"AI 对话": "AI Chat",
	"AI 生成": "AI Generate",
	搜索资讯: "Search & News",
	股票财经: "Stocks & Finance",
	创作设计: "Create & Design",
	文档效率: "Docs & Productivity",
	开发: "Developer",
	游戏娱乐: "Games & Media",
	学习研究: "Research & Study",
	生活出行: "Life & Travel",
	购物比价: "Shopping",
	我创建的: "My Tools",
};

export function toolCategoryLabel(category: string, locale: Locale = getLocale()): string {
	return locale === "en" ? TOOL_CATEGORY_EN[category] ?? category : category;
}

/** Tools enabled out of the box when the user runs TokenyTab in English / international mode. */
export const DEFAULT_ON_EN = new Set<string>([
	"chatgpt-ask",
	"claude-ask",
	"gemini-ask",
	"deepseek-ask",
	"qwen-ask",
	"perplexity-ask",
	"grok-ask",
	"google-search",
	"hn-search",
	"hn-front",
	"reddit-hot",
	"reddit-search",
	"lobsters-hot",
	"photopea-edit",
	"pollinations-image",
	"mermaid-diagram",
	"quickchart",
	"kroki-diagram",
	"qrcode",
	"image-convert",
	"iloveimg-remove-bg",
	"iloveimg-blur-face",
	"unsplash-search",
	"wikipedia-en",
	"deepl-translate",
	"dictionary-en",
	"github-repos",
	"github-repo-inspect",
	"github-trending",
	"github-issue",
	"code-run",
	"stackoverflow",
	"mdn",
	"devto-search",
	"steam-search",
	"steam-game",
	"epic-free",
	"youtube-search",
	"imdb-search",
	"arxiv",
	"weather",
	"fx-rate",
	"google-maps-search",
	"mealdb-recipe",
	"yahoo-finance",
	"amazon-search",
	"producthunt-search",
]);

/** Mainland-China-focused tools pushed below global tools when browsing in English mode. */
export const CN_ONLY_TOOLS = new Set<string>([
	"baidu-search",
	"zhihu-search",
	"zhihu-hot",
	"xhs-search",
	"weibo-hot",
	"v2ex-hot",
	"sspai-search",
	"weibo-search",
	"sogou-wechat",
	"douyin-search",
	"36kr-search",
	"iconfont-search",
	"youdao-dict",
	"feishu-doc",
	"yuque-search",
	"wikipedia",
	"qqdocs-search",
	"juejin-search",
	"linuxdo-search",
	"v2ex-search",
	"bilibili-search",
	"bilibili-popular",
	"bilibili-video",
	"douban-search",
	"douban-book",
	"bangumi-search",
	"xiaoyuzhou-search",
	"cnki",
	"ctrip-train",
	"amap-search",
	"dianping",
	"kuaidi100",
	"xiachufang-search",
	"mafengwo-search",
	"xueqiu-stock",
	"jd-search",
	"taobao-search",
	"smzdm",
	"goofish",
	"1688-search",
	"kongfz-search",
	"doubao-image",
	"doubao-video",
	"jimeng-image",
	"jimeng-video",
	"wanx-image",
	"wanx-video",
]);

export interface ToolText {
	site: string;
	action: string;
	description: string;
	example: string;
}

const TOOL_EN: Record<string, Partial<ToolText>> = {
	"bing-search": { site: "Bing", action: "Web Search", description: "General web search returning titles, links, and snippets.", example: "What changed in the latest MCP spec?" },
	"baidu-search": { site: "Baidu", action: "Search", description: "Chinese web search for mainland news, policies, and local info.", example: "Shanghai residence permit updates" },
	"zhihu-search": { site: "Zhihu", action: "Search", description: "Search Zhihu Q&A for Chinese community discussions and guides.", example: "What do developers think of MCP?" },
	"zhihu-hot": { site: "Zhihu", action: "Hot List", description: "Read top 50 trending questions on Zhihu.", example: "What's trending on Zhihu today?" },
	"xhs-search": { site: "Xiaohongshu", action: "Search Notes", description: "Search Xiaohongshu lifestyle notes, travel guides, and reviews.", example: "Kyoto 5-day travel itinerary" },
	"weibo-hot": { site: "Weibo", action: "Trending", description: "Read top 50 real-time trending topics on Weibo.", example: "What's trending on Weibo today?" },
	"hn-search": { site: "Hacker News", action: "Search", description: "Search Hacker News stories and discussions by keyword.", example: "What is Hacker News saying about Local-first AI?" },
	"hn-front": { site: "Hacker News", action: "Front Page", description: "Read today's top stories on the Hacker News front page.", example: "Top stories on Hacker News today" },
	"v2ex-hot": { site: "V2EX", action: "Hot Topics", description: "Read trending tech discussions on V2EX.", example: "What's hot on V2EX today?" },
	"sspai-search": { site: "sspai", action: "Search Articles", description: "Search sspai articles on productivity apps and workflows.", example: "Best Mac productivity apps" },
	"google-search": { site: "Google", action: "Web Search", description: "General web search on Google returning titles, links, and snippets.", example: "Latest WebGPU browser support status" },
	"ddg-search": { site: "DuckDuckGo", action: "Private Search", description: "Privacy-first web search without tracking.", example: "Open source note-taking apps comparison" },
	"reddit-search": { site: "Reddit", action: "Search Posts", description: "Search Reddit threads, reviews, and community advice.", example: "Best ergonomic mechanical keyboard on Reddit" },
	"x-search": { site: "X", action: "Search Posts", description: "Search latest posts and threads on X (Twitter).", example: "Latest Claude release announcements on X" },
	"weibo-search": { site: "Weibo", action: "Search", description: "Search real-time posts and discussions on Weibo.", example: "Search Weibo for latest tech news" },
	"sogou-wechat": { site: "WeChat Articles", action: "Search", description: "Search public WeChat official account articles.", example: "Deep-dive articles on AI agents" },
	"douyin-search": { site: "Douyin", action: "Search Videos", description: "Search short videos on Douyin.", example: "Quick dinner recipes on Douyin" },
	"36kr-search": { site: "36Kr", action: "Tech News", description: "Search Chinese startup and tech industry news on 36Kr.", example: "Recent AI startup funding rounds" },
	"photopea-edit": { site: "Photopea", action: "Edit Image", description: "Edit images with Photoshop-compatible scripts (crop, resize, filters, text, layers).", example: "Crop this image to 16:9 and brighten it" },
	"mermaid-diagram": { site: "Mermaid", action: "Diagram", description: "Render flowcharts, sequence, ER, Gantt, and mindmap diagrams to crisp images.", example: "Draw an OAuth 2.0 login sequence diagram" },
	"quickchart": { site: "QuickChart", action: "Data Chart", description: "Render publication-quality Chart.js bar, line, pie, and radar charts as PNG.", example: "Plot a comparison bar chart of Q1-Q4 revenue" },
	"kroki-diagram": { site: "Kroki", action: "Architecture Diagram", description: "Render PlantUML, Graphviz, D2, C4, BPMN, and Vega-Lite diagrams.", example: "Draw a microservices architecture in D2" },
	"latex-img": { site: "LaTeX", action: "Render Formula", description: "Render LaTeX math formulas into crisp transparent PNG images.", example: "Render the Fourier transform equation as an image" },
	"code-card": { site: "Code Card", action: "Render Snippet", description: "Generate clean syntax-highlighted code card images locally.", example: "Make a shareable code card for this TypeScript snippet" },
	"qrcode": { site: "QR Code", action: "Generate", description: "Generate a clean downloadable QR code image for any URL or text.", example: "Create a QR code for https://github.com" },
	"image-convert": { site: "Image Compress", action: "Convert & Resize", description: "Locally convert, resize, and compress images (PNG/JPG/WebP).", example: "Convert this screenshot to WebP under 1200px wide" },
	"iloveimg-remove-bg": { site: "iLoveIMG", action: "Remove Background", description: "Automatically remove the background from an image with transparent output.", example: "Remove the background from this product photo" },
	"iloveimg-blur-face": { site: "iLoveIMG", action: "Blur Faces", description: "Detect and blur faces in a photo for privacy.", example: "Blur all faces in this group photo" },
	"color-scheme": { site: "The Color API", action: "Color Palette", description: "Generate harmonious color schemes from any hex color.", example: "Generate a complementary palette for #6366F1" },
	"unsplash-search": { site: "Unsplash", action: "Free Photos", description: "Search high-resolution royalty-free photography on Unsplash.", example: "Minimalist desk setup photos on Unsplash" },
	"iconfont-search": { site: "Iconfont", action: "Search Icons", description: "Search vector icons on Alibaba Iconfont.", example: "Minimalist weather icons on Iconfont" },
	"carbon-code": { site: "Carbon", action: "Code Screenshot", description: "Render and export styled Carbon code screenshots as high-DPI PNGs.", example: "Render this snippet as a dark Carbon code screenshot" },
	"excalidraw": { site: "Excalidraw", action: "Hand-Drawn Diagram", description: "Generate Excalidraw hand-drawn whiteboard diagrams from node flows (A -> B -> C) or scene JSON.", example: "Draw User -> Frontend -> API -> DB as an Excalidraw diagram" },
	"iloveimg-upscale": { site: "iLoveIMG", action: "Upscale Image", description: "AI-upscale low-resolution images cleanly.", example: "Upscale this logo image 2x" },
	"pexels-search": { site: "Pexels", action: "Stock Media", description: "Search free stock photos and videos on Pexels.", example: "City skyline night photos on Pexels" },
	"iconify-search": { site: "Iconify", action: "Open-Source Icons", description: "Search 200,000+ open-source SVG icons across Lucide, Material, Heroicons, etc.", example: "Find a clean calendar SVG icon" },
	"dribbble-search": { site: "Dribbble", action: "Design Inspiration", description: "Search UI/UX shots and visual design inspiration on Dribbble.", example: "Fintech dashboard UI inspiration on Dribbble" },
	"google-fonts": { site: "Google Fonts", action: "Find Fonts", description: "Browse and search open-source web fonts on Google Fonts.", example: "Clean geometric sans-serif fonts on Google Fonts" },
	"deepl-translate": { site: "DeepL", action: "Translate", description: "Translate text accurately into target languages and return the translated output directly.", example: "Translate this paragraph to Japanese with DeepL" },
	"youdao-dict": { site: "Youdao", action: "Dictionary", description: "Chinese-English dictionary lookup with phonetics, word forms, and bilingual examples.", example: "Look up 'serendipity' in Youdao" },
	"ilovepdf": { site: "iLovePDF", action: "PDF Tools", description: "Compress, convert (JPG to PDF / PDF to JPG / PDF to Word), split, or merge PDFs in the background and return a download link.", example: "Convert this image into a PDF file" },
	"feishu-doc": { site: "Feishu", action: "Cloud Docs", description: "Search your logged-in Feishu Drive documents or upload Markdown as a new cloud doc after confirmation.", example: "Upload today's summary to Feishu Docs" },
	"yuque-search": { site: "Yuque", action: "Search Docs", description: "Search your Yuque knowledge base.", example: "Search my Yuque notes for onboarding" },
	"wikipedia": { site: "Wikipedia (ZH)", action: "Encyclopedia", description: "Search Chinese Wikipedia articles.", example: "Look up quantum computing on Chinese Wikipedia" },
	"wikipedia-en": { site: "Wikipedia", action: "Encyclopedia", description: "Search English Wikipedia for structured summaries and references.", example: "Summarize the Transformer architecture from Wikipedia" },
	"google-translate": { site: "Google Translate", action: "Translate", description: "Translate text across 100+ languages with Google Translate.", example: "Translate this email into Spanish" },
	"notion-workspace": { site: "Notion", action: "Search Workspace", description: "Search pages and notes across your logged-in Notion workspace and return matching links and snippets.", example: "Search my Notion workspace for meeting notes" },
	"qqdocs-search": { site: "Tencent Docs", action: "Search Docs", description: "Search documents in Tencent Docs.", example: "Search Tencent Docs for project plan" },
	"gmail-search": { site: "Gmail", action: "Search Mail", description: "Search emails in your logged-in Gmail inbox.", example: "Find flight confirmation emails in Gmail" },
	"github-repos": { site: "GitHub", action: "Search Repos", description: "Search GitHub repositories by topic, language, or stars.", example: "Find top open-source TypeScript agent frameworks" },
	"github-repo-inspect": { site: "GitHub", action: "Deep Inspect", description: "Inspect a GitHub repo's README, structure, languages, and recent releases.", example: "Inspect anthropics/claude-code on GitHub" },
	"code-run": { site: "Code Sandbox", action: "Run Code", description: "Execute JavaScript/Python code safely in a sandbox and inspect output.", example: "Calculate compound interest in Python" },
	"github-issue": { site: "GitHub", action: "Create Issue", description: "Validate repo and check duplicate issues, then submit a new GitHub Issue after your confirmation.", example: "Create a bug report issue on owner/repo" },
	"github-runs": { site: "GitHub", action: "CI Runs", description: "Check GitHub Actions workflow runs and build status.", example: "Check latest CI status for owner/repo" },
	"npm-search": { site: "npm", action: "Search Packages", description: "Search npm packages with version, downloads, and descriptions.", example: "Search lightweight date libraries on npm" },
	"stackoverflow": { site: "Stack Overflow", action: "Search Q&A", description: "Search accepted programming answers on Stack Overflow.", example: "How to fix CORS preflight in Fetch API" },
	"huggingface": { site: "Hugging Face", action: "Search Models", description: "Search open-weight AI models and datasets on Hugging Face.", example: "Top small coding models on Hugging Face" },
	"mdn": { site: "MDN", action: "Web Docs", description: "Search MDN Web Docs for HTML, CSS, JavaScript, and Web APIs.", example: "CSS container queries syntax on MDN" },
	"caniuse": { site: "Can I Use", action: "Browser Support", description: "Check browser compatibility for modern web features.", example: "Check browser support for CSS :has()" },
	"regex101": { site: "regex101", action: "Test Regex", description: "Execute regular expressions with match indices, capture groups, token explanations, and a prefilled regex101 link.", example: "Test and explain (\\d{4})-(\\d{2})-(\\d{2}) against sample text" },
	"github-issues": { site: "GitHub", action: "Search Issues/PRs", description: "Search issues and pull requests across GitHub.", example: "Search Vite issues about CSS sourcemaps" },
	"github-releases": { site: "GitHub", action: "Releases", description: "Read latest release notes and versions for a GitHub repo.", example: "What's new in the latest React release?" },
	"pypi-package": { site: "PyPI", action: "Python Package", description: "Inspect Python package metadata, version, and links on PyPI.", example: "Check latest version of httpx on PyPI" },
	"crates-search": { site: "crates.io", action: "Rust Crates", description: "Search Rust crates with download stats and docs.", example: "Search async HTTP clients on crates.io" },
	"dockerhub-search": { site: "Docker Hub", action: "Search Images", description: "Search official and community container images on Docker Hub.", example: "Find official Postgres Docker images" },
	"juejin-search": { site: "Juejin", action: "Tech Articles", description: "Search Chinese developer articles on Juejin.", example: "React 19 performance tuning on Juejin" },
	"linuxdo-search": { site: "Linux.do", action: "Search Topics", description: "Search tech community posts on Linux.do.", example: "Search Linux.do for self-hosted tools" },
	"v2ex-search": { site: "V2EX", action: "Search Posts", description: "Search posts and replies on V2EX.", example: "Search V2EX for home server builds" },
	"steam-search": { site: "Steam", action: "Search Games", description: "Search Steam games with current prices and store links.", example: "Check Hades II price on Steam" },
	"steam-game": { site: "Steam", action: "Game Details", description: "Get detailed Steam game info, Metacritic score, and pricing.", example: "Show details for Hollow Knight on Steam" },
	"steam-wishlist": { site: "Steam", action: "Wishlist", description: "Open your logged-in Steam wishlist to check sales.", example: "Check discounts on my Steam wishlist" },
	"cheapshark": { site: "CheapShark", action: "Historical Low", description: "Compare PC game deals and historical lowest prices across stores.", example: "Historical low price for Cyberpunk 2077" },
	"epic-free": { site: "Epic Games", action: "Free This Week", description: "Check this week's and next week's free games on Epic Games Store.", example: "What games are free on Epic this week?" },
	"bilibili-search": { site: "Bilibili", action: "Search Videos", description: "Search Bilibili videos with views, duration, and uploader.", example: "Search Bilibili for Blender tutorials" },
	"bilibili-popular": { site: "Bilibili", action: "Popular", description: "Read trending videos on Bilibili.", example: "What's popular on Bilibili right now?" },
	"bilibili-video": { site: "Bilibili", action: "Video & Comments", description: "Inspect a Bilibili video's details, summary, and top comments.", example: "Summarize this Bilibili video and top comments" },
	"douban-search": { site: "Douban", action: "Movies & Books", description: "Search Douban ratings and reviews for films and books.", example: "Douban rating for Interstellar" },
	"youtube-search": { site: "YouTube", action: "Search Videos", description: "Search YouTube videos, tutorials, and talks.", example: "Best TypeScript generics deep dive on YouTube" },
	"douban-book": { site: "Douban Books", action: "Search Books", description: "Search book ratings and summaries on Douban.", example: "Douban rating for Designing Data-Intensive Applications" },
	"bangumi-search": { site: "Bangumi", action: "Anime Ratings", description: "Search anime ratings and episode info on Bangumi.", example: "Search Frieren on Bangumi" },
	"xiaoyuzhou-search": { site: "Xiaoyuzhou", action: "Podcasts", description: "Search Chinese podcasts and episodes on Xiaoyuzhou.", example: "Tech podcasts on Xiaoyuzhou" },
	"itunes-search": { site: "Apple Music", action: "Music & Podcasts", description: "Search songs, albums, and podcasts via iTunes Search API.", example: "Search Lex Fridman podcast episodes" },
	"arxiv": { site: "arXiv", action: "Search Papers", description: "Search preprints on arXiv with abstracts, authors, and PDF links.", example: "Recent arXiv papers on test-time compute" },
	"semantic-scholar": { site: "Semantic Scholar", action: "Papers & Citations", description: "Search academic papers with citation counts and TL;DRs.", example: "Most cited papers on Retrieval-Augmented Generation" },
	"cnki": { site: "CNKI", action: "Academic Search", description: "Search Chinese academic journals and theses on CNKI.", example: "Search CNKI for renewable energy papers" },
	"wolfram": { site: "WolframAlpha", action: "Compute & Fact", description: "Run symbolic math, unit conversions, and factual computations.", example: "Integrate x^2 * sin(x) on WolframAlpha" },
	"openalex-search": { site: "OpenAlex", action: "Open Papers", description: "Search open scholarly works, citations, and open-access PDFs.", example: "Open-access papers on CRISPR 2025" },
	"hf-papers": { site: "HF Papers", action: "Daily AI Papers", description: "Read today's top community-upvoted AI papers on Hugging Face.", example: "What are today's trending AI papers?" },
	"pubmed-search": { site: "PubMed", action: "Medical Research", description: "Search peer-reviewed biomedical literature on PubMed.", example: "Recent clinical studies on sleep and cognition" },
	"google-scholar": { site: "Google Scholar", action: "Academic Search", description: "Search scholarly articles and citations on Google Scholar.", example: "Attention Is All You Need citations on Google Scholar" },
	"weather": { site: "Weather", action: "Forecast", description: "Get real-time weather and 5-day forecast for any city worldwide.", example: "What's the weather in London this week?" },
	"fx-rate": { site: "FX Rate", action: "Currency Convert", description: "Convert currencies using live exchange rates (USD, EUR, GBP, JPY, CNY...).", example: "Convert 250 USD to EUR and JPY" },
	"ctrip-train": { site: "Trip.com / Ctrip", action: "Train Tickets", description: "Search China high-speed rail schedules and tickets.", example: "High-speed trains from Shanghai to Beijing" },
	"amap-search": { site: "Amap", action: "Places", description: "Search places and POIs in China on Amap.", example: "Coffee shops near West Lake Hangzhou" },
	"dianping": { site: "Dianping", action: "Restaurants", description: "Search restaurant ratings and reviews in China.", example: "Best ramen in Shanghai on Dianping" },
	"kuaidi100": { site: "Kuaidi100", action: "Track Parcel", description: "Track Chinese courier shipments on Kuaidi100.", example: "Track SF Express parcel" },
	"xiachufang-search": { site: "Xiachufang", action: "Chinese Recipes", description: "Search Chinese home-cooking recipes on Xiachufang.", example: "Mapo tofu recipe on Xiachufang" },
	"mafengwo-search": { site: "Mafengwo", action: "Travel Guides", description: "Search Chinese travel guides and itineraries.", example: "Yunnan travel guide on Mafengwo" },
	"xueqiu-stock": { site: "Xueqiu", action: "Stock Quotes", description: "Live quotes for A-share, HK and US stocks and ETFs on Xueqiu using your login; several at once, comma-separated.", example: "NVDA and Tencent price on Xueqiu" },
	"xueqiu-comments": { site: "Xueqiu", action: "Stock Discussion", description: "Latest or hot investor posts about a stock on Xueqiu, with likes and replies.", example: "What do Xueqiu users say about CATL?" },
	"xueqiu-watchlist": { site: "Xueqiu", action: "My Watchlist", description: "Your Xueqiu watchlist with live quotes.", example: "How is my Xueqiu watchlist doing today?" },
	"ths-quote": { site: "10jqka", action: "Stock Quotes", description: "Live quotes for A-shares, ETFs, indexes, HK and US stocks from 10jqka (Tonghuashun); several at once, comma-separated.", example: "How much did Moutai and CATL move today?" },
	"ths-comments": { site: "10jqka", action: "Stock Forum", description: "Latest posts and announcements in a stock's 10jqka forum, using your login.", example: "What are 10jqka users saying about BYD?" },
	"ths-watchlist": { site: "10jqka", action: "My Watchlist", description: "Your 10jqka watchlist with live quotes.", example: "How is my 10jqka watchlist doing today?" },
	"eastmoney-quote": { site: "East Money", action: "Stock Quotes", description: "Live quotes for A-shares, ETFs, indexes, HK and US stocks from East Money; several at once, comma-separated.", example: "Where are the CSI 300 and CSI 500 now?" },
	"eastmoney-guba": { site: "East Money", action: "Guba Posts", description: "Latest posts in a stock's East Money Guba forum with views and comment counts.", example: "What is Guba saying about Moutai?" },
	"eastmoney-watchlist": { site: "East Money", action: "My Watchlist", description: "All your East Money watchlist groups with live quotes, using your login.", example: "Which of my East Money stocks fell today?" },
	"coinpaprika-search": { site: "CoinPaprika", action: "Crypto Prices", description: "Look up cryptocurrency prices, market cap, and 24h changes.", example: "Current Bitcoin and Ethereum price" },
	"jd-search": { site: "JD.com", action: "Search Products", description: "Search electronics and products on JD.com.", example: "Check Mac mini price on JD" },
	"taobao-search": { site: "Taobao", action: "Search Products", description: "Search products on Taobao using your login.", example: "Search mechanical keycaps on Taobao" },
	"smzdm": { site: "SMZDM", action: "Deals", description: "Search Chinese shopping deals and price history.", example: "Recent deals on iPad Air" },
	"goofish": { site: "Goofish", action: "Used Prices", description: "Check second-hand market prices on Goofish.", example: "Used Switch OLED market price" },
	"amazon-search": { site: "Amazon", action: "Search Products", description: "Search products on Amazon for prices, ratings, and reviews.", example: "Compare Sony WH-1000XM5 prices on Amazon" },
	"1688-search": { site: "1688", action: "Wholesale", description: "Search factory wholesale pricing on 1688.", example: "Aluminum laptop stand wholesale price on 1688" },
	"kongfz-search": { site: "Kongfz", action: "Used Books", description: "Search rare and used books on Kongfz.", example: "Used copy of SICP on Kongfz" },
};

export function toolDisplay(tool: SiteTool, locale: Locale = getLocale()): ToolText & { category: string } {
	if (locale !== "en") {
		return {
			site: tool.site,
			action: tool.action,
			description: tool.description,
			example: tool.example,
			category: tool.category,
		};
	}
	const ov = TOOL_EN[tool.id];
	return {
		site: tool.siteEn ?? ov?.site ?? tool.site,
		action: tool.actionEn ?? ov?.action ?? tool.action,
		description: tool.descriptionEn ?? ov?.description ?? tool.description,
		example: tool.exampleEn ?? ov?.example ?? tool.example,
		category: toolCategoryLabel(tool.category, "en"),
	};
}

export function isToolDefaultOn(tool: SiteTool, locale: Locale = getLocale()): boolean {
	if (locale === "en") return tool.defaultOnEn ?? DEFAULT_ON_EN.has(tool.id);
	return Boolean(tool.defaultOn);
}

export function isCnOnlyTool(tool: SiteTool): boolean {
	return tool.region === "cn" || CN_ONLY_TOOLS.has(tool.id);
}

/** Order tools so global/overseas tools come first in English mode. */
export function toolsForLocale(tools: SiteTool[], locale: Locale = getLocale()): SiteTool[] {
	if (locale !== "en") return tools;
	const global: SiteTool[] = [];
	const cn: SiteTool[] = [];
	for (const t of tools) {
		if (isCnOnlyTool(t)) cn.push(t);
		else global.push(t);
	}
	return [...global, ...cn];
}
