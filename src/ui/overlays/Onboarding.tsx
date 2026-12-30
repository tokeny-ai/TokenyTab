// 首次使用引导: after a fresh install (the service worker sets the flag and opens a new tab) the new tab walks the user
// through the optional browser permissions, connecting one model channel, and what to try first. Closing it at any step
// ends it for good; everything stays changeable in 设置.
import { type CSSProperties, type ReactNode, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { VOLCENGINE_PROVIDER } from "../../shared/ai/cnProviders";
import { pingModel } from "../../shared/ai/complete";
import { currentModelId, getCustomChannel, hasOAuthCredential, isCustomProvider, listModels, listProviders } from "../../shared/ai/models";
import { isOAuthProvider, oauthProviderInfo } from "../../shared/ai/oauth";
import { providerDisplayName, providerMeta, providerOrderFor } from "../../shared/ai/providerMeta";
import { type Appearance, saveAppearance, WALLPAPERS, wallpaperLook } from "../../shared/appearance";
import type { Locale } from "../../shared/i18n";
import { switchNavLocaleIfDefault } from "../../shared/nav";
import { createCustomChannel, type CustomChannel, finishOnboarding, type Settings, saveSettings, watchOnboarding } from "../../shared/settings";
import { resetToolsToLocale } from "../../shared/sitetools/store";
import { Status } from "../cards/CardFrame";
import { useAsyncAction, useBi, useLocale, usePermission, useSettings } from "../hooks";
import { useShell } from "../shell/context";
import { Icon, type IconName } from "../shell/Icon";
import { OAuthLoginBox } from "../views/OAuthLoginBox";
import { isConfigured, ProviderIcon, SecretInput } from "../views/SettingsView";
import { QuoteDemo } from "./QuoteDemo";
import "./onboarding.css";

type Permission = "history" | "bookmarks" | "topSites";

interface StylePreset {
	id: string;
	name: string;
	nameEn: string;
	desc: string;
	descEn: string;
	badge?: string;
	badgeEn?: string;
	dark: boolean;
	patch: Partial<Appearance>;
}

const STYLE_PRESETS: StylePreset[] = [
	{
		id: "lake-glass",
		name: "晨湖清透",
		nameEn: "Morning Lake",
		desc: "晨湖壁纸 · 15% 清透毛玻璃",
		descEn: "Lake backdrop · 15% frosted glass",
		badge: "推荐",
		badgeEn: "Recommended",
		dark: false,
		patch: { wallpaper: "lake", dailyWallpaper: false, theme: "auto", cardStyle: "glass", glassOpacity: 15, glassBlur: 24, accent: "#5b55f0", iconFill: "color", wallpaperBlur: 0, wallpaperDim: 0 },
	},
	{
		id: "glow-solid",
		name: "极简柔光",
		nameEn: "Minimal Glow",
		desc: "纯净浅瓷卡片 · 轻盈无干扰",
		descEn: "Crisp solid cards · calm & distraction-free",
		dark: false,
		patch: { wallpaper: "glow", dailyWallpaper: false, theme: "light", cardStyle: "solid", accent: "#5b55f0", iconFill: "color", wallpaperBlur: 0, wallpaperDim: 0 },
	},
	{
		id: "weather-live",
		name: "实时天色",
		nameEn: "Live Sky",
		desc: "晴雨雪夜 · 随当地天气呼吸",
		descEn: "Dynamic sky synced with local weather",
		dark: false,
		patch: { wallpaper: "weather", weatherScene: "auto", dailyWallpaper: false, theme: "auto", cardStyle: "glass", glassOpacity: 15, glassBlur: 24, accent: "#2f7bf0", iconFill: "color", wallpaperBlur: 0, wallpaperDim: 0 },
	},
	{
		id: "starry-dark",
		name: "星河深邃",
		nameEn: "Starry Night",
		desc: "星河夜空 · 深色流光毛玻璃",
		descEn: "Starry sky · dark luminous glass",
		dark: true,
		patch: { wallpaper: "starry", dailyWallpaper: false, theme: "dark", cardStyle: "glass", glassOpacity: 25, glassBlur: 24, accent: "#5b55f0", iconFill: "color", wallpaperBlur: 0, wallpaperDim: 0 },
	},
	{
		id: "inkwash-soft",
		name: "水墨淡雅",
		nameEn: "Ink Wash",
		desc: "东方水墨 · 柔和青绿点缀",
		descEn: "Soft watercolor · serene teal accent",
		dark: false,
		patch: { wallpaper: "inkwash", dailyWallpaper: false, theme: "light", cardStyle: "glass", glassOpacity: 35, glassBlur: 20, accent: "#0f9a94", iconFill: "soft", wallpaperBlur: 0, wallpaperDim: 0 },
	},
	{
		id: "silk-night",
		name: "流光暗夜",
		nameEn: "Midnight Silk",
		desc: "暗夜丝绸 · 玻璃质感图标",
		descEn: "Dark silk gradient · glass icons",
		dark: true,
		patch: { wallpaper: "silk", dailyWallpaper: false, theme: "dark", cardStyle: "glass", glassOpacity: 20, glassBlur: 28, accent: "#db4b8c", iconFill: "glass", wallpaperBlur: 0, wallpaperDim: 0 },
	},
];

const PERMISSIONS: { id: Permission; icon: IconName; label: string; labelEn: string; hint: string; hintEn: string }[] = [
	{ id: "history", icon: "history", label: "浏览历史", labelEn: "Browsing History", hint: "「工作现场」推荐接着打开的网站；输入框联想看过的网页；AI 帮你找回浏览过的内容", hintEn: "Smart resume suggestions, URL autocomplete, and history search" },
	{ id: "bookmarks", icon: "bookmark", label: "书签", labelEn: "Bookmarks", hint: "在对话里搜索和引用书签", hintEn: "Search and reference your bookmarks in AI chat" },
	{ id: "topSites", icon: "trend", label: "最常访问", labelEn: "Top Sites", hint: "导航里的「最常访问」分组，列出你最常打开的网站", hintEn: "Populates the Most Visited group in your site navigation" },
];

const STEPS_ZH = ["选择风格", "浏览器权限", "连接模型", "开始使用"];
const STEPS_EN = ["Style", "Permissions", "Connect AI", "Ready"];

const EXAMPLES_ZH = ["帮我把打开的标签页按主题分组", "今天有什么值得看的科技新闻？", "写一份本周工作周报模板，生成 Markdown 文件"];
const EXAMPLES_EN = ["Group my open tabs by topic", "What are today's top stories on Hacker News?", "Draft a weekly status report template as a Markdown file"];

/** The model a channel starts with: the current default when it is that channel, else the suggested one. */
function startModel(settings: Settings, provider: string): string {
	const models = listModels(settings, provider);
	if (provider === settings.provider && models.some((m) => m.id === settings.modelId)) return settings.modelId;
	const suggested = providerMeta(provider).model;
	return models.find((m) => m.id === suggested)?.id ?? models[0]?.id ?? "";
}

function PermissionItem({ id, icon, label, labelEn, hint, hintEn }: (typeof PERMISSIONS)[number]) {
	const t = useBi();
	const granted = usePermission(id);
	const title = t(label, labelEn);
	return (
		<div className={`ob-perm${granted ? " on" : ""}`}>
			<span className="ob-perm-ico">
				<Icon name={icon} size="s" />
			</span>
			<div className="grow">
				<div className="ob-perm-t">{title}</div>
				<div className="meta">{t(hint, hintEn)}</div>
			</div>
			<button
				type="button"
				role="switch"
				aria-checked={!!granted}
				aria-label={title}
				className={`switch${granted ? " on" : ""}`}
				disabled={granted === undefined}
				onClick={() => void (granted ? chrome.permissions.remove({ permissions: [id] }) : chrome.permissions.request({ permissions: [id] }))}
			/>
		</div>
	);
}

function presetBackground(preset: StylePreset): string {
	const wp = WALLPAPERS.find((w) => w.id === preset.patch.wallpaper) ?? WALLPAPERS[0];
	const look = wallpaperLook(wp, "clear-day");
	if (wp.id === "glow") return `${look.css}, #f1f1ee`;
	return look.css === "none" ? "#f1f1ee" : look.css;
}

function StyleStep({ activeId, onPick }: { activeId: string; onPick: (preset: StylePreset) => void }) {
	const t = useBi();
	return (
		<div className="ob-body">
			<p className="ob-lead">
				{t("先挑一种顺眼的首页气质，点击即可实时预览背景与卡片效果，之后随时可以在「外观」里微调细节。", "Pick a starting look — click any theme to preview live. You can fine-tune everything anytime in Appearance.")}
			</p>
			<div className="ob-styles" role="radiogroup" aria-label={t("初始风格", "Starting style")}>
				{STYLE_PRESETS.map((preset) => {
					const on = preset.id === activeId;
					const isGlass = preset.patch.cardStyle === "glass";
					const styleVars: Record<string, string> = {
						"--ob-bg": presetBackground(preset),
						"--ob-accent": preset.patch.accent ?? "#5b55f0",
					};
					const style = styleVars as CSSProperties;
					const badge = t(preset.badge ?? "", preset.badgeEn ?? "");
					return (
						<button
							key={preset.id}
							type="button"
							role="radio"
							aria-checked={on}
							className={`ob-style${on ? " on" : ""}${preset.dark ? " dark" : ""}${isGlass ? " glass" : " solid"}`}
							style={style}
							onClick={() => onPick(preset)}
						>
							<div className="ob-style-stage" aria-hidden>
								<div className="ob-mini-nav">
									<span />
									<span />
									<span />
									<span />
								</div>
								<div className="ob-mini-grid">
									<div className="ob-mini-card wide">
										<i />
										<b />
									</div>
									<div className="ob-mini-card accent" />
								</div>
								{badge && <span className="ob-style-badge">{badge}</span>}
								{on && (
									<span className="ob-style-check">
										<Icon name="check" size="s" />
									</span>
								)}
							</div>
							<div className="ob-style-meta">
								<b>{t(preset.name, preset.nameEn)}</b>
								<span>{t(preset.desc, preset.descEn)}</span>
							</div>
						</button>
					);
				})}
			</div>
			<p className="ob-note">
				<Icon name="sliders" size="s" />
				{t("毛玻璃不透明度、模糊度、图标大小和实时天气场景都支持后续在右上角「外观」中自由调整。", "Glass opacity, blur, icon sizes, and live weather skies can be customized anytime under Appearance.")}
			</p>
		</div>
	);
}

function PermissionsStep() {
	const t = useBi();
	const history = usePermission("history");
	const bookmarks = usePermission("bookmarks");
	const topSites = usePermission("topSites");
	const missing = PERMISSIONS.filter((p) => ({ history, bookmarks, topSites })[p.id] === false).map((p) => p.id);
	return (
		<div className="ob-body">
			<p className="ob-lead">
				{t("数据都保存在这台电脑上。下面三项按需开启，之后可以在「设置 → 隐私与权限」里随时关闭。", "All data stays local on your device. Enable only what you want — toggle anytime in Settings → Privacy.")}
			</p>
			<div className="ob-perms">
				{PERMISSIONS.map((p) => (
					<PermissionItem key={p.id} {...p} />
				))}
			</div>
			<div className="ob-row">
				{missing.length > 0 ? (
					<button type="button" className="btn sm" onClick={() => void chrome.permissions.request({ permissions: missing })}>
						<Icon name="check" size="s" />
						{t("全部开启", "Enable All")}
					</button>
				) : (
					<span className="ob-ok">
						<Icon name="check" size="s" />
						{t("已全部开启", "All Enabled")}
					</span>
				)}
			</div>
			<p className="ob-note">
				<Icon name="shield" size="s" />
				{t("安装时已获得标签页和网页访问权限：AI 在网页上读取、操作，以及网站工具都靠它，不需要再授权。", "Tab and web page permissions are already included for AI reading, browser automation, and site tools.")}
			</p>
		</div>
	);
}

/** One channel, its key (or endpoint) and model, tested before saving. Calls `onSaved` once saved. */
function ModelStep({ settings, onSaved, footer }: { settings: Settings; onSaved: () => void; footer: (actions: ReactNode) => ReactNode }) {
	const locale = useLocale();
	const t = useBi();
	const [provider, setProvider] = useState(settings.provider);
	const [apiKeys, setApiKeys] = useState(settings.apiKeys);
	const [oauth, setOauth] = useState(settings.oauth);
	const [channelNames, setChannelNames] = useState(settings.channelNames);
	const extraModels = settings.extraModels;
	const [customChannels, setCustomChannels] = useState<CustomChannel[]>(
		settings.customChannels?.length ? settings.customChannels : [createCustomChannel({ id: "custom" }, 1, locale)],
	);
	const [models, setModels] = useState<Record<string, string>>({});
	const [customEndpointModel, setCustomEndpointModel] = useState("");
	const [reply, setReply] = useState<string>();
	const test = useAsyncAction();
	const save = useAsyncAction();

	const effectiveExtraModels =
		provider === VOLCENGINE_PROVIDER && customEndpointModel.trim()
			? {
					...extraModels,
					[VOLCENGINE_PROVIDER]: [
						{ id: customEndpointModel.trim(), vision: true, reasoning: true },
						...(extraModels[VOLCENGINE_PROVIDER] ?? []).filter((m) => m.id !== customEndpointModel.trim()),
					],
				}
			: extraModels;

	const draft: Settings = { ...settings, provider, apiKeys, oauth, channelNames, extraModels: effectiveExtraModels, customChannels };
	const isCustom = isCustomProvider(provider);
	const activeCustom = isCustom ? getCustomChannel(draft, provider) : undefined;
	const oauthInfo = oauthProviderInfo(provider);
	const catalog = listModels(draft, provider);
	const modelId = isCustom
		? (activeCustom?.modelId ?? "")
		: provider === VOLCENGINE_PROVIDER && customEndpointModel.trim()
			? customEndpointModel.trim()
			: (models[provider] ?? startModel(draft, provider));
	const ready = isConfigured(draft, provider) && !!modelId;
	const meta = providerMeta(provider, activeCustom?.name ?? provider, locale);
	const displayName = providerDisplayName(draft, provider, meta.name, locale);
	const allListed = listProviders(draft);
	const builtinIds = providerOrderFor(locale).filter((id) => !isCustomProvider(id) && allListed.some((p) => p.id === id));
	const customIds = customChannels.map((c) => c.id);
	const providers = [...builtinIds, ...customIds];

	const patchActiveCustom = (patch: Partial<CustomChannel>) => {
		setCustomChannels((prev) => prev.map((c) => (c.id === provider ? { ...c, ...patch } : c)));
	};

	// A different channel, key, OAuth session or endpoint invalidates the last test.
	useEffect(() => {
		setReply(undefined);
		test.clearError();
	}, [provider, apiKeys, oauth, customChannels, modelId, customEndpointModel]);

	return (
		<>
			<div className="ob-body">
				<p className="ob-lead">
					{t(
						"AI 对话、网站工具和每日简报都需要一个模型。选一个渠道，一键登录账号或填入 API Key：凭据只保存在本机，请求直接从浏览器发给服务商。",
						"Connect an AI provider with one-click OAuth or your own API key. Keys stay in your browser and requests go straight to the provider.",
					)}
				</p>
				<div className="ob-provs" role="radiogroup" aria-label={t("渠道", "Provider")}>
					{providers.map((id) => {
						const label = providerDisplayName(draft, id, undefined, locale);
						return (
							<button key={id} type="button" role="radio" aria-checked={id === provider} className={`ob-prov${id === provider ? " on" : ""}`} onClick={() => setProvider(id)}>
								<ProviderIcon id={id} name={label} size={22} />
								<span className="ellipsis">{label}</span>
								{isConfigured(draft, id) && <span className="st-dot" title={hasOAuthCredential(draft, id) ? t("已 OAuth 登录", "Signed in via OAuth") : t("已配置", "Configured")} />}
							</button>
						);
					})}
				</div>
				<div className="ob-form">
					{isCustom && activeCustom ? (
						<>
							<label className="ob-field">
								<span>{t("渠道名称", "Channel Name")}</span>
								<input
									className="inp"
									value={activeCustom.name}
									placeholder={t("例如：本地 Ollama / 公司中转站", "e.g. Local Ollama / Team Gateway")}
									onChange={(e) => patchActiveCustom({ name: e.target.value })}
								/>
							</label>
							<label className="ob-field">
								<span>Base URL</span>
								<input
									className="inp mono"
									value={activeCustom.baseUrl}
									placeholder="http://localhost:11434/v1"
									onChange={(e) => patchActiveCustom({ baseUrl: e.target.value.trim() })}
								/>
							</label>
							<label className="ob-field">
								<span>{t("模型 ID", "Model ID")}</span>
								<input
									className="inp mono"
									value={activeCustom.modelId}
									placeholder={locale === "en" ? "llama3.2" : "qwen3:8b"}
									onChange={(e) => patchActiveCustom({ modelId: e.target.value.trim() })}
								/>
							</label>
							<div className="ob-field">
								<span>{t("API Key（本地模型可留空）", "API Key (optional for local models)")}</span>
								<SecretInput value={activeCustom.apiKey} placeholder="sk-…" onChange={(apiKey) => patchActiveCustom({ apiKey })} />
							</div>
						</>
					) : (
						<>
							{isOAuthProvider(provider) && (
								<OAuthLoginBox
									providerId={provider}
									draft={draft}
									compact
									onAuthorized={(result) => {
										if (result.type === "api_key") {
											setApiKeys((prev) => ({ ...prev, [provider]: result.apiKey }));
										} else {
											setOauth((prev) => ({ ...prev, [provider]: result.credential }));
										}
									}}
									onLogout={() => {
										setOauth((prev) => {
											const next = { ...prev };
											delete next[provider];
											return next;
										});
									}}
								/>
							)}
							{!oauthInfo?.oauthOnly && (
								<div className="ob-field">
									<span className="ob-field-head">
										{displayName} API Key
										{meta.keyUrl && (
											<a className="ob-link" href={meta.keyUrl} target="_blank" rel="noreferrer">
												{t("获取 API Key", "Get API Key")}
												<Icon name="ext" size="s" />
											</a>
										)}
									</span>
									<SecretInput value={apiKeys[provider] ?? ""} placeholder={t("粘贴 API Key", "Paste API Key")} onChange={(key) => setApiKeys({ ...apiKeys, [provider]: key })} />
								</div>
							)}
							<label className="ob-field">
								<span>{t("默认模型", "Default Model")}</span>
								<select
									className="inp"
									value={provider === VOLCENGINE_PROVIDER && customEndpointModel.trim() ? "__ep__" : modelId}
									onChange={(e) => {
										if (e.target.value === "__ep__") return;
										setCustomEndpointModel("");
										setModels({ ...models, [provider]: e.target.value });
									}}
								>
									{provider === VOLCENGINE_PROVIDER && customEndpointModel.trim() && (
										<option value="__ep__">{customEndpointModel.trim()} ({t("推理接入点", "Endpoint")})</option>
									)}
									{catalog.map((m) => (
										<option key={m.id} value={m.id}>
											{m.name}
										</option>
									))}
								</select>
							</label>
							{provider === VOLCENGINE_PROVIDER && (
								<label className="ob-field">
									<span>{t("或填写方舟推理接入点 ID（可选）", "Or enter Ark Endpoint ID (optional)")}</span>
									<input
										className="inp mono"
										value={customEndpointModel}
										placeholder={t("ep-2026xxxx-xxxx（留空则使用上方预置模型）", "ep-2026xxxx-xxxx (leave blank for preset above)")}
										onChange={(e) => setCustomEndpointModel(e.target.value.trim())}
									/>
								</label>
							)}
							<label className="ob-field">
								<span>{t("渠道别名（可选）", "Channel Alias (optional)")}</span>
								<input
									className="inp"
									value={channelNames[provider] ?? ""}
									placeholder={meta.name}
									onChange={(e) => {
										const v = e.target.value;
										setChannelNames((prev) => {
											const next = { ...prev };
											if (v) next[provider] = v;
											else delete next[provider];
											return next;
										});
									}}
								/>
							</label>
						</>
					)}
					<div className="ob-test">
						<button type="button" className="btn sm" disabled={!ready || test.busy} onClick={() => test.run(async (signal) => setReply(await pingModel(draft, provider, modelId, signal)))}>
							<Icon name="play" size="s" />
							{test.busy ? t("测试中…", "Testing…") : t("测试连接", "Test Connection")}
						</button>
						<Status action={test} label={t("正在请求模型…", "Contacting model…")} />
						{reply && !test.busy && (
							<span className="ob-ok ellipsis" title={reply}>
								<Icon name="check" size="s" />
								{reply}
							</span>
						)}
					</div>
					{isCustom && (
						<p className="ob-note">
							{t(
								"Ollama 需允许扩展来源：设置环境变量 OLLAMA_ORIGINS=chrome-extension://* 后重启 Ollama。进入设置后还可继续添加多个自定义渠道。",
								"For Ollama, set OLLAMA_ORIGINS=chrome-extension://* and restart Ollama. You can add more custom channels later in Settings.",
							)}
						</p>
					)}
					<Status action={save} label={t("保存中…", "Saving…")} />
				</div>
			</div>
			{footer(
				<button
					type="button"
					className="btn primary"
					disabled={!ready || save.busy}
					title={ready ? undefined : isCustom ? t("先填写 Base URL 和模型 ID", "Enter Base URL and Model ID first") : oauthInfo?.oauthOnly ? t("先完成登录", "Sign in first") : t("先登录账号或填写 API Key", "Sign in or enter an API key first")}
					onClick={() =>
						save.run(async () => {
							await saveSettings({
								provider,
								modelId,
								apiKeys,
								oauth,
								channelNames,
								extraModels: effectiveExtraModels,
								customChannels,
							});
							onSaved();
						})
					}
				>
					{t("保存，下一步", "Save & Continue")}
				</button>,
			)}
		</>
	);
}

function DoneStep({ settings, onAsk }: { settings: Settings; onAsk: (text: string) => void }) {
	const locale = useLocale();
	const t = useBi();
	const history = usePermission("history");
	const bookmarks = usePermission("bookmarks");
	const topSites = usePermission("topSites");
	const granted = PERMISSIONS.filter((p) => ({ history, bookmarks, topSites })[p.id]).map((p) => t(p.label, p.labelEn));
	const connected = isConfigured(settings, settings.provider);
	const model = currentModelId(settings);
	const examples = locale === "en" ? EXAMPLES_EN : EXAMPLES_ZH;
	return (
		<div className="ob-body">
			<div className="ob-summary">
				<div className={`ob-sum${connected ? " on" : ""}`}>
					<Icon name={connected ? "check" : "sparkles"} size="s" />
					<span className="grow">
						{connected
							? `${t("模型：", "Model: ")}${providerDisplayName(settings, settings.provider, undefined, locale)} · ${model}`
							: t("还没有连接模型：AI 对话需要模型，随时可以在「设置 → 模型」里配置", "No AI model connected yet — configure one anytime in Settings → Models")}
					</span>
				</div>
				<div className={`ob-sum${granted.length ? " on" : ""}`}>
					<Icon name={granted.length ? "check" : "shield"} size="s" />
					<span className="grow">
						{granted.length
							? `${t("已开启：", "Enabled: ")}${granted.join(locale === "en" ? ", " : "、")}`
							: t("没有开启可选权限，需要时在「设置 → 隐私与权限」里开启", "Optional permissions not enabled — change anytime in Settings → Privacy")}
					</span>
				</div>
			</div>
			{connected && (
				<div className="ob-sec">
					<h3>{t("试着问问", "Try asking")}</h3>
					<div className="ob-examples">
						{examples.map((text) => (
							<button key={text} type="button" className="ob-example" onClick={() => onAsk(text)}>
								<Icon name="sparkles" size="s" />
								<span className="grow">{text}</span>
								<Icon name="chevr" size="s" />
							</button>
						))}
					</div>
				</div>
			)}
			<div className="ob-sec">
				<h3>{t("小技巧", "Quick Tips")}</h3>
				<ul className="ob-tips">
					<li>
						<kbd>Alt</kbd>+<kbd>K</kbd> {t("在任何网页打开侧边栏，和 AI 聊「这个页面」", "opens the Side Panel on any webpage to chat about the current page")}
					</li>
					<li>{t("网页上选中文字，右键「问 TokenyTab」或保存到笔记", "Highlight any text and right-click to Ask TokenyTab or save to Notes")}</li>
					<li>
						{t("输入框里", "Type")} <kbd>@</kbd> {t("引用网站工具、标签页和笔记，", "to mention site tools, tabs, or notes, and")} <kbd>/</kbd> {t("唤起指令和技能", "to run commands & skills")}
					</li>
				</ul>
			</div>
		</div>
	);
}

export function Onboarding() {
	const { ask, appearance } = useShell();
	const settings = useSettings();
	const locale = useLocale();
	const t = useBi();
	const [open, setOpen] = useState(false);
	const [step, setStep] = useState(-1);
	const [directConnect, setDirectConnect] = useState(false);
	const [pickedStyle, setPickedStyle] = useState<string>(STYLE_PRESETS[0].id);
	useEffect(() => watchOnboarding(setOpen), []);
	useEffect(() => {
		const matched = STYLE_PRESETS.find((p) => p.patch.wallpaper === appearance.wallpaper && p.patch.cardStyle === appearance.cardStyle);
		if (matched) setPickedStyle(matched.id);
	}, [appearance.wallpaper, appearance.cardStyle]);
	if (!open) return null;

	const steps = locale === "en" ? STEPS_EN : STEPS_ZH;
	const switchLang = async (next: Locale) => {
		if (next === locale) return;
		await saveSettings({ language: next });
		await Promise.all([switchNavLocaleIfDefault(next), resetToolsToLocale(next)]);
	};
	const pickStyle = (preset: StylePreset) => {
		setPickedStyle(preset.id);
		void saveAppearance(preset.patch);
	};
	const close = () => {
		setOpen(false);
		void finishOnboarding();
	};
	const footer = (primary: ReactNode) => (
		<footer className="ob-foot">
			{step >= 0 && (
				<button type="button" className="btn ghost" onClick={() => setStep(step === 2 && directConnect ? -1 : step - 1)}>
					{t("上一步", "Back")}
				</button>
			)}
			<span className="grow" />
			{step >= 0 && step < steps.length - 1 && (
				<button type="button" className="btn ghost" onClick={() => setStep(step + 1)}>
					{t("跳过", "Skip")}
				</button>
			)}
			{primary}
		</footer>
	);

	return createPortal(
		<>
			<div className={`modal-backdrop${step === 0 ? " ob-preview-backdrop" : ""}`} />
			<section className="modal ob" role="dialog" aria-modal="true" aria-label={t("欢迎使用 TokenyTab", "Welcome to TokenyTab")}>
				<header className="ob-head">
					<img className="ob-logo" src="/icons/128.png" alt="" />
					<div className="grow">
						<div style={{ display: "flex", alignItems: "center", gap: 10 }}>
							<h2 style={{ margin: 0 }}>{t("欢迎使用 TokenyTab", "Welcome to TokenyTab")}</h2>
							<span className="seg" role="group" aria-label="Language" style={{ marginLeft: "auto" }}>
								<button type="button" className={locale === "en" ? "on" : ""} onClick={() => void switchLang("en")}>
									EN
								</button>
								<button type="button" className={locale === "zh-CN" ? "on" : ""} onClick={() => void switchLang("zh-CN")}>
									中文
								</button>
							</span>
						</div>
						{step >= 0 && !directConnect && <ol className="steps ob-steps">
							{steps.map((label, i) => (
								<li key={label} className={i === step ? "on" : i < step ? "done" : ""}>
									<b>{i < step ? <Icon name="check" size="s" /> : i + 1}</b>
									{label}
								</li>
							))}
						</ol>}
					</div>
					<button type="button" className="ib" title={t("关闭引导（之后可在设置里配置）", "Close setup (configurable anytime in Settings)")} aria-label={t("关闭", "Close")} onClick={close}>
						<Icon name="x" size="l" />
					</button>
				</header>
				{step === -1 && (
					<>
						<QuoteDemo />
						<footer className="ob-foot">
							<button type="button" className="btn ghost" onClick={() => { setDirectConnect(false); setStep(0); }}>
								{t("风格与权限", "Style & permissions")}
							</button>
							<span className="grow" />
							<button type="button" className="btn ghost" onClick={close}>{t("先用新标签页", "Use new tab")}</button>
							<button type="button" className="btn primary" onClick={() => { setDirectConnect(true); setStep(2); }}>
								{t("连接模型", "Connect AI")}
							</button>
						</footer>
					</>
				)}
				{step === 0 && (
					<>
						<StyleStep activeId={pickedStyle} onPick={pickStyle} />
						{footer(
							<button type="button" className="btn primary" onClick={() => setStep(1)}>
								{t("下一步", "Next")}
							</button>,
						)}
					</>
				)}
				{step === 1 && (
					<>
						<PermissionsStep />
						{footer(
							<button type="button" className="btn primary" onClick={() => setStep(2)}>
								{t("下一步", "Next")}
							</button>,
						)}
					</>
				)}
				{step === 2 && <ModelStep settings={settings} onSaved={() => setStep(3)} footer={footer} />}
				{step === 3 && (
					<>
						<DoneStep
							settings={settings}
							onAsk={(text) => {
								close();
								ask(text);
							}}
						/>
						{footer(
							<button type="button" className="btn primary" onClick={close}>
								{t("开始使用", "Get Started")}
							</button>,
						)}
					</>
				)}
			</section>
		</>,
		document.body,
	);
}
