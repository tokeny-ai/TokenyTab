# 商店上架资料（Chrome 应用商店 / Microsoft Edge 加载项）

- 安装包：`tokenytab-<version>.zip`（`npm run package` 生成，或从 [GitHub Releases](https://github.com/tokeny-ai/TokenyTab/releases/latest) 下载最新版）
- 图片：`store/`
  - 商店图标 128×128：`icon-128x128.png`（Chrome）；徽标 300×300：`logo-300x300.png`（Edge）
  - 截图 1280×800：`screenshot-home / chat / cards-dark / tools`
  - 小型宣传图 440×280：`promo-small-440x280.png`；顶部宣传图 1400×560：`promo-marquee-1400x560.png`
- 隐私政策网址：https://github.com/tokeny-ai/TokenyTab/blob/main/PRIVACY.md
- 主页 / 支持网址：https://github.com/tokeny-ai/TokenyTab
- 类别：工作效率（Chrome: Productivity / Workflow & Planning；Edge: Productivity）
- 语言：中文（简体）

## 名称

TokenyTab

## 简短说明（≤132 字符）

AI 原生新标签页：网站导航、卡片与 AI 对话合一。AI 能读网页、用网站工具、整理标签、生成文件，数据全存本机。

## 详细说明

TokenyTab 把新标签页变成由 AI 驱动的个人工作台。

【首页】
· 网站导航 + 常用卡片，两屏切换；卡片可拖动、改大小
· 卡片：今日任务、天气、每日简报、专注、热榜、日历（农历与节假日）、便签、每日一图、倒计时、世界时钟等
· 主题、强调色、壁纸、卡片风格随你调

【AI 对话】
· 使用你自己的模型：DeepSeek、Kimi、智谱、MiniMax、OpenAI、Claude，或任意 OpenAI 兼容端点
· 读取当前网页和其他标签页，跨页面总结、对比
· 网站工具：把网站变成 AI 能调用的工具（搜索资讯、查价格、查天气、画图表、生成二维码、处理图片…），用你的登录态访问，不需要额外 API Key
· 浏览器操作：AI 在专用标签页里打开网页、点击、填写表单，敏感操作先征得你确认
· 生成文件：Markdown、纯文本、CSV、HTML、JSON，可预览、下载或直接存入本地文件夹
· AI 还在回答时可以返回首页，对话在后台继续，从「历史对话」随时回来

【效率】
· 标签整理：AI 按任务分组，找出可以关闭的标签
· 任务收件箱：一句话记下，AI 拆成任务、排今日计划
· 知识库：右键保存网页或选中文字，AI 自动摘要、打标签
· 专注模式：设定目标和时长，打开分心网站时温和提醒，结束后 AI 复盘
· 侧边栏（Alt+K）：在任何网页旁边和 AI 对话

【隐私】
· 没有服务器、没有账号、没有统计：所有数据保存在你的浏览器里
· AI 请求从你的浏览器直接发给你配置的模型服务商
· 浏览历史、书签是可选权限，默认关闭

开源（MIT）：https://github.com/tokeny-ai/TokenyTab

## 单一用途说明（Chrome）

用一个由 AI 驱动的个人工作台替换浏览器的新标签页：在新标签页和侧边栏中提供网站导航、信息卡片，以及能读取网页、调用网站工具、操作浏览器的 AI 助手。

## 权限理由

- **storage / unlimitedStorage**：在本机保存设置、对话、知识库、任务、卡片布局和用户上传的壁纸，数据量可能超过默认配额。
- **tabs**：读取标签页标题和网址，用于标签整理、在对话中引用标签页，以及 AI 在专用标签页中打开网页。
- **tabGroups**：把 AI 整理的标签页分组，并把 AI 操作的标签页放进单独的分组。
- **scripting**：用户让 AI 读取或操作网页时，在该页面注入脚本以提取正文、获取可访问性快照、点击和填写表单。
- **contextMenus**：右键菜单「保存到 TokenyTab」「问 TokenyTab」。
- **alarms**：每日简报定时生成、专注计时结束提醒。
- **notifications**：专注结束和分心提醒。
- **sidePanel**：在网页旁边打开 AI 对话侧边栏。
- **offscreen**：在后台运行 AI 任务（知识库整理、简报生成、专注复盘），需要 DOM 解析。
- **favicon**：在网站导航和标签列表中显示网站图标。
- **declarativeNetRequestWithHostAccess**：为卡片中的封面图片设置正确的 Referer 请求头，否则部分网站的图片会被防盗链拦截。
- **host_permissions <all_urls>**：用户调用网站工具或让 AI 读取、操作网页时，需要访问用户指定的任意网站，以及直接请求用户自己配置的模型服务商接口。
- **可选 history / bookmarks / topSites**：默认不申请；用户在设置中授权后，用于「工作现场」推荐和自然语言搜索浏览记录。

## 远程代码（Chrome）

不使用远程代码。所有脚本都打包在扩展内；扩展只通过 fetch 获取数据（模型回复、网站内容、卡片数据），不会执行下载的代码。

## 数据使用声明（Chrome）

收集的数据类型：网站内容（仅在用户请求时读取，用于完成 AI 任务）；用户提供的 API Key 与对话内容保存在本机。
- 不出售或转让用户数据给第三方（用户为实现功能而自行配置的模型服务商除外）
- 不将用户数据用于与扩展单一用途无关的目的
- 不将用户数据用于判断信用或放贷

## 测试说明（Edge 认证备注）

安装后会打开新标签页并弹出引导：按需开启浏览历史、书签等可选权限，填写任一模型服务商的 API Key（例如 DeepSeek）并测试连接。首页、卡片和网站工具面板无需账号即可使用；AI 对话需要配置模型，也可以之后在「设置 → 模型」中填写。可选权限随时可在「设置 → 隐私与权限」中开关。
