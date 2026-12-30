# TokenyTab

**Compare three tabs in one table.** Press `Alt+K` in Chrome or Edge, pick the tabs and ask your model for prices, constraints and links back to the source. Save repeatable web tasks as tools.

[Chrome Web Store](https://chromewebstore.google.com/detail/tokenytab/dohjggcaeldigijembfbbjdiaackhbdm?utm_source=github_en&utm_medium=referral&utm_campaign=tab_compare) · [Edge Add-ons](https://microsoftedge.microsoft.com/addons/detail/ongkldekhcipedilejibnbjbeialaclb) · [How it works](docs/compare-tabs.md) · [简体中文](README.md)

![Local exercise comparing three fictional quotes in TokenyTab](docs/screenshots/compare-en.png)

### Start without a model

In version 0.6.25 or later, open a new tab after installing. Switch to English and move the slider from five people to four. Pine drops from ¥120 to ¥96 a month, beating Bay by ¥3. Try six seats and Bay no longer qualifies. Export the result as CSV. This local exercise uses fictional data, reads no tabs and calls no model. Existing users can open it in Settings → About & Updates.

### Compare real tabs

1. Connect a model that supports tool calls in Settings. Use a supported sign-in, your own API key or a local endpoint. Provider fees may apply.
2. Press `Alt+K` or click the extension icon. Use `@` to select each tab. The sample pages are in Chinese. [Pine](https://tokeny-ai.github.io/TokenyTab/compare/assets/quotes/pine.html) · [Bay](https://tokeny-ai.github.io/TokenyTab/compare/assets/quotes/bay.html) · [Wheat](https://tokeny-ai.github.io/TokenyTab/compare/assets/quotes/wheat.html)
3. Try this prompt. Expand the tool activity and follow the page titles to verify the numbers. Some pages may block reading or load incomplete text.

> Read only the three tabs I selected. For a team of five paying monthly, show the listed price, billing unit, seat limit, formula, total and source link. Keep annual rates separate. Mark missing terms as unconfirmed.

**New tab unchanged in Edge?** Visit `edge://extensions` and check that TokenyTab is enabled. Open a new tab. Choose **Keep changes** if you want it as your new tab page. Ask your administrator about managed restrictions.

Built with [pi](https://github.com/earendil-works/pi) under the MIT license. [Follow a request through the extension](docs/compare-tabs.md) or [contribute a website tool](CONTRIBUTING.md).

## Installation

Compatible with **Chrome 120+**, **Edge**, and other Chromium-based browsers.

### Option 1: Install from Browser Web Store (Recommended)

No developer mode required, with automatic updates:

- **Chrome Web Store**: Open [TokenyTab on Chrome Web Store](https://chromewebstore.google.com/detail/tokenytab/dohjggcaeldigijembfbbjdiaackhbdm?utm_source=github&utm_medium=referral&utm_campaign=tab_compare) and click **Add to Chrome**.
- **Microsoft Edge Add-ons**: Open [TokenyTab on Microsoft Edge Add-ons](https://microsoftedge.microsoft.com/addons/detail/ongkldekhcipedilejibnbjbeialaclb) and click **Get**.

### Option 2: Download a Release (Manual Installation)

1. Download the latest `tokenytab-x.y.z.zip` from the [Releases](https://github.com/tokeny-ai/TokenyTab/releases) page and unzip it.
2. Open `chrome://extensions` (or `edge://extensions`).
3. Enable **Developer mode**, click **Load unpacked**, and select the extracted folder.
4. Open a new tab and follow the first-run guide to try the local exercise, connect a model when ready and choose optional permissions.

### Option 3: Build from Source

Requires Node.js 22+:

```bash
git clone https://github.com/tokeny-ai/TokenyTab.git
cd TokenyTab
npm install
npm run build    # outputs to dist/
```

Load the `dist/` directory via **Load unpacked** in `chrome://extensions`.

<details>
<summary>Other development scripts</summary>

```bash
npm run dev      # vite build --watch -> dist/
npm run check    # TypeScript type-check
npm run package  # build + zip to release/tokenytab-<version>.zip
npm run places   # rebuild weather locations dataset public/places.json
```

**Releasing**: the version lives only in `package.json`. Run `npm version 0.7.0 --no-git-tag-version` to sync `package-lock.json` and `public/manifest.json` (`npm run check` verifies all three match), commit, then push a `v*` tag (e.g. `git tag v0.7.0 && git push origin v0.7.0`) or trigger the **Release** workflow manually.

</details>

---

<a id="demo-video"></a>

https://github.com/user-attachments/assets/0750f75b-cd56-46af-99b2-86cd5cfea2ba

<div align="center">
  <p>
    <sub>Real AI streaming & multi-theme workflows · Early release demo · Resizable interactive widgets · Live themes & weather · <a href="https://github.com/tokeny-ai/TokenyTab/releases/download/v0.6.2/TokenyTab-Demo-1080p.mp4">Download 1080p Original (42 MB)</a></sub>
  </p>
</div>

---

## Highlights

### ⚡ Website Tools: 144 Built-in Tools for Web Tasks
- **Reuse your existing browser sessions**: Instead of configuring dozens of MCP servers or third-party API keys, TokenyTab runs tools directly in your browser across JSON APIs, HTML fetch, background tabs (with your logged-in session), and 77 deep built-in parsing & rendering engines.
- **Beyond search — turn web apps into real AI tools**: Drive **Photopea** with scripts, remove backgrounds / blur faces / upscale / convert PDFs via **iLoveIMG & iLovePDF**, generate **Excalidraw** hand-drawn diagrams, export **Carbon** & 2x **Code Cards**, debug & explain patterns with **regex101**, compute integrals & math via **WolframAlpha**, render **QuickChart** data visualizations, **Kroki** architecture diagrams (PlantUML / D2 / Graphviz / C4), and **LaTeX** formula PNGs, run real code in a cloud sandbox (**Codapi / Wandbox** for Python / JS / TS / Go / Rust / SQLite), or deeply inspect any GitHub repo (meta + release + README) and Bilibili video + top comments. Images generated in one step flow directly into the next tool.
- **Self-learning site tools**: Whenever the AI figures out how to accomplish a task on a site without an existing tool, it can save the workflow as a reusable **Website Tool** (or click *"Save as Website Tool"* on any browser action card) for one-shot reuse next time.

### 🧭 Non-Intrusive Browser Automation & Background Conversations
- **Dedicated agent tabs**: Driven by accessibility snapshots and `[ref=eN]` element references across 12 `browser_*` tools (open, click, type, press, scroll, select, extract text, screenshot, back, close). The AI always operates in its own tab without hijacking the page you're reading, and asks for inline confirmation before sensitive actions.
- **True multitasking in the background**: Navigate back to Home, start a new chat, or switch tabs while an agent is still running — tasks keep executing in the background. You can even steer or queue follow-up messages mid-run (`Enter` to interrupt after the current step, `Alt+Enter` to queue after completion).
- **Context-aware Side Panel (`Alt+K`)**: Shares chat history with the New Tab page, offering one-click actions to summarize, bookmark, screenshot-ask, or turn the current website into a custom tool.

### 🧩 Customizable Workbench & Generative Widgets
- **Two-screen layout & adaptive aesthetics**: Switch between **Navigation** and **Cards** boards with freeform drag-and-drop, resizable widgets (`1×1` to `3×2`), per-card color theming with automatic WCAG contrast calculation, and live weather backgrounds that animate sun, clouds, rain, snow, lightning, and night skies.
- **Prompt-to-Widget (Generative Card Engine)**: Describe what you want in plain language to create interactive Bento desktop cards that adapt seamlessly across `1×1`, `2×1`, `1×2`, and `2×2` grid spans — powered by 7 native data sources (offline city weather, `siteTool` live feeds, local workbench, context-aware AI, JSON APIs, RSS, world clocks), 23 interactive/chart primitives, and kinetic SVG physics (`<liquid>` sloshing waves & bubbles, `<burn>` burning embers & curling smoke).
- **Daily productivity built in**: Tab clustering & cleanup, local knowledge base with spaced-repetition daily reviews, RSS daily briefings, task inbox, distraction-aware focus mode, and local folder mounting (e.g. Obsidian vaults via File System Access API).

### 🔒 Local-First, Privacy-Focused & BYOK
- **Local-first by default, zero telemetry**: Conversations, notes, layouts, and API keys stay inside your browser (`IndexedDB` & `chrome.storage.local`) with no mandatory account. See [PRIVACY.md](PRIVACY.md).
- **Optional cross-device Cloud Sync**: Sign in with a Tokeny account to automatically sync compressed workspace snapshots across devices with 5-snapshot rollback — while **model API keys, third-party OAuth tokens, and personal autofill profiles strictly remain local and are never uploaded**.
- **Flexible model providers**: Works out of the box with DeepSeek, Alibaba Cloud Bailian (DashScope), Volcengine Ark (Doubao), SiliconFlow, Kimi, Zhipu, MiniMax, Claude, OpenAI, Gemini, plus multiple user-named custom OpenAI/Anthropic-compatible channels (including local LLMs and relay gateways).
- **Optional permissions & full Zip backup**: History, bookmarks, and top sites are opt-in (`optional_permissions`). Export and restore your entire workspace as a single `.zip` archive at any time (with an option to exclude API keys).

---

## Screenshots

<table>
  <tr>
    <td colspan="2"><img src="docs/screenshots/home.webp" alt="TokenyTab Home: greeting, site launcher, pinned cards, and AI input" /></td>
  </tr>
  <tr>
    <td colspan="2" align="center"><strong>New Tab Home</strong>: Live weather greeting, site launcher, resizable pinned cards, and omnibox AI composer</td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/chat.webp" alt="Chat: AI generates previewable and downloadable Markdown files" /></td>
    <td width="50%"><img src="docs/screenshots/cards-dark.webp" alt="Cards view in dark theme" /></td>
  </tr>
  <tr>
    <td align="center"><strong>Agent Chat & File Creation</strong>: Tool execution cards plus inline preview & download for generated Markdown, CSV, HTML, and JSON</td>
    <td align="center"><strong>Cards Board (Dark Mode)</strong>: Daily briefing, focus timer, trending feeds, calendar, and custom widgets</td>
  </tr>
  <tr>
    <td colspan="2"><img src="docs/screenshots/tools.webp" alt="Website Tools catalog" /></td>
  </tr>
  <tr>
    <td colspan="2" align="center"><strong>Website Tools Catalog</strong>: 144 built-in tools (including 77 deep parsing & web-app engines) plus custom & AI-learned tools</td>
  </tr>
</table>

---

## Features

| Module | What it does |
|---|---|
| **AI Agent** | Powered by [pi](https://github.com/earendil-works/pi) (`@earendil-works/pi-ai` + `@earendil-works/pi-agent-core`) with built-in tools, 144 website tools (77 deep engines, plus image / video generation on your logged-in Doubao, Jimeng and Wanx accounts, stock quotes, forum posts and watchlists from 10jqka, East Money and Xueqiu), and 12 browser automation tools |
| **Website Tools** | 5 modes (`api`, `page`, `tab`, `app`, `builtin`), image tool chaining (Photopea, iLoveIMG, converter, QR, Mermaid), custom tool builder, and AI auto-learned tools |
| **Browser Automation** | Accessibility snapshots + `[ref=eN]` targeting in isolated agent tabs (`browser_*` tools) |
| **Message input** | Starts on one line and expands as you type. Use `+` for files, screenshots, mentions and commands, or type `@` for references and `/` for commands and skills. On the new tab, click **AI** to switch to web search and **Search** to switch back. |
| **Work Context** | Purely local 7-day browsing pattern analyzer (no LLM calls) suggesting what to resume next |
| **Tab Organizer** | AI groups tabs by task into Chrome tab groups, suggests tabs to close, deduplicates, and suspends idle tabs |
| **Knowledge Base & Recall** | Right-click any selection/page to clip with AI summary, tags, related notes, spaced-repetition reviews, and semantic Chrome history search |
| **Local Folder & Files** | Mount local directories (e.g., Obsidian vault) via File System Access API; AI creates previewable Markdown/CSV/HTML/JSON files via `create_file` |
| **Tasks, Briefing & Focus** | Quick capture to AI-scheduled tasks, scheduled RSS/Atom daily briefings, and distraction-aware focus sessions with AI recaps |
| **Weather & Appearance** | Open-Meteo forecasts with animated weather cards & live weather wallpapers, custom card colors (WCAG-checked), and reduced-motion support |
| **Generative Widgets & Skills** | Multi-size (`1×1`–`2×2`) generative Bento card engine with 7 data sources, 23 interactive/chart components, and kinetic SVG liquid/smoke animations; custom `/commands` in Settings |
| **Backup & Restore** | One-click `.zip` export of all settings, chats, notes, tasks, layouts, custom tools, and wallpapers with preview before restore |

---

## Architecture

```text
newtab.html / sidepanel.html   React UI running the pi Agent (extension pages can fetch LLM APIs directly)
offscreen.html                 Background AI jobs (note processing, briefings, focus recaps) dispatched by SW
background.js                  MV3 service worker: context menus, alarms, focus monitor (no pi-ai import)
public/content.js              Page bridge: accessibility snapshots & [ref=eN] element interaction
src/shared/ai                  pi integration: Models, Agent factory, built-in tools, web & browser tools
src/shared/sitetools           Website tools: catalog, IndexedDB store, runner, extractor, AI tool learning
src/shared/browserOps.ts       Browser automation driver (browser_* tools)
src/shared/features            Core domain logic (AI + IndexedDB)
src/ui/shell                   Top bar, two-screen pager, view router, theme engine
src/ui/nav, board, cards       Navigation screen, card grid, and card widgets
src/ui/chat                    Prompt input, streaming chat, side panel, Photopea bridge
src/ui/overlays, views         Modals and settings panels
```

- **Strict provider compatibility**: Chat cards and UI events are stored as pi `CustomAgentMessages` (`card`, `event`) and folded into the next user message by `convertToLlm`, ensuring compatibility with LLM providers that enforce strict `user`/`assistant` turn alternation.
- **MV3 Service Worker constraint**: Because MV3 service workers disallow dynamic `import()` (used by `pi-ai` to lazy-load provider SDKs), all LLM invocations run inside extension pages or the `offscreen` document while the service worker handles scheduling and browser events.

---

## Contributing

Contributions are welcome — especially **new Website Tools** and **English i18n**!

- Want a website supported? [Request a Website Tool](https://github.com/tokeny-ai/TokenyTab/issues/new?template=site-tool-request.yml)
- Found a bug or have an idea? [Open an Issue](https://github.com/tokeny-ai/TokenyTab/issues/new/choose)
- Ready to submit a PR? See [CONTRIBUTING.md](CONTRIBUTING.md)

If you find TokenyTab useful, consider giving it a ⭐ on GitHub!

---

## Credits & Data Sources

- Agent runtime: [pi](https://github.com/earendil-works/pi) (`@earendil-works/pi-ai`, `@earendil-works/pi-agent-core`)
- Weather locations dataset (`public/places.json`) built via `scripts/build-places.mjs` from [QWeather LocationList](https://github.com/qwd/LocationList), [GeoNames](https://www.geonames.org/) `cities15000` (CC BY 4.0), and [OpenCC](https://github.com/BYVoid/OpenCC) (Apache-2.0)

## License

[MIT](LICENSE)
