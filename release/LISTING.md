# 商店上架资料（Chrome 应用商店 / Microsoft Edge 加载项）

- 安装包：`tokenytab-<version>.zip`（`npm run package` 生成，或从 [GitHub Releases](https://github.com/tokeny-ai/TokenyTab/releases/latest) 下载最新版）
- 图片：`store/`
  - 商店图标 128×128：`icon-128x128.png`（Chrome）；徽标 300×300：`logo-300x300.png`（Edge）
  - 中文截图按 `compare / home / cards-dark / chat / tools` 排列，英文截图按 `compare-en / home-en` 排列，文件名为 `screenshot-<名称>-1280x800.png`。
  - 中文宣传图用 `promo-small-440x280.png` 和 `promo-marquee-1400x560.png`。
  - 英文宣传图用 `promo-en-small-440x280.png` 和 `promo-en-marquee-1400x560.png`。
- 隐私政策网址：https://github.com/tokeny-ai/TokenyTab/blob/main/PRIVACY.md
- [主页](https://tab.tokeny-ai.com/) · [支持](https://github.com/tokeny-ai/TokenyTab/issues) · [三份虚构报价练习](https://tokeny-ai.github.io/TokenyTab/compare/#try)
- 类别：工作效率（Chrome: Productivity / Workflow & Planning；Edge: Productivity）
- 语言：中文（简体）、英语。简短说明由 public/_locales 提供。

## 名称

TokenyTab

## 商店详细说明（简体中文）

三份报价，一份按人收费，一份按团队收费，还有一份只写了起价。打开三个网页，按 Alt+K，在 TokenyTab 侧栏输入 @ 逐个引用标签页，让 AI 把价格、人数限制和原链接放进一张表。请回到原页核对重要信息。

第一次使用
打开新标签页就能试用本地报价练习。拖动人数滑块，看看哪个方案更合适，再把结果导出为 CSV。练习使用虚构数据，无需账号或模型，也不会读取你的标签页。

如果安装后 Edge 的新标签页没有变化，请在地址栏输入 edge://extensions，确认 TokenyTab 已启用。想把它用作新标签页时，在浏览器提示中选择“保留更改”。也可以点击扩展图标打开侧栏。

用自己的网页工作
在“设置 → 模型”连接支持工具调用的模型。可以使用支持的账号授权、自己的 API Key 或本地模型。服务商可能收取费用。部分网站工具可复用浏览器中已有的登录状态。你可以读取网页、整理标签页、保存笔记和生成文件，还可以把重复的网页操作保存成工具。

每天打开的新标签页
整理常用网站和卡片，查看日历、天气与待办，设置专注计时。导航、卡片和本地笔记无需模型。

数据与权限
设置和对话默认保存在浏览器中。AI 请求会把问题和任务所需内容发送给你选择的模型服务商，网站工具会访问相应站点。浏览历史和书签权限可选。登录 Tokeny 后可选择开启云同步，模型密钥和第三方授权凭据不参与同步。

官网 https://tab.tokeny-ai.com/
开源代码 https://github.com/tokeny-ai/TokenyTab

## Store description (English)

Compare three quotes without copying prices between tabs. Open the pages, press Alt+K and use @ to select each tab in the TokenyTab side panel. Ask your AI model for a table with billing terms, seat limits and source links. Verify the details on the original pages.

Try the built-in example
Open a new tab and move the team size slider to compare three fictional plans. Export the results to CSV. This local exercise needs no model or account and does not read your tabs.

If your new tab looks unchanged in Edge, open edge://extensions and check that TokenyTab is enabled. Choose Keep changes if you want to use it for new tabs. The extension icon also opens the side panel.

Work with your own pages
In Settings, connect a model that supports tool calls. Use a supported provider sign-in, your own API key or a local model. Provider fees may apply. Some tools use your existing sign-in on the site. Read pages, organize tabs, save notes, create files and turn repeated steps into reusable tools.

Make your new tab your own
Arrange shortcuts and widgets, check your calendar and tasks or start a focus timer. Shortcuts, built-in widgets and local notes work without a model.

Privacy
Settings and conversations are stored in your browser by default. AI requests send your question and relevant content to the provider you choose. Website tools contact the corresponding sites. History and bookmark access are optional. You can opt in to cloud sync with a Tokeny account. Model keys and provider credentials stay out of sync backups.

Website https://tab.tokeny-ai.com/
Source https://github.com/tokeny-ai/TokenyTab

## 单一用途说明（Chrome）

用一个由 AI 驱动的个人工作台替换浏览器的新标签页：在新标签页和侧边栏中提供网站导航、信息卡片，以及能读取网页、调用网站工具、操作浏览器的 AI 助手。

## 权限理由

- **storage / unlimitedStorage**：在本机保存设置、对话、知识库、任务、卡片布局和用户上传的壁纸，数据量可能超过默认配额。
- **tabs**：读取标签页标题和网址，用于标签整理、在对话中引用标签页、AI 在专用标签页中打开网页，以及完成账号授权回调捕获。
- **tabGroups**：把 AI 整理的标签页分组，并把 AI 操作的标签页放进单独的分组。
- **scripting**：用户让 AI 读取或操作网页时，在该页面注入脚本以提取正文、获取可访问性快照、点击和填写表单。
- **contextMenus**：右键菜单「保存到 TokenyTab」「问 TokenyTab」。
- **alarms**：每日简报定时生成、专注计时结束提醒，以及云同步防抖与定时检查。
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

收集的数据类型：网站内容（仅在用户请求时读取，用于完成 AI 任务）；若用户主动开启可选的 Tokeny 云同步，仅读取基本账号信息（昵称、头像、脱敏手机号）并同步工作台压缩包（严格排除 API Key、第三方授权与个人填表资料），不开启则全部数据留在本地。
- 不出售或转让用户数据给第三方（用户为实现功能而自行配置的模型服务商除外）
- 不将用户数据用于与扩展单一用途无关的目的
- 不将用户数据用于判断信用或放贷

## 测试说明（Edge 认证备注）

Open a new tab. Change the sample team size from 5 to 4 and then 6, and export the sample CSV. No account or model is needed for this local exercise. Existing users can find it in Settings > About & Updates. A user-selected model with tool calling is required for AI tasks on real pages. No permission changes from version 0.6.24.
