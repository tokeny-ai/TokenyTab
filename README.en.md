<div align="center">
  <img src="public/icons/icon.svg" width="76" height="76" alt="TokenyTab Logo" />
  <h1>TokenyTab</h1>
  <p><strong>An AI-native New Tab workbench — turn your logged-in websites and web apps into AI tools, locally.</strong></p>
  <p>Local-first · Bring Your Own Key (BYOK) · Powered by <a href="https://github.com/earendil-works/pi">pi</a> Agent Engine</p>

  <p>
    <a href="https://github.com/tokeny-ai/TokenyTab/releases"><img src="https://img.shields.io/github/v/release/tokeny-ai/TokenyTab?style=flat-square&color=6d5efc" alt="Release" /></a>
    <a href="https://github.com/tokeny-ai/TokenyTab/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/tokeny-ai/TokenyTab/ci.yml?style=flat-square" alt="CI" /></a>
    <a href="LICENSE"><img src="https://img.shields.io/github/license/tokeny-ai/TokenyTab?style=flat-square" alt="MIT License" /></a>
    <img src="https://img.shields.io/badge/Chrome%20%2F%20Edge-Manifest%20V3-4285F4?style=flat-square" alt="Chrome / Edge MV3" />
    <img src="https://img.shields.io/badge/Local--First-BYOK-10b981?style=flat-square" alt="Local-First BYOK" />
  </p>

  <p>
    <a href="README.md">简体中文</a> · <strong>English</strong>
  </p>

  <p>
    <a href="#installation">Installation</a> ·
    <a href="https://chromewebstore.google.com/detail/tokenytab/dohjggcaeldigijembfbbjdiaackhbdm">Chrome Web Store</a> ·
    <a href="https://microsoftedge.microsoft.com/addons/detail/ongkldekhcipedilejibnbjbeialaclb">Edge Add-ons</a> ·
    <a href="#demo-video">Demo Video</a> ·
    <a href="#highlights">Highlights</a> ·
    <a href="#screenshots">Screenshots</a> ·
    <a href="#features">Features</a> ·
    <a href="#architecture">Architecture</a> ·
    <a href="#contributing">Contributing</a>
  </p>
</div>

<br />

TokenyTab replaces your browser's New Tab page (and adds an `Alt+K` side panel) with a **local-first, AI-native personal workbench**. It unifies browser context (tabs, history, bookmarks), personal knowledge, tasks, focus sessions, and **144 built-in Website Tools** — with no backend server, no account required, and your own LLM API keys.

> **Note on UI Language:** The extension UI and several built-in site tools are currently written in Simplified Chinese (`zh_CN`). English i18n is on the roadmap — PRs and feedback are very welcome!

## Installation

Compatible with **Chrome 120+**, **Edge**, and other Chromium-based browsers.

### Option 1: Install from Browser Web Store (Recommended)

No developer mode required, with automatic updates:

- **Chrome Web Store**: Open [TokenyTab on Chrome Web Store](https://chromewebstore.google.com/detail/tokenytab/dohjggcaeldigijembfbbjdiaackhbdm) and click **Add to Chrome**.
- **Microsoft Edge Add-ons**: Open [TokenyTab on Microsoft Edge Add-ons](https://microsoftedge.microsoft.com/addons/detail/ongkldekhcipedilejibnbjbeialaclb) and click **Get**.

### Option 2: Download a Release (Manual Installation)

1. Download the latest `tokenytab-x.y.z.zip` from the [Releases](https://github.com/tokeny-ai/TokenyTab/releases) page and unzip it.
2. Open `chrome://extensions` (or `edge://extensions`).
3. Enable **Developer mode**, click **Load unpacked**, and select the extracted folder.
4. Open a new tab and follow the first-run guide to configure your LLM provider API key and optional permissions.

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
    <sub>Real AI streaming & multi-theme workflows · 144 Website Tools · Resizable interactive widgets · Live themes & weather · <a href="https://github.com/tokeny-ai/TokenyTab/releases/download/v0.6.2/TokenyTab-Demo-1080p.mp4">Download 1080p Original (42 MB)</a></sub>
  </p>
</div>

---

## Highlights

### ⚡ Website Tools: Turn 144 Websites & Web Apps into AI Capabilities (No Extra API Keys)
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
