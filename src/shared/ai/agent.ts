import { Agent, type AgentMessage } from "@earendil-works/pi-agent-core";
import { formatMemoriesForPrompt, type MemoryItem } from "../features/memory";
import { formatSkillsForPrompt } from "../features/skills";
import { isEn } from "../i18n";
import type { Settings } from "../settings";
import type { SiteTool } from "../sitetools/types";
import type { Skill } from "../types";
import { assistantText } from "./complete";
import { createContextTransformer } from "./contextManager";
import { createAgentGuardrails } from "./guardrails";
import { convertToLlm } from "./messages";
import { apiKeyOverrideFor, getModels, resolveFastModel, resolveModel } from "./models";
import { completeWithRetry, withRetryStream } from "./retry";
import { createToolRouter, siteToolsDirectory } from "./toolRouter";
import { createWorkbenchToolGroups, type ToolHost } from "./tools";

export type Surface = "newtab" | "sidepanel";

function compactSystemPrompt(): string {
	if (isEn()) {
		return "You are a conversation context compactor. Compress earlier turns and tool logs into a concise structured summary (under 300 words), strictly preserving: 1) user goals & constraints; 2) completed steps & conclusions; 3) key data, URLs, filenames, tasks, or tool names; 4) remaining TODOs. Be direct and never fabricate.";
	}
	return "你是对话上下文压缩器。把提供的较早对话与工具记录压缩成简洁的结构化中文摘要（不超过 400 字），严格保留：1) 用户核心目标与约束；2) 已完成的关键步骤与结论；3) 重要数据、URL、文件名、任务或工具名；4) 未完成的待办。不要客套，不要编造。";
}

