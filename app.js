(() => {
  const CFG = window.TOKENY_CONFIG || {};
  const TOOLS = Array.isArray(window.TOKENY_TOOLS) ? window.TOKENY_TOOLS : [];

  const I18N = {
    zh: {
      pageTitle: "TokenyTab — 别再换 AI 浏览器：让 Chrome / Edge 直接驱动 129 个网站替你干活",
      "nav.badge": "开源 AI 外挂",
      "nav.demo": "场景演示",
      "nav.compare": "为什么选它",
      "nav.tools": "129 网站工具",
      "nav.pricing": "免费与定制",
      "nav.install": "快速安装",
      "nav.cta": "Edge 商店安装",
      "hero.eyebrow": "MIT 开源免费 · 纯本地零服务器 · 微软 Edge 商店已上架",
      "hero.title1": "别再换 AI 浏览器了。",
      "hero.title2": "让 Chrome / Edge 直接替你操作 129 个网站",
      "hero.subtitle": "不用迁移书签，不用折腾 MCP 和一堆第三方 API Key。TokenyTab 直接复用你的浏览器登录态，一键呼叫已登录的 <strong>ChatGPT / Claude / DeepSeek</strong> 交叉验证，驱动 <strong>Photopea 修图</strong>、深读 <strong>B站/小红书/GitHub</strong>、读写本地 <strong>Obsidian</strong> —— 跑通一次还能沉淀成专属 AI 工具。",
      "hero.ctaPrimary": "微软 Edge 商店一键安装",
      "hero.ctaVideo": "看 90 秒真机演示",
      "hero.ctaChrome": "Chrome 30 秒安装 →",
      "hero.stat1": "内置网站工具（持续增长）",
      "hero.stat2": "网页版 AI 多模型联动",
      "hero.stat3": "云端服务器 · 100% 本地隐私",
      "hero.stat4": "完全开源 · 支持自带 Key",
      "sim.heading": "点一个真实场景，3 秒感受 TokenyTab 怎么替你干活",
      "sim.replay": "重放演示",
      "shots.kicker": "真实界面 · 拒绝概念图",
      "shots.title": "既是全能 AI 代理，也是赏心悦目的日常工作台",
      "shots.desc": "新标签页与随处可唤起的 Alt+K 侧边栏共享对话；浏览任何网页时一键总结、截图提问、或把当前网站沉淀成可复用工具。",
      "shots.t1": "AI 工作台首页",
      "shots.d1": "动态天气壁纸 · 导航 · 全能输入框",
      "shots.t2": "对话与文件生成",
      "shots.d2": "多工具链调用 · 直接生成预览与下载",
      "shots.t3": "129 网站工具库",
      "shots.d3": "复用登录态 · 零 MCP 配置开箱即用",
      "shots.t4": "深色卡片看板",
      "shots.d4": "一句话生成小组件 · 每日简报与专注",
      "compare.kicker": "降维打击",
      "compare.title": "为什么说 TokenyTab 不是普通“新标签页”？",
      "compare.desc": "你不需要放弃熟悉的 Chrome / Edge，也不需要给每个网站去配复杂的 MCP Server。",
      "compare.col0": "能力维度",
      "compare.col1": "传统新标签页<br/><small>iTab / Infinity</small>",
      "compare.col2": "独立 AI 浏览器<br/><small>Dia / Comet</small>",
      "compare.col3": "MCP / RPA 方案<br/><small>手写脚本 & Server</small>",
      "compare.col4sub": "开源浏览器 AI 外挂",
      "bento.kicker": "硬核黑科技",
      "bento.title": "6 个让你装上就回不去的核心能力",
      "bento.c1tag": "杀手锏 · 省下巨额 API 费",
      "bento.c1title": "同时呼叫已登录的 9 大网页版 AI，多模型交叉验证",
      "bento.c1desc": "已经买了 ChatGPT Plus、Claude Pro，或常用 Gemini / DeepSeek / Kimi / Grok / Perplexity？TokenyTab 可在后台直接复用你的网页登录态发起提问并汇总对比，不再重复花 API 冤枉钱。",
      "bento.doubao": "豆包",
      "bento.c2tag": "工具链协同",
      "bento.c2title": "把专业网页应用变成 AI 的双手",
      "bento.c2desc": "直接驱动 Photopea 脚本修图、iLoveIMG 去背景与放大、QuickChart 画统计图、Kroki 画架构图、云端沙箱真跑 Python / Go / Rust / SQLite。上一步生成的图，下一句直接继续处理。",
      "bento.c3tag": "越用越聪明",
      "bento.c3title": "跑通一次，一键「存为网站工具」",
      "bento.c3desc": "面对没有内置工具的网站（比如你们公司后台或小众垂直站），AI 用无侵入后台标签页跑通流程后，可直接沉淀成可复用工具，下次一句话直接复用。",
      "bento.c4tag": "不打断心流",
      "bento.c4title": "独立后台标签页 + 边跑边插话",
      "bento.c4desc": "AI 始终在自己的独立标签页通过可访问性快照 [ref=eN] 干活，不抢你的鼠标和当前页面；涉及提交等敏感步骤会在对话流内联确认；运行中按 Enter 随时插队改需求。",
      "bento.c5tag": "知识工作者最爱",
      "bento.c5title": "直连本地文件夹（Obsidian 绝配）",
      "bento.c5desc": "通过 File System Access API 挂载本机目录，AI 可直接检索你的本地文档、整理全网调研结果并生成 Markdown / CSV / HTML 直接落盘，同名不覆盖。",
      "bento.c6tag": "纯本地 · 隐私底线",
      "bento.c6title": "零后端服务器、零账号、零遥测，全量 Zip 一键迁移",
      "bento.c6desc": "所有聊天记录、笔记、API Key 仅存在你的浏览器 IndexedDB 与本地存储中，绝不经由第三方中转。浏览历史与书签均为默认关闭的可选权限，随时一键打包备份恢复。",
      "tools.kicker": "真实内置目录",
      "tools.titlePrefix": "探索全部",
      "tools.titleSuffix": "个内置网站工具",
      "tools.desc": "点击任意工具查看真实指令示例。覆盖 AI 对话、创作设计、开发调试、社媒资讯、文档效率、购物比价与学术研究。",
      "tools.trySay": "试着这样对 TokenyTab 说：",
      "tools.copy": "复制指令",
      "tools.copied": "已复制 ✓",
      "tools.request": "想要其他网站？提交工具需求 →",
      "pricing.kicker": "开源免费 · 生态与商业服务",
      "pricing.title": "个人使用永久开源免费，也提供省心云额度与企业定制",
      "pricing.desc": "无论你是喜欢自带 Key 的硬核玩家、不想折腾配置的效率用户，还是想把公司内部系统接入 AI 的团队，都能直接用起来。",
      "pricing.t1badge": "开源本地版 · BYOK",
      "pricing.t1title": "社区开源版",
      "pricing.t1price": "¥0",
      "pricing.forever": "/ 永久免费",
      "pricing.refTitle": "🎁 还没有 API Key？新用户可领免费测试额度：",
      "pricing.t1cta": "立即免费安装",
      "pricing.t2ribbon": "适合不想折腾 Key 的用户",
      "pricing.t2badge": "免配置开箱版 · 早鸟预约",
      "pricing.t2title": "Tokeny Cloud 额度包",
      "pricing.t2price": "按量充值 <small>/ 免配 API Key</small>",
      "pricing.t2cta": "加入早鸟候补（享首发 5 折额度）",
      "pricing.t3badge": "高 ROI 定制 · 开放接单",
      "pricing.t3title": "行业工具包 & 内部系统定制",
      "pricing.t3price": "按需定制 <small>/ 源码可私有部署</small>",
      "pricing.t3cta": "咨询专属网站工具定制 →",
      "install.kicker": "30 秒上手",
      "install.title": "现在就把你的浏览器升级成 AI 工作台",
      "install.s1title": "安装扩展",
      "install.s1desc": "<strong>Edge 用户</strong>可直接前往微软插件商店一键安装；<strong>Chrome 用户</strong>可从 GitHub Releases 下载最新 zip 解压，在 <code>chrome://extensions</code> 开启开发者模式加载（Chrome 商店同步上架中）。",
      "install.edgeBtn": "Edge 商店安装",
      "install.zipBtn": "下载离线包 (.zip)",
      "install.s2title": "配置任一模型 Key",
      "install.s2desc": "开箱内置 DeepSeek、硅基流动、阿里云百炼、火山方舟、Kimi、Claude、OpenAI、Gemini 以及本地 Ollama / 自定义兼容接口，填好 Key 点击测试连接即刻生效。",
      "install.s3title": "新标签页或 Alt+K 开干",
      "install.s3desc": "打开新标签页直接发指令，或在任意网页按 <code>Alt+K</code> 呼出侧边栏总结页面、调用 129 个网站工具，或把当前网站沉淀成你的专属自动化技能。",
      "faq.heading": "常见问题",
      "final.title": "别把好用的网站留在书签里吃灰",
      "final.desc": "装上 TokenyTab，把你每天打开的 129 个网站和已付费的 AI 会员，全部连成一条自动干活的生产线。",
      "final.star": "给开源项目点个 ⭐ Star",
      "footer.privacy": "隐私政策",
      "footer.contrib": "参与贡献",
      "modal.title": "TokenyTab 真机实录演示（1080p）",
      searchPlaceholder: "搜索网站或功能，如 Photopea、小红书、B站、ChatGPT...",
      allCat: "全部",
      showAll: (n) => `展开全部 ${n} 个工具 ↓`,
      collapseAll: "收起工具列表 ↑"
    },
    en: {
      pageTitle: "TokenyTab — Don't Switch Browsers: Turn Chrome & Edge into an Open-Source AI Agent",
      "nav.badge": "AI Browser Agent",
      "nav.demo": "Demo",
      "nav.compare": "Compare",
      "nav.tools": "129 Tools",
      "nav.pricing": "Pricing",
      "nav.install": "Install",
      "nav.cta": "Install on Edge",
      "hero.eyebrow": "MIT Open Source · 100% Local-First · Live on Edge Add-ons",
      "hero.title1": "Don't switch browsers.",
      "hero.title2": "Turn Chrome & Edge into an AI Agent across 129 sites.",
      "hero.subtitle": "Keep your bookmarks, extensions, and logged-in sessions. Zero MCP setup. Cross-check answers via your logged-in <strong>ChatGPT / Claude / Gemini</strong>, drive <strong>Photopea & code sandboxes</strong>, research <strong>GitHub / Reddit / YouTube</strong>, and save directly into your local <strong>Obsidian</strong> vault.",
      "hero.ctaPrimary": "Install from Edge Add-ons",
      "hero.ctaVideo": "Watch 90s Real Demo",
      "hero.ctaChrome": "Install on Chrome (30s) →",
      "hero.stat1": "Built-in Website Tools",
      "hero.stat2": "Web AI Chats Linked",
      "hero.stat3": "Backend Servers · Local Only",
      "hero.stat4": "Open Source · BYOK Ready",
      "sim.heading": "Pick a real workflow to see how TokenyTab operates in your browser",
      "sim.replay": "Replay",
      "shots.kicker": "Real Product UI",
      "shots.title": "A Serious Browser Agent Wrapped in a Calm Daily Workbench",
      "shots.desc": "Shared chat history across New Tab and the Alt+K side panel. Summarize, screenshot-ask, or turn any website into a reusable AI tool in one click.",
      "shots.t1": "AI Workbench Home",
      "shots.d1": "Live weather wallpaper · Shortcuts · Command bar",
      "shots.t2": "Agent Chat & File Gen",
      "shots.d2": "Multi-tool chains · Inline preview & download",
      "shots.t3": "129 Website Tools",
      "shots.d3": "Reuses login sessions · Zero MCP friction",
      "shots.t4": "Dark Cards Board",
      "shots.d4": "Prompt-to-Widget · Briefings & Focus mode",
      "compare.kicker": "Paradigm Shift",
      "compare.title": "Why TokenyTab Is Miles Beyond a Regular New Tab Extension",
      "compare.desc": "Stay in Chrome or Edge without migrating your life to a proprietary AI browser or wrestling with dozens of MCP servers.",
      "compare.col0": "Capability",
      "compare.col1": "Classic New Tab<br/><small>iTab / Momentum</small>",
      "compare.col2": "Proprietary AI Browsers<br/><small>Dia / Comet</small>",
      "compare.col3": "MCP / RPA Scripts<br/><small>Manual Servers</small>",
      "compare.col4sub": "Open-Source Browser AI Agent",
      "bento.kicker": "Under the Hood",
      "bento.title": "6 Capabilities That Make You Never Go Back",
      "bento.c1tag": "Game Changer · Reuse Subscriptions",
      "bento.c1title": "Query 9 Logged-In Web AIs Simultaneously for Cross-Verification",
      "bento.c1desc": "Already paying for ChatGPT Plus, Claude Pro, Gemini, or Perplexity? TokenyTab queries your logged-in web tabs in the background and synthesizes answers side-by-side without burning extra API credits.",
      "bento.doubao": "Doubao",
      "bento.c2tag": "Chained Web Apps",
      "bento.c2title": "Give AI Real Hands Inside Pro Web Apps",
      "bento.c2desc": "Run Photopea edit scripts, remove backgrounds/upscale via iLoveIMG, render QuickChart & Kroki diagrams, and execute Python/JS/Go/Rust/SQLite in cloud sandboxes. Output from step 1 feeds directly into step 2.",
      "bento.c3tag": "Self-Learning",
      "bento.c3title": "Solve It Once, Click 'Save as Website Tool'",
      "bento.c3desc": "When the agent completes a workflow on a brand-new site (even your internal company portal), save the pattern as a reusable site tool and trigger it with one sentence next time.",
      "bento.c4tag": "Zero Interruption",
      "bento.c4title": "Dedicated Background Tabs + Mid-Run Steering",
      "bento.c4desc": "Operates in its own background tab using accessibility snapshots [ref=eN] without hijacking your screen. Sensitive actions ask for inline confirmation; press Enter anytime to steer mid-task.",
      "bento.c5tag": "Built for Knowledge Workers",
      "bento.c5title": "Mount Local Folders (Obsidian Native Fit)",
      "bento.c5desc": "Connect local directories via the File System Access API so AI can search your notes and write generated Markdown, CSV, or HTML directly to disk without overwriting files.",
      "bento.c6tag": "100% Local-First",
      "bento.c6title": "Zero Servers, Zero Accounts, Zero Telemetry, 1-Click Zip Backup",
      "bento.c6desc": "Every chat, note, and API key stays strictly inside your browser storage. History and bookmarks are opt-in permissions. Export and restore your entire workspace as one zip archive.",
      "tools.kicker": "Live Built-in Catalog",
      "tools.titlePrefix": "Explore All",
      "tools.titleSuffix": "Built-in Website Tools",
      "tools.desc": "Click any tool to see a real prompt example. Covers Web AIs, Design, Dev, Research, Docs, Shopping, and Media.",
      "tools.trySay": "Try telling TokenyTab:",
      "tools.copy": "Copy Prompt",
      "tools.copied": "Copied ✓",
      "tools.request": "Missing a site? Request a Website Tool →",
      "pricing.kicker": "Open Source · Ecosystem & Custom Services",
      "pricing.title": "Forever Free Open-Source Core, Plus Hassle-Free Cloud & Custom Tools",
      "pricing.desc": "Bring your own API key for free forever, join the zero-setup cloud waitlist, or hire us to turn your internal ERP/CRM into AI tools.",
      "pricing.t1badge": "Local Open-Source · BYOK",
      "pricing.t1title": "Community Edition",
      "pricing.t1price": "$0",
      "pricing.forever": "/ Forever Free",
      "pricing.refTitle": "🎁 Need an API Key? Start with free credits:",
      "pricing.t1cta": "Install Free Now",
      "pricing.t2ribbon": "Zero-Config Experience",
      "pricing.t2badge": "Managed Credits · Early Access",
      "pricing.t2title": "Tokeny Cloud Pack",
      "pricing.t2price": "Pay-as-you-go <small>/ No API Key</small>",
      "pricing.t2cta": "Join Waitlist (50% Launch Bonus)",
      "pricing.t3badge": "High-ROI Custom · Open for Work",
      "pricing.t3title": "Industry Packs & Internal Portals",
      "pricing.t3price": "Custom Quote <small>/ Private Deploy</small>",
      "pricing.t3cta": "Request Custom Site Tools →",
      "install.kicker": "30-Second Setup",
      "install.title": "Upgrade Your Browser Into an AI Workbench Today",
      "install.s1title": "Install Extension",
      "install.s1desc": "<strong>Edge users</strong> can install in 1 click from Microsoft Edge Add-ons. <strong>Chrome users</strong> can download the latest zip from GitHub Releases and load unpacked via <code>chrome://extensions</code>.",
      "install.edgeBtn": "Edge Add-ons",
      "install.zipBtn": "Download Zip Release",
      "install.s2title": "Connect Any LLM Key",
      "install.s2desc": "Built-in support for OpenAI, Claude, Gemini, DeepSeek, Kimi, SiliconFlow, Ollama local models, and any OpenAI/Anthropic-compatible endpoint.",
      "install.s3title": "New Tab or Press Alt+K",
      "install.s3desc": "Launch prompts from New Tab or press <code>Alt+K</code> on any page to summarize, run 129 website tools, or save custom workflows.",
      "faq.heading": "Frequently Asked Questions",
      "final.title": "Stop Letting Your Best Web Tools Collect Dust in Bookmarks",
      "final.desc": "Install TokenyTab and wire 129 websites + your existing AI subscriptions into one local autonomous workflow.",
      "final.star": "⭐ Star on GitHub",
      "footer.privacy": "Privacy Policy",
      "footer.contrib": "Contributing",
      "modal.title": "TokenyTab 1080p Real Demo",
      searchPlaceholder: "Search sites or actions, e.g. Photopea, GitHub, ChatGPT, Notion...",
      allCat: "All",
      showAll: (n) => `Show all ${n} tools ↓`,
      collapseAll: "Show fewer ↑"
    }
  };

  const CAT_EN = {
    "AI 对话": "Web AIs",
    "创作设计": "Design & Media",
    "开发": "Dev & Code",
    "搜索资讯": "Search & News",
    "文档效率": "Docs & Office",
    "生活出行": "Life & Finance",
    "购物比价": "Shopping",
    "学习研究": "Research",
    "游戏娱乐": "Entertainment"
  };

  const SIM_SCENARIOS = [
    {
      id: "multi-ai",
      zh: {
        label: "多 AI 交叉验证",
        sub: "复用已登录网页会员",
        prompt: "把这份 SaaS 架构方案分别发给已登录的 ChatGPT 和 Claude 评审，再汇总分歧点",
        steps: [
          { icon: "G", color: "#10a37f", tool: "ChatGPT · 网页对话", tag: "复用登录态", detail: "后台打开 chatgpt.com 提问并抓取完整回复（消耗 Plus 额度，0 API 费）" },
          { icon: "C", color: "#d97757", tool: "Claude · 网页对话", tag: "后台并行", detail: "后台调用 claude.ai 深度审阅并发瓶颈与安全边界" },
          { icon: "⚡", color: "#7c6cff", tool: "本地聚合分析", tag: "纯本地", detail: "提炼 2 家模型共识与 3 处关键分歧，生成决策对比表" }
        ],
        resultTitle: "✅ 已完成多模型架构交叉评审",
        bullets: [
          "<strong>共识（2/2）：</strong>建议将任务队列从同步改为异步 Worker，避免高峰超时。",
          "<strong>分歧点：</strong>ChatGPT 倾向 PostgreSQL + pgvector；Claude 建议冷热分离避免索引膨胀。",
          "<strong>已生成文件：</strong><code>architecture-review.md</code>（支持一键预览 / 写入本地 Obsidian）"
        ],
        meta: "耗时 14.2s · 零额外第三方 API",
        saveLabel: "已自动关联上下文"
      },
      en: {
        label: "Multi-AI Cross-Check",
        sub: "Reuse Plus/Pro web tabs",
        prompt: "Ask my logged-in ChatGPT and Claude to critique this SaaS architecture and highlight disagreements",
        steps: [
          { icon: "G", color: "#10a37f", tool: "ChatGPT · Web Chat", tag: "Session Reused", detail: "Queries logged-in chatgpt.com in background (uses Plus quota, $0 extra API)" },
          { icon: "C", color: "#d97757", tool: "Claude · Web Chat", tag: "Parallel Tab", detail: "Queries claude.ai for concurrency edge cases & security tradeoffs" },
          { icon: "⚡", color: "#7c6cff", tool: "Local Synthesis", tag: "Local-First", detail: "Diffs both critiques into consensus points + 3 key disagreements" }
        ],
        resultTitle: "✅ Multi-Model Architecture Review Ready",
        bullets: [
          "<strong>Consensus (2/2):</strong> Move webhook processing into an async worker queue.",
          "<strong>Key Split:</strong> ChatGPT favors unified Postgres; Claude recommends splitting hot/cold storage.",
          "<strong>Generated Artifact:</strong> <code>architecture-review.md</code> (Preview / Save to Obsidian)"
        ],
        meta: "14.2s · Reused existing web plans",
        saveLabel: "Context linked"
      }
    },
    {
      id: "design-pipe",
      zh: {
        label: "自动修图流水线",
        sub: "Photopea + iLoveIMG",
        prompt: "找一张极简咖啡杯素材图 → iLoveIMG 自动抠图去背景 → Photopea 加暖色阴影导出高清图",
        steps: [
          { icon: "U", color: "#111827", tool: "Unsplash · 搜高清图", tag: "免 API Key", detail: "检索高质量无版权咖啡杯照片并自动传入下一步" },
          { icon: "抠", color: "#e53935", tool: "iLoveIMG · 智能去背景", tag: "链式传图", detail: "自动承接上一步图片输出，完成精细透明抠图" },
          { icon: "Ps", color: "#18a497", tool: "Photopea · 脚本修图", tag: "内置引擎", detail: "执行脚本添加柔和底影与 16:9 海报画布，导出高清 PNG" }
        ],
        resultTitle: "🎨 电商级高清素材已处理完成",
        bullets: [
          "<strong>原图 → 去底 → 加阴影：</strong>全程 3 个专业网站自动串联，无需手动下载再上传。",
          "<strong>输出规格：</strong><code>coffee-hero-2x.png</code>（1920×1080 透明/海报双版本）。",
          "<strong>继续追问：</strong>直接说“把背景换成深空紫并加上促销标题”即可继续改图。"
        ],
        meta: "3 步工具链自动接力",
        saveLabel: "＋ 存为网站工具"
      },
      en: {
        label: "Auto Design Pipeline",
        sub: "Photopea + iLoveIMG",
        prompt: "Find a minimalist coffee photo → remove background in iLoveIMG → add soft shadow in Photopea",
        steps: [
          { icon: "U", color: "#111827", tool: "Unsplash · Stock Search", tag: "No API Key", detail: "Finds crisp studio coffee photography and pipes URL forward" },
          { icon: "BG", color: "#e53935", tool: "iLoveIMG · Remove BG", tag: "Chained Image", detail: "Automatically consumes previous image and removes background cleanly" },
          { icon: "Ps", color: "#18a497", tool: "Photopea · Script Edit", tag: "Built-in Bridge", detail: "Applies soft contact shadow on 16:9 canvas and exports 2x PNG" }
        ],
        resultTitle: "🎨 Production-Ready Asset Exported",
        bullets: [
          "<strong>Zero Manual Upload/Download:</strong> Image flows automatically across all 3 web apps.",
          "<strong>Deliverable:</strong> <code>coffee-hero-2x.png</code> (1920×1080, preview inline).",
          "<strong>Iterate in Chat:</strong> Follow up with 'swap to violet backdrop' to keep editing."
        ],
        meta: "3 chained web apps · 0 manual clicks",
        saveLabel: "+ Save as Website Tool"
      }
    },
    {
      id: "research-obsidian",
      zh: {
        label: "深读全网写进本地库",
        sub: "B站 + 知乎 → Obsidian",
        prompt: "深读这个 B 站测评视频和热评，结合知乎讨论，整理一份避坑指南直接存进我的 Obsidian",
        steps: [
          { icon: "B", color: "#fb7299", tool: "B站 · 视频字幕+热评深读", tag: "内置引擎", detail: "提取视频完整字幕与前 50 条高赞真实用户反馈" },
          { icon: "知", color: "#0066ff", tool: "知乎 · 深度问答检索", tag: "复用登录态", detail: "后台读取高赞长文实测数据与翻车案例" },
          { icon: "📁", color: "#7c3aed", tool: "本地文件夹 · Obsidian 写入", tag: "File System API", detail: "按你的目录规范生成结构化笔记，同名自动防覆盖" }
        ],
        resultTitle: "📝 调研报告已写入本地 Obsidian 库",
        bullets: [
          "<strong>核心避坑结论：</strong>整合 B 站热评 3 大槽点 + 知乎长期使用实测对比。",
          "<strong>落盘路径：</strong><code>/Research/2026-产品避坑指南.md</code>（含原文时间戳与来源链接）。",
          "<strong>知识库同步：</strong>已加入每日间隔重复回顾卡片。"
        ],
        meta: "全流程本机执行 · 不上传云端",
        saveLabel: "✓ 已写入本地目录"
      },
      en: {
        label: "Research → Obsidian",
        sub: "GitHub + Reddit → Local Disk",
        prompt: "Deep-read this GitHub repo and Reddit discussions, then write a concise evaluation note into my local Obsidian vault",
        steps: [
          { icon: "GH", color: "#24292f", tool: "GitHub · Deep Repo Read", tag: "Built-in Engine", detail: "Inspects stars, latest releases, architecture, and full README" },
          { icon: "R", color: "#ff4500", tool: "Reddit · Thread Mining", tag: "Session Reused", detail: "Collects real-world user pros, cons, and migration pitfalls" },
          { icon: "📁", color: "#7c3aed", tool: "Local Folder · Obsidian", tag: "File System API", detail: "Writes clean frontmatter Markdown directly into your vault" }
        ],
        resultTitle: "📝 Note Saved Directly to Your Obsidian Vault",
        bullets: [
          "<strong>Balanced Verdict:</strong> Combines official capabilities with candid Reddit user feedback.",
          "<strong>Saved Path:</strong> <code>/Inbox/Tool-Evaluation-2026.md</code> (non-destructive write).",
          "<strong>Spaced Repetition:</strong> Ready for your daily knowledge review."
        ],
        meta: "100% local disk write · Zero cloud sync required",
        saveLabel: "✓ Written to Vault"
      }
    },
    {
      id: "shop-compare",
      zh: {
        label: "跨站比价 + 沉淀工具",
        sub: "京东 + 什么值得买 + 闲鱼",
        prompt: "帮我查一下这款 4K 显示器在京东、什么值得买和闲鱼的近期好价，顺便把这套流程存成工具",
        steps: [
          { icon: "京", color: "#e1251b", tool: "京东 · 商品搜索", tag: "后台标签页", detail: "复用已登录态读取自营券后价与库存状态" },
          { icon: "值", color: "#f04848", tool: "什么值得买 · 历史好价", tag: "JSON / 抓取", detail: "抓取近 30 天爆料底价与网友真实评价" },
          { icon: "鱼", color: "#ffda44", tool: "闲鱼 · 二手行情", tag: "browser_ops [ref=e12]", detail: "独立标签页筛选成色 95 新以上均价，不打断你当前网页" }
        ],
        resultTitle: "💰 全网跨平台比价表已生成",
        bullets: [
          "<strong>京东自营：</strong>¥2,199（叠国补约 ¥1,869，次日达）。",
          "<strong>值得买历史低价：</strong>¥1,799（近 30 天出现 2 次）。",
          "<strong>闲鱼 95 新均价：</strong>¥1,450–¥1,580（建议优先选带原箱在保）。"
        ],
        meta: "独立 Tab 静默完成 · 敏感操作需确认",
        saveLabel: "★ 已存为「显示器比价」工具"
      },
      en: {
        label: "Cross-Site Compare",
        sub: "Amazon + eBay + Save Tool",
        prompt: "Compare current prices for this 4K monitor across Amazon and eBay, then save this flow as a reusable tool",
        steps: [
          { icon: "A", color: "#ff9900", tool: "Amazon · Product Search", tag: "Background Tab", detail: "Checks live Prime pricing and coupon discounts in isolated tab" },
          { icon: "eB", color: "#0064d2", tool: "eBay · Refurbished Comps", tag: "browser_ops [ref=e12]", detail: "Filters sold/open-box listings via accessibility snapshot without hijacking screen" },
          { icon: "★", color: "#7c6cff", tool: "Site Tool Learner", tag: "Self-Learning", detail: "Saves repeatable workflow so next time one sentence runs it all" }
        ],
        resultTitle: "💰 Cross-Store Price Matrix Ready",
        bullets: [
          "<strong>Amazon New:</strong> $449 (clip $40 coupon → $409 Prime).",
          "<strong>eBay Open-Box Avg:</strong> $325–$355 from top-rated sellers.",
          "<strong>Saved Workflow:</strong> Re-run anytime with <code>@price-check</code>."
        ],
        meta: "Non-intrusive background execution",
        saveLabel: "★ Saved as Website Tool"
      }
    }
  ];

  const COMPARE_ROWS = {
    zh: [
      ["留在熟悉的 Chrome / Edge", "✓ 可以", "✗ 被迫换浏览器迁移数据", "✓ 可以", "✓ 原生插件，零迁移成本"],
      ["复用你已登录的网站账号", "✗ 不支持", "△ 部分受限", "✗ 极难，常掉登录态", "✓ 直接复用，129 站开箱即用"],
      ["联动已付费网页版 AI（ChatGPT/Claude）", "✗ 不支持", "✗ 强绑自家订阅", "✗ 需复杂爬虫脚本", "✓ 后台直连 9 大网页版 AI"],
      ["驱动专业网页应用（Photopea/沙箱）", "✗ 不支持", "✗ 不支持", "✗ 需自写 Playwright", "✓ 内置 16 个深度引擎链式调用"],
      ["把新网站流程沉淀为复用工具", "✗ 不支持", "✗ 不支持", "△ 需写代码维护", "✓ 跑通一次，一键存为网站工具"],
      ["隐私与开源透明度", "闭源云同步", "闭源云端", "配置门槛高", "✓ MIT 全开源 · 纯本地零服务器"]
    ],
    en: [
      ["Stay in Chrome / Edge", "✓ Yes", "✗ Forced browser switch", "✓ Yes", "✓ Native extension, zero migration"],
      ["Reuse logged-in web sessions", "✗ No", "△ Limited", "✗ Fragile auth cookies", "✓ Direct reuse across 129 sites"],
      ["Reuse Web AI plans (ChatGPT/Claude)", "✗ No", "✗ Locked to own plan", "✗ Custom hacks needed", "✓ Built-in bridge for 9 web AIs"],
      ["Drive pro web apps (Photopea/Sandbox)", "✗ No", "✗ No", "✗ DIY Playwright", "✓ 16 deep built-in engines, chained"],
      ["Turn any workflow into reusable tool", "✗ No", "✗ No", "△ Hand-coded", "✓ 1-click 'Save as Website Tool'"],
      ["Privacy & open-source transparency", "Closed cloud", "Closed cloud", "High setup friction", "✓ MIT Open Source · 100% Local"]
    ]
  };

  const PRICING_LISTS = {
    zh: {
      t1: [
        "完整 129 个内置网站工具 + 16 个深度网页应用引擎",
        "支持 9 大网页版 AI 后台多模型交叉验证",
        "独立后台浏览器自动化 + 一键沉淀自定义工具",
        "支持本地文件夹挂载（Obsidian）与全量 Zip 备份",
        "MIT 开源协议，自带 API Key（支持本地 Ollama）"
      ],
      t2: [
        "无需自己申请各大模型平台账号与 API Key",
        "一键登录即用，按实际消耗透明计费，不过期",
        "智能路由 DeepSeek / Claude / Gemini / GPT 最佳模型",
        "可选加密云端同步你的自定义网站工具与看板布局",
        "依然随时可切回免费 BYOK 模式，零绑定"
      ],
      t3: [
        "定制公司内部 ERP / CRM / 电商后台专属网站工具",
        "跨境电商比价、自媒体爆款采集、求职/HR 行业包",
        "支持私有构建打包与企业内网离线分发",
        "按需开发复杂多步审批与表格自动填报流",
        "直接与作者沟通需求，快速交付可验证 Demo"
      ]
    },
    en: {
      t1: [
        "All 129 built-in Website Tools + 16 deep web app engines",
        "9 logged-in Web AI chats for background cross-checking",
        "Non-intrusive browser automation + self-learning site tools",
        "Local folder mounting (Obsidian) + 1-click Zip backup",
        "MIT licensed, Bring Your Own Key (including local Ollama)"
      ],
      t2: [
        "Zero API key setup — sign in and start immediately",
        "Transparent pay-as-you-go credits that never expire",
        "Smart routing across DeepSeek, Claude, Gemini & GPT",
        "Optional encrypted sync for custom site tools & boards",
        "Switch back to free BYOK anytime — zero lock-in"
      ],
      t3: [
        "Turn your internal ERP / CRM / admin portals into AI tools",
        "Vertical workflow packs (e-commerce, research, ops, HR)",
        "Private build packaging & offline internal deployment",
        "Custom multi-step form filling & data extraction pipelines",
        "Work directly with the creator for fast ROI delivery"
      ]
    }
  };

  const FAQS = {
    zh: [
      {
        q: "TokenyTab 会上传我的 Cookie、聊天记录或 API Key 吗？",
        a: "绝对不会。TokenyTab 采用纯本地无后端架构，所有聊天记录、笔记、看板布局和 API Key 全部保存在你本机浏览器的 IndexedDB 和 chrome.storage.local 中，请求由你的浏览器直接发往你配置的模型服务商或目标网站，代码完全以 MIT 协议开源，随时可审计。"
      },
      {
        q: "为什么叫 TokenyTab，它和普通的 AI 新标签页有什么区别？",
        a: "普通新标签页只做书签导航和壁纸；TokenyTab 把新标签页和 Alt+K 侧边栏做成了“无需换浏览器的 AI 代理工作台”。核心差异在于内置了 129 个直接复用登录态的网站工具（含 9 大网页版 AI 和 Photopea/代码沙箱等专业应用），还能在独立后台标签页帮你操作网页并把流程存成新工具。"
      },
      {
        q: "Chrome 商店能直接装吗？Edge 商店为什么已经有了？",
        a: "微软 Edge 插件商店已经审核上架（最新版本同步审核中），国内用户可直连一键安装。Chrome Web Store 同步准备上架中；在此之前，Chrome 用户可从 GitHub Releases 下载最新 zip 解压后 30 秒加载，功能完全一致。"
      },
      {
        q: "我没有大模型 API Key 怎么办？用起来贵吗？",
        a: "非常便宜，而且有零成本起步方式：1）通过页面上的硅基流动/DeepSeek 入口可领免费测试额度，几块钱就能用很久；2）如果你电脑跑了 Ollama 也能完全免费用本地模型；3）已付费的 ChatGPT / Claude 等网页版 AI 也能直接通过网站工具联动复用。"
      }
    ],
    en: [
      {
        q: "Does TokenyTab upload my cookies, chats, or API keys to any server?",
        a: "Never. TokenyTab has zero backend servers and zero telemetry. All chats, notes, layouts, and API keys stay strictly in your browser's local IndexedDB and chrome.storage.local. The codebase is 100% MIT open source for full auditability."
      },
      {
        q: "How is this different from normal New Tab extensions or AI browsers like Dia?",
        a: "Unlike bookmark-only New Tabs, TokenyTab turns your browser into a real local AI agent with 129 logged-in website tools, chained web apps (Photopea, iLoveIMG, cloud code sandboxes), and background browser automation. Unlike proprietary AI browsers, you stay right inside Chrome or Edge with full privacy."
      },
      {
        q: "How do I install it on Edge and Chrome?",
        a: "Microsoft Edge users can install directly from Microsoft Edge Add-ons. Chrome users can grab the latest release zip from GitHub Releases and load unpacked in 30 seconds via chrome://extensions (Chrome Web Store listing is on the way)."
      },
      {
        q: "Do I need expensive API keys to use it?",
        a: "Not at all. It works with ultra-cheap models like DeepSeek, free-tier endpoints on OpenRouter/SiliconFlow, 100% free local Ollama models, AND can reuse your existing logged-in ChatGPT/Claude/Gemini web subscriptions."
      }
    ]
  };

  const SHOTS = {
    home: { img: "./assets/home.webp", url: "chrome://newtab — TokenyTab Home" },
    chat: { img: "./assets/chat.webp", url: "TokenyTab Agent Chat — Live Tool Execution & File Gen" },
    tools: { img: "./assets/tools.webp", url: "TokenyTab — 129 Built-in Website Tools" },
    cards: { img: "./assets/cards-dark.webp", url: "TokenyTab — Dark Cards Workbench & Widgets" }
  };

  let lang = (navigator.language || "").toLowerCase().startsWith("zh") ? "zh" : "en";
  let activeSimId = SIM_SCENARIOS[0].id;
  let simTimers = [];
  let activeCat = "ALL";
  let searchQuery = "";
  let showAllTools = false;
  let selectedToolId = null;

  const $ = (sel) => document.querySelector(sel);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  function bindConfigLinks() {
    const edgeUrl = CFG.edgeStoreUrl || CFG.releasesUrl || "#install";
    const chromeUrl = CFG.chromeStoreUrl || "#install";
    const githubUrl = CFG.githubUrl || "https://github.com/tokeny-ai/TokenyTab";
    const releasesUrl = CFG.releasesUrl || `${githubUrl}/releases/latest`;

    ["#navInstall", "#heroEdgeBtn", "#tier1Cta", "#stepEdgeBtn", "#finalEdgeBtn"].forEach((id) => {
      const el = $(id);
      if (el) el.href = edgeUrl;
    });

    if (CFG.chromeStoreUrl) {
      const cBtn = $("#heroChromeBtn");
      if (cBtn) {
        cBtn.href = chromeUrl;
        cBtn.target = "_blank";
      }
    }

    ["#navGithub", "#finalGithubBtn"].forEach((id) => {
      const el = $(id);
      if (el) el.href = githubUrl;
    });

    const zipBtn = $("#stepZipBtn");
    if (zipBtn) zipBtn.href = releasesUrl;

    const reqBtn = $("#requestToolBtn");
    if (reqBtn && CFG.issueRequestUrl) reqBtn.href = CFG.issueRequestUrl;

    const waitBtn = $("#waitlistBtn");
    if (waitBtn && CFG.waitlistUrl) waitBtn.href = CFG.waitlistUrl;

    const customBtn = $("#customContactBtn");
    if (customBtn && CFG.customContactUrl) customBtn.href = CFG.customContactUrl;

    const videoSrc = $("#demoVideoSource");
    if (videoSrc && CFG.demoVideoUrl) videoSrc.src = CFG.demoVideoUrl;
  }

  function applyLanguage() {
    const dict = I18N[lang];
    document.documentElement.lang = lang === "zh" ? "zh-CN" : "en";
    document.title = dict.pageTitle;

    document.querySelectorAll("[data-i18n]").forEach((el) => {
      const key = el.getAttribute("data-i18n");
      if (dict[key] !== undefined) {
        el.innerHTML = dict[key];
      }
    });

    const searchInput = $("#toolsSearch");
    if (searchInput) searchInput.placeholder = dict.searchPlaceholder;

    $(".lang-zh").classList.toggle("active", lang === "zh");
    $(".lang-en").classList.toggle("active", lang === "en");

    renderSimTabs();
    runSimulation(activeSimId, true);
    renderCompareTable();
    renderPricingLists();
    renderReferrals();
    renderCategoryPills();
    renderToolsGrid();
    renderFaqs();

    if (selectedToolId) {
      const found = TOOLS.find((t) => t.id === selectedToolId);
      if (found) showToolDetail(found);
    }
  }

  function renderSimTabs() {
    const container = $("#simTabs");
    container.innerHTML = SIM_SCENARIOS.map((sc) => {
      const data = sc[lang];
      return `
        <button class="sim-tab ${sc.id === activeSimId ? "active" : ""}" data-sim="${sc.id}" type="button" role="tab">
          <span class="sim-tab-label">${data.label}</span>
          <span class="sim-tab-sub">${data.sub}</span>
        </button>
      `;
    }).join("");

    container.querySelectorAll(".sim-tab").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeSimId = btn.dataset.sim;
        renderSimTabs();
        runSimulation(activeSimId);
      });
    });
  }

  function clearSimTimers() {
    simTimers.forEach((t) => clearTimeout(t));
    simTimers = [];
  }

  function runSimulation(id, instant = false) {
    clearSimTimers();
    const sc = SIM_SCENARIOS.find((s) => s.id === id) || SIM_SCENARIOS[0];
    const data = sc[lang];

    $("#simPromptText").textContent = data.prompt;

    const stepsEl = $("#simSteps");
    stepsEl.innerHTML = data.steps.map((s, idx) => `
      <div class="sim-step ${instant ? "visible done" : ""}" data-idx="${idx}">
        <span class="step-dot" style="background:${s.color}">${s.icon}</span>
        <div class="step-info">
          <div class="step-tool">
            <span>${s.tool}</span>
            <span class="step-chip">${s.tag}</span>
          </div>
          <div class="step-detail">${s.detail}</div>
        </div>
      </div>
    `).join("");

    const resEl = $("#simResult");
    resEl.classList.toggle("visible", instant);
    resEl.innerHTML = `
      <div>
        <h4>${data.resultTitle}</h4>
        <ul class="sim-result-bullets">
          ${data.bullets.map((b) => `<li>${b}</li>`).join("")}
        </ul>
      </div>
      <div class="sim-result-footer">
        <span>${data.meta}</span>
        <span class="save-tool-pill">${data.saveLabel}</span>
      </div>
    `;

    if (instant) return;

    const stepNodes = stepsEl.querySelectorAll(".sim-step");
    stepNodes.forEach((node, idx) => {
      const t1 = setTimeout(() => {
        node.classList.add("visible");
      }, 140 + idx * 320);
      const t2 = setTimeout(() => {
        node.classList.add("done");
      }, 420 + idx * 320);
      simTimers.push(t1, t2);
    });

    const tRes = setTimeout(() => {
      resEl.classList.add("visible");
    }, 320 + stepNodes.length * 320);
    simTimers.push(tRes);
  }

  function renderCompareTable() {
    const rows = COMPARE_ROWS[lang];
    $("#compareBody").innerHTML = rows.map((r) => `
      <tr>
        <td>${r[0]}</td>
        <td class="${r[1].startsWith("✗") ? "cmp-no" : ""}">${r[1]}</td>
        <td class="${r[2].startsWith("✗") ? "cmp-no" : ""}">${r[2]}</td>
        <td class="${r[3].startsWith("✗") ? "cmp-no" : ""}">${r[3]}</td>
        <td class="highlight-col cmp-yes">${r[4]}</td>
      </tr>
    `).join("");
  }

  function renderPricingLists() {
    const lists = PRICING_LISTS[lang];
    $("#tier1List").innerHTML = lists.t1.map((x) => `<li>${x}</li>`).join("");
    $("#tier2List").innerHTML = lists.t2.map((x) => `<li>${x}</li>`).join("");
    $("#tier3List").innerHTML = lists.t3.map((x) => `<li>${x}</li>`).join("");
  }

  function renderReferrals() {
    const refs = CFG.referrals || [];
    $("#referralLinks").innerHTML = refs.map((r) => `
      <a class="ref-link" href="${r.url}" target="_blank" rel="noopener">
        <span><strong>${lang === "zh" ? r.name : r.nameEn}</strong></span>
        <span class="ref-badge">${lang === "zh" ? r.badge : r.badgeEn}</span>
      </a>
    `).join("");
  }

  function renderCategoryPills() {
    const counts = {};
    TOOLS.forEach((t) => {
      counts[t.category] = (counts[t.category] || 0) + 1;
    });

    const cats = Object.keys(counts);
    const totalEl = $("#toolsTotalCount");
    if (totalEl) totalEl.textContent = String(TOOLS.length || 129);

    const pills = [
      { key: "ALL", label: `${I18N[lang].allCat} (${TOOLS.length})` },
      ...cats.map((c) => ({
        key: c,
        label: `${lang === "zh" ? c : (CAT_EN[c] || c)} (${counts[c]})`
      }))
    ];

    const wrap = $("#categoryPills");
    wrap.innerHTML = pills.map((p) => `
      <button class="cat-pill ${activeCat === p.key ? "active" : ""}" data-cat="${p.key}" type="button">${p.label}</button>
    `).join("");

    wrap.querySelectorAll(".cat-pill").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeCat = btn.dataset.cat;
        showAllTools = false;
        renderCategoryPills();
        renderToolsGrid();
      });
    });
  }

  function getFilteredTools() {
    const q = searchQuery.trim().toLowerCase();
    return TOOLS.filter((t) => {
      if (activeCat !== "ALL" && t.category !== activeCat) return false;
      if (!q) return true;
      return (
        (t.site || "").toLowerCase().includes(q) ||
        (t.siteEn || "").toLowerCase().includes(q) ||
        (t.action || "").toLowerCase().includes(q) ||
        (t.actionEn || "").toLowerCase().includes(q) ||
        (t.domain || "").toLowerCase().includes(q) ||
        (t.desc || "").toLowerCase().includes(q) ||
        (t.descEn || "").toLowerCase().includes(q)
      );
    });
  }

  function showToolDetail(tool) {
    selectedToolId = tool.id;
    const banner = $("#toolDetailBanner");
    banner.classList.remove("hidden");

    const iconEl = $("#detailIcon");
    iconEl.textContent = tool.icon || tool.site.slice(0, 1);
    iconEl.style.background = tool.color || "#6d5efc";

    const siteName = lang === "zh" ? tool.site : (tool.siteEn || tool.site);
    const actName = lang === "zh" ? tool.action : (tool.actionEn || tool.action);
    $("#detailTitle").textContent = `${siteName} · ${actName}${tool.domain ? ` (${tool.domain})` : ""}`;
    $("#detailDesc").textContent = lang === "zh" ? tool.desc : (tool.descEn || tool.desc);
    $("#detailExample").textContent = lang === "zh" ? (tool.example || `${siteName} ${actName}`) : (tool.exampleEn || tool.example || `${siteName} ${actName}`);

    const copyBtn = $("#copyPromptBtn");
    copyBtn.textContent = I18N[lang]["tools.copy"];

    document.querySelectorAll(".tool-card").forEach((c) => {
      c.classList.toggle("selected", c.dataset.id === tool.id);
    });
  }

  function renderToolsGrid() {
    const filtered = getFilteredTools();
    const limit = showAllTools || searchQuery.trim() ? filtered.length : 18;
    const visible = filtered.slice(0, limit);

    const grid = $("#toolsGrid");
    if (visible.length === 0) {
      grid.innerHTML = `<div style="grid-column:1/-1;text-align:center;color:var(--text-muted);padding:32px;">${lang === "zh" ? "没有找到匹配工具，换个关键词试试 — 或者装上后让 AI 跑通一次直接保存为自定义工具！" : "No matching tool found — install TokenyTab and let AI save any new site as a custom tool!"}</div>`;
    } else {
      grid.innerHTML = visible.map((t) => {
        const site = lang === "zh" ? t.site : (t.siteEn || t.site);
        const action = lang === "zh" ? t.action : (t.actionEn || t.action);
        const rawIcon = t.icon || site.slice(0, 1);
        const iconText = rawIcon.length <= 3 ? rawIcon : rawIcon.slice(0, 2);
        return `
          <button class="tool-card ${selectedToolId === t.id ? "selected" : ""}" data-id="${esc(t.id)}" type="button">
            <span class="tool-badge-icon" style="background:${esc(t.color || "#6d5efc")}">${esc(iconText)}</span>
            <span class="tool-meta">
              <span class="tool-name">${esc(site)}</span>
              <span class="tool-action">${esc(action)}</span>
            </span>
            ${t.login ? `<span class="tool-login-dot" title="${lang === "zh" ? "复用登录态" : "Reuses login"}"></span>` : ""}
          </button>
        `;
      }).join("");

      grid.querySelectorAll(".tool-card").forEach((btn) => {
        btn.addEventListener("click", () => {
          const found = TOOLS.find((t) => t.id === btn.dataset.id);
          if (found) showToolDetail(found);
        });
      });
    }

    const toggleBtn = $("#toggleShowAllBtn");
    if (filtered.length <= 18 || searchQuery.trim()) {
      toggleBtn.classList.add("hidden");
    } else {
      toggleBtn.classList.remove("hidden");
      toggleBtn.textContent = showAllTools ? I18N[lang].collapseAll : I18N[lang].showAll(filtered.length);
    }
  }

  function renderFaqs() {
    $("#faqList").innerHTML = FAQS[lang].map((item, idx) => `
      <details class="faq-item" ${idx === 0 ? "open" : ""}>
        <summary>${item.q}</summary>
        <p>${item.a}</p>
      </details>
    `).join("");
  }

  function initEvents() {
    $("#langToggle").addEventListener("click", () => {
      lang = lang === "zh" ? "en" : "zh";
      applyLanguage();
    });

    $("#simReplayBtn").addEventListener("click", () => runSimulation(activeSimId));

    $("#shotTabs").querySelectorAll(".shot-tab").forEach((btn) => {
      btn.addEventListener("click", () => {
        const key = btn.dataset.shot;
        const shot = SHOTS[key];
        if (!shot) return;
        $("#shotTabs").querySelectorAll(".shot-tab").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        const img = $("#shotImg");
        img.style.opacity = "0.25";
        setTimeout(() => {
          img.src = shot.img;
          $("#shotUrl").textContent = shot.url;
          img.style.opacity = "1";
        }, 120);
      });
    });

    $("#toolsSearch").addEventListener("input", (e) => {
      searchQuery = e.target.value;
      renderToolsGrid();
    });

    $("#toggleShowAllBtn").addEventListener("click", () => {
      showAllTools = !showAllTools;
      renderToolsGrid();
    });

    $("#closeDetailBtn").addEventListener("click", () => {
      selectedToolId = null;
      $("#toolDetailBanner").classList.add("hidden");
      document.querySelectorAll(".tool-card").forEach((c) => c.classList.remove("selected"));
    });

    $("#copyPromptBtn").addEventListener("click", async () => {
      const text = $("#detailExample").textContent;
      try {
        await navigator.clipboard.writeText(text);
        $("#copyPromptBtn").textContent = I18N[lang]["tools.copied"];
        setTimeout(() => {
          $("#copyPromptBtn").textContent = I18N[lang]["tools.copy"];
        }, 1500);
      } catch {
        // Ignore clipboard denial
      }
    });

    // Video modal
    const modal = $("#videoModal");
    const player = $("#demoVideoPlayer");
    $("#openVideoBtn").addEventListener("click", () => {
      modal.classList.remove("hidden");
      player.load();
      player.play().catch(() => {});
    });
    const closeModal = () => {
      player.pause();
      modal.classList.add("hidden");
    };
    $("#closeVideoBtn").addEventListener("click", closeModal);
    modal.addEventListener("click", (e) => {
      if (e.target === modal) closeModal();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !modal.classList.contains("hidden")) closeModal();
    });
  }

  async function fetchLiveStars() {
    try {
      const res = await fetch("https://api.github.com/repos/tokeny-ai/TokenyTab");
      if (!res.ok) return;
      const data = await res.json();
      if (typeof data.stargazers_count === "number") {
        $("#githubStars").textContent = `★ ${data.stargazers_count}`;
      }
    } catch {
      // Fallback keeps "GitHub"
    }
  }

  bindConfigLinks();
  initEvents();
  applyLanguage();
  fetchLiveStars();
})();