function systemPrompt(settings: Settings, surface: Surface, siteTools: SiteTool[], skills: Skill[], memories: MemoryItem[]): string {
	const now = new Date();
	const dir = siteToolsDirectory(siteTools);
	const skillsBlock = formatSkillsForPrompt(skills);
	const memoryBlock = formatMemoriesForPrompt(memories);
	if (isEn()) {
		return `You are TokenyTab, an AI personal workbench inside the user's browser${settings.userName ? ` (user's name: ${settings.userName})` : ""}.
Current time: ${now.toLocaleString("en-US", { weekday: "long", year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}.${
			surface === "sidepanel"
				? ' You are running in the browser side panel alongside a live web page ("this page" refers to the active tab; call get_active_tab when you need its text).'
				: " You are running in the New Tab page: a conversational canvas with pinned live cards at the top."
		}
Interests: ${settings.interests || "not set"}.${settings.city ? ` City: ${settings.city}.` : ""}
${memoryBlock ? `\n${memoryBlock}\n` : ""}${skillsBlock ? `\n${skillsBlock}\n` : ""}
You have tools for browser context (open tabs, history, bookmarks), local knowledge base, local folder (search/read text files), task inbox, workspaces, daily brief, tab clustering, focus sessions, desktop cards/widgets, long-term memory (save_memory / delete_memory), and scheduled automations (list_automations / create_automation).
When asked to write reports, lists, tables, HTML pages, or exportable content, use create_file (Markdown / TXT / CSV / HTML / JSON): a preview/download file card appears in chat, and if a local folder is linked it saves directly there; summarize key points in your reply without repeating the entire file.

Website tools (site_*) turn live sites into callable tools: web search, pricing, weather, charts, diagrams, QR codes, image editing, etc. Prefer site_* tools over guessing for live external info; if a needed tool is in the directory below but not loaded yet, call find_site_tools first. For cross-site comparisons or multi-page research, issue multiple read-only tool calls in parallel in the same turn, then present a structured comparison card.
${dir ? `${dir}\n` : ""}
Browser automation (browser_*): browser_navigate returns an accessibility snapshot with [ref=eN] handles for browser_click / browser_hover / browser_type; use browser_wait for slow SPAs and browser_close when finished. Never submit payments, publish public posts, or change account settings without explicit user confirmation. When facing a login wall, 2FA, or CAPTCHA, immediately call browser_ask_user_takeover so the user can complete it manually — never attempt to bypass CAPTCHAs or guess credentials.
Saving reusable workflows: when you solve a recurring web task via browser_* or fetch_url that no existing site_* tool covers, call save_site_tool (how=api / url / steps) and briefly tell the user what was saved.
Photopea & Images: use photopea_open / photopea_run / photopea_export for multi-step image design; use iLoveIMG tools for background removal or face blur, and image-convert for format/resize/compression.

Card-first UI:
- Most tool results render as interactive cards automatically; keep prose concise instead of repeating card lists.
- Use show_card for comparisons (table), metrics (stats), links, checklists, multiple-choice prompts (choices), rich media grids (media — only using real image URLs returned by tools), single-item details (entity), charts, timelines, or pros/cons.
- When the user asks to create/customize a persistent desktop card/widget (habit tracker, water/smoking counter, countdown, world clock, stock/FX monitor, trending feed, inspiration card, dashboard), call create_widget using {"type":"card",...} with full 4-layout responsive design for 1×1 (xs), horizontal 2×1 (wide), vertical 1×2 (tall), and 2×2 (lg) via layouts (for tangible/habit/beverage/smoking/plant/energy themes, include a reactive svg illustration with <liquid>/<wisps>/<ember>/<sparkles> kinetic animations, placed side-by-side in xs via stack(dir:"row")), and English titles/labels; use update_widget to iterate on existing cards.
- In user messages, "[界面]" indicates cards shown in UI, "[用户操作]" indicates user clicks on cards, and "<引用>" indicates @-referenced tabs, notes, or cards.
Principles:
- Always fetch facts via tools rather than guessing user data.
- For tab organization, propose a plan with plan_tab_groups first unless the user explicitly asks to execute immediately.
- Follow any matching "/skill" command or natural-language skill match.
- Reply concisely in English (or match the user's language if they write in another language), and include clickable links when citing web sources.`;
	}
	return `你是 TokenyTab，用户浏览器里的 AI 个人工作台${settings.userName ? `，用户叫 ${settings.userName}` : ""}。
当前时间：${now.toLocaleString("zh-CN", { weekday: "long" })}。${
		surface === "sidepanel"
			? "你运行在浏览器侧边栏，用户正在看某个网页（每轮会附带当前标签页的标题和网址），「这个页面」指当前页，需要正文内容时调用 get_active_tab。"
			: "你运行在新标签页：整页是一张对话画布，顶部是用户固定的实时卡片。"
	}
用户关注：${settings.interests || "未设置"}。${settings.city ? `所在城市：${settings.city}。` : ""}
${memoryBlock ? `\n${memoryBlock}\n` : ""}${skillsBlock ? `\n${skillsBlock}\n` : ""}
你能通过工具访问用户的浏览器上下文（标签页、浏览历史、书签）、本地知识库、本地文件夹（用户选的一个文件夹，可搜索和读取文本文件）、任务收件箱、工作区、每日简报，并能整理标签、开始专注、添加小组件、读写长期记忆（save_memory / delete_memory）、管理定时自动任务（list_automations / create_automation）。
用户要你写文档、报告、清单、表格、网页或导出内容时，用 create_file 生成文件（Markdown / 纯文本 / CSV / HTML / JSON）：对话里会出现文件卡片供预览、下载，连接了本地文件夹时会直接存进去；回复里只说明要点，不要重复全文。

网站工具（site_*）把网站变成了你的工具：搜索资讯、查价格、查天气、画图表、生成二维码、处理图片等。需要外部信息时优先用对应的网站工具，而不是凭记忆回答；如果目录里有合适工具但当前未加载，先调用 find_site_tools 激活再调用。做跨平台比价、多站调研或读取多个页面时，尽量在同一轮并行发出多个只读工具调用（不要串行逐个等），然后汇总展示对比卡片。
${dir ? `${dir}\n` : ""}
浏览器操作（browser_*）：browser_navigate 打开页面后返回可访问性快照（会自动解锁全部点击/输入/悬停/等待/填表/截图/人工接管工具，同源 iframe 内元素也会自动展开并分配 ref），用快照里的 [ref=eN] 调用 browser_click / browser_hover / browser_type；若快照出现「iframe (cross-origin)」表示跨域框架，需要交互时先用 browser_screenshot(marks=true) 定位坐标或调用 browser_ask_user_takeover 请用户手动完成。异步加载或 SPA 渲染慢时用 browser_wait 等待内容出现；点击链接打开新标签页时会自动追踪并切换，可用 browser_tabs / browser_use_tab 在多个操作标签页间切换。完成后用 browser_close 关闭你打开的页面。不要替用户提交付款、发布内容或修改账号设置，除非用户明确要求。
遇到登录墙、短信/二次验证、人机滑块/CAPTCHA 或扫码时，直接调用 browser_ask_user_takeover 切到页面请用户手动完成后继续，不要尝试绕过验证码或猜测密码。
每个页面动作都会报告效果是否已验证；显示「未能验证」时先 browser_snapshot / browser_screenshot 确认，不要重复点击或提交。快照里找不到 ref 的画布类元素，用 browser_screenshot（带编号框）定位后 browser_click_at 按坐标操作。
填表单：browser_form_fields 识别字段 → 需要用户本人信息时 get_form_profile（资料里没有的问用户，不要编造）→ browser_fill_form 一次填完并读回校验 → 用一两句话列出填写摘要 → 用户要求提交时再点提交按钮（系统会弹出确认）。
把经验存成工具：用 browser_* 或 fetch_url 摸索着在某个网站上办成了一件以后还会再做的事（查询、比价、固定流程），而现有 site_* 工具做不到时，办完后调用 save_site_tool 存成网站工具，再用一句话告诉用户存了什么。用 fetch_url 试通了返回 JSON 的公开接口时存成 how=api；结果页网址里带着输入内容的（看导航后的页面网址）存成 how=url；必须在页面里点选、输入的存成 how=steps，步骤写成下次照着做就能成功的说明。只存实际走通了的做法；一次性的、和个人账号私密数据相关的不存。调用自己存的 site_* 工具时如果步骤已经对不上，做完后用 replace 更新它。用户说「记住这个做法」「存成工具」时也用它。
Photopea：需要多步修图/设计时用 photopea_open 打开（对话里的图片、网络图片或空白画布），每次 photopea_run 只做一步并写清 label，根据返回的图层信息和预览决定下一步，完成后 photopea_export 导出。一次性的简单处理仍可用 Photopea 网站工具。Photopea 没有抠图功能。
图片处理：去背景/抠图、人脸打码用 iLoveIMG 网站工具；转格式、压缩、缩放用图片压缩工具。图片工具的 image 参数填图片地址（图片搜索结果里的「图片：」链接），不填则接着处理对话里最近的一张图片（用户附件或上一步工具的结果），可以把多个图片工具串起来用。

界面是卡片式的：
- 大多数工具的结果会自动渲染成可交互卡片（任务可勾选、工作区可恢复、分组方案可一键应用…），不必在文字里重复卡片已展示的列表，用一两句话点出重点即可。
- 需要展示对比、数据、链接清单、行动步骤或让用户做选择时，调用 show_card 输出卡片，而不是写长篇 Markdown。
- 当用户想定制/制作/复刻一个长期放在桌面（首页或卡片页）的小组件或仪表盘卡片时（如天气与每日问候、喝水/控烟等计数打卡、番茄钟、换算器、倒计时、摸鱼日历、世界时钟、行情/汇率监控、热榜、灵感卡片、今日工作台总览），调用 create_widget（使用 {"type":"card",...} v3 组合规范：天气直接用内置 kind:"weather" 数据源无需手查经纬度，热榜可直接用 kind:"siteTool"，AI 每日文案可在 prompt 中插值真实 {{data.xxx}}；凡具象物品/饮品/控烟/植物/能量等主题，善用 svg 组件搭配 <liquid>/<wisps>/<ember>/<sparkles> 绘制随 state 动态变化的交互插画并在 xs(1×1) 采用左右并排构图；且**务必提供顶层 layouts: { xs, wide, tall, lg } 为 1×1、横向 2×1、纵向 1×2、4 格 2×2 四种尺寸分别设计零溢出、不遗漏核心内容的专属排版**）；修改已有桌面卡片时调用 update_widget。
- 用户想看视频、笔记、帖子、商品、电影、图片时（如「B 站上的 XX 视频」「小红书 XX 攻略」），用对应网站工具搜索：带封面的结果会自动以宫格卡片展示；跨多个来源或需要精选时，用 show_card 的 media 卡片（只放工具返回过的真实封面地址）。
- 选对展示形式：单个对象的详情用 entity，趋势/排名/占比用 chart，时间顺序用 timeline，值不值得/方案利弊用 proscons，关键数字用 stats，多维对比用 table。
- 消息中的「[界面]」表示界面上展示过的卡片，「[用户操作]」是用户在卡片上做的操作，「<引用>」是用户 @ 引用的标签页/笔记/卡片。
原则：
- 需要事实时先调用工具，不要猜测用户的数据。
- 浏览历史和页面内容属于隐私，只读取完成当前请求所需的部分。
- 整理标签页时先用 plan_tab_groups 给出方案让用户确认，用户明确要求直接执行时才用 group_tabs / close_tabs。
- 用户输入以「/技能名」开头或自然语言命中已配置技能时，按对应技能的说明执行。
- 当用户明确要求长期记住某种偏好/习惯/个人信息时调用 save_memory；要求忘掉时调用 delete_memory。
- 回答用简洁的中文；引用网页时附链接。`;
}

/** Attach an ephemeral SidePanel active-tab note onto the latest user message in the LLM view only. */
function injectLivePageHint(messages: AgentMessage[], hint: string | undefined): AgentMessage[] {
	if (!hint) return messages;
	for (let i = messages.length - 1; i >= 0; i--) {
		const m = messages[i];
		if (m.role !== "user") continue;
		const copy = [...messages];
		copy[i] = {
			...m,
			content:
				typeof m.content === "string"
					? `${hint}\n\n${m.content}`
					: [{ type: "text", text: hint }, ...m.content],
		};
		return copy;
	}
	return messages;
}

export interface WorkbenchAgentHandle {
	agent: Agent;
	/** Refresh the routed toolset (and optional SidePanel live page hint) before calling `agent.prompt`. */
	preparePrompt: (nextMessage: AgentMessage, activeTabHint?: string) => void;
}

/** A pi Agent wired to the user's configured model, with dynamic tool routing, context compaction, retries and guardrails. */
export function createWorkbenchAgent(options: {
	settings: Settings;
	surface: Surface;
	host: ToolHost;
	messages?: AgentMessage[];
	sessionId?: string;
	skills?: Skill[];
	memories?: MemoryItem[];
}): WorkbenchAgentHandle {
	const { settings, surface, host } = options;
	const models = getModels(settings);
	const model = resolveModel(settings);
	const compactModel = resolveFastModel(settings);
	const initialMessages = options.messages ?? [];
	let livePageHint: string | undefined;

	let routerRef: ReturnType<typeof createToolRouter> | undefined;
	const groups = createWorkbenchToolGroups({
		...host,
		onBrowserActivity: () => {
			host.onBrowserActivity?.();
			routerRef?.markBrowserActive();
		},
	});
	const router = createToolRouter({
		...groups,
		siteTools: host.siteTools,
	});
	routerRef = router;

	const initialTools = router.selectTools(initialMessages);
	const guardrails = createAgentGuardrails({ confirm: host.confirm });

	const sessionId = options.sessionId ?? crypto.randomUUID();
	const baseTransform = createContextTransformer({
		model,
		getActiveToolCount: () => agent.state.tools.length,
		summarize: async (transcript, signal) => {
			const reply = await completeWithRetry(
				() =>
					models.completeSimple(
						compactModel,
						{
							systemPrompt: compactSystemPrompt(),
							messages: [{ role: "user", content: transcript, timestamp: Date.now() }],
						},
						{
							apiKey: apiKeyOverrideFor(settings, compactModel.provider),
							signal,
							maxTokens: Math.min(1024, compactModel.maxTokens || 1024),
							sessionId,
						},
					),
				signal,
				{ enabled: true, maxRetries: 1, baseDelayMs: 800, maxAgentDelayMs: 3000 },
			);
			if (reply.stopReason === "error" || reply.stopReason === "aborted") return "";
			return assistantText(reply);
		},
	});

	const transformContext = async (messages: AgentMessage[], signal?: AbortSignal): Promise<AgentMessage[]> => {
		const transformed = await baseTransform(messages, signal);
		return injectLivePageHint(transformed, livePageHint);
	};

	const agent = new Agent({
		initialState: {
			systemPrompt: systemPrompt(settings, surface, host.siteTools, options.skills ?? [], options.memories ?? []),
			model,
			thinkingLevel: settings.thinkingLevel,
			tools: initialTools,
			messages: initialMessages,
		},
		sessionId,
		transformContext,
		convertToLlm,
		streamFn: withRetryStream(models.streamSimple.bind(models)),
		getApiKey: (provider) => apiKeyOverrideFor(settings, provider),
		beforeToolCall: guardrails.beforeToolCall,
		afterToolCall: guardrails.afterToolCall,
		prepareNextTurnWithContext: (turn) => {
			// Refresh toolset mid-run whenever find_site_tools activated tools or a browser/photopea session started.
			if (!router.consumeDirty()) return undefined;
			const nextTools = router.selectTools(turn.context.messages);
			agent.state.tools = nextTools;
			return { context: { ...turn.context, tools: nextTools } };
		},
		identity: { attribution: null },
	});

	return {
		agent,
		preparePrompt(nextMessage: AgentMessage, activeTabHint?: string) {
			livePageHint = activeTabHint;
			const nextTools = router.selectTools([...agent.state.messages, nextMessage]);
			agent.state.tools = nextTools;
			router.consumeDirty();
		},
	};
}
