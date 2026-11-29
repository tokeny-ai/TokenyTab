// 首次使用引导: after a fresh install (the service worker sets the flag and opens a new tab) the new tab walks the user
// through the optional browser permissions, connecting one model channel, and what to try first. Closing it at any step
// ends it for good; everything stays changeable in 设置.
import { type ReactNode, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { pingModel } from "../../shared/ai/complete";
import { CUSTOM_PROVIDER, listModels, listProviders } from "../../shared/ai/models";
import { PROVIDER_ORDER, providerMeta } from "../../shared/ai/providerMeta";
import { finishOnboarding, type Settings, saveSettings, watchOnboarding } from "../../shared/settings";
import { Status } from "../cards/CardFrame";
import { useAsyncAction, usePermission, useSettings } from "../hooks";
import { useShell } from "../shell/context";
import { Icon, type IconName } from "../shell/Icon";
import { isConfigured, ProviderIcon, SecretInput } from "../views/SettingsView";
import "./onboarding.css";

type Permission = "history" | "bookmarks" | "topSites";

const PERMISSIONS: { id: Permission; icon: IconName; label: string; hint: string }[] = [
	{ id: "history", icon: "history", label: "浏览历史", hint: "「工作现场」推荐接着打开的网站；输入框联想看过的网页；AI 帮你找回浏览过的内容" },
	{ id: "bookmarks", icon: "bookmark", label: "书签", hint: "在对话里搜索和引用书签" },
	{ id: "topSites", icon: "trend", label: "最常访问", hint: "导航里的「最常访问」分组，列出你最常打开的网站" },
];

const STEPS = ["浏览器权限", "连接模型", "开始使用"];

const EXAMPLES = ["帮我把打开的标签页按主题分组", "今天有什么值得看的科技新闻？", "写一份本周工作周报模板，生成 Markdown 文件"];

/** The model a channel starts with: the current default when it is that channel, else the suggested one. */
function startModel(settings: Settings, provider: string): string {
	const models = listModels(settings, provider);
	if (provider === settings.provider && models.some((m) => m.id === settings.modelId)) return settings.modelId;
	const suggested = providerMeta(provider).model;
	return models.find((m) => m.id === suggested)?.id ?? models[0]?.id ?? "";
}

function PermissionItem({ id, icon, label, hint }: (typeof PERMISSIONS)[number]) {
	const granted = usePermission(id);
	return (
		<div className={`ob-perm${granted ? " on" : ""}`}>
			<span className="ob-perm-ico">
				<Icon name={icon} size="s" />
			</span>
			<div className="grow">
				<div className="ob-perm-t">{label}</div>
				<div className="meta">{hint}</div>
			</div>
			<button
				type="button"
				role="switch"
				aria-checked={!!granted}
				aria-label={label}
				className={`switch${granted ? " on" : ""}`}
				disabled={granted === undefined}
				onClick={() => void (granted ? chrome.permissions.remove({ permissions: [id] }) : chrome.permissions.request({ permissions: [id] }))}
			/>
		</div>
	);
}

function PermissionsStep() {
	const history = usePermission("history");
	const bookmarks = usePermission("bookmarks");
	const topSites = usePermission("topSites");
	const missing = PERMISSIONS.filter((p) => ({ history, bookmarks, topSites })[p.id] === false).map((p) => p.id);
	return (
		<div className="ob-body">
			<p className="ob-lead">数据都保存在这台电脑上。下面三项按需开启，之后可以在「设置 → 隐私与权限」里随时关闭。</p>
			<div className="ob-perms">
				{PERMISSIONS.map((p) => (
					<PermissionItem key={p.id} {...p} />
				))}
			</div>
			<div className="ob-row">
				{missing.length > 0 ? (
					// One Chrome prompt for everything still off; must run straight from the click.
					<button type="button" className="btn sm" onClick={() => void chrome.permissions.request({ permissions: missing })}>
						<Icon name="check" size="s" />
						全部开启
					</button>
				) : (
					<span className="ob-ok">
						<Icon name="check" size="s" />
						已全部开启
					</span>
				)}
			</div>
			<p className="ob-note">
				<Icon name="shield" size="s" />
				安装时已获得标签页和网页访问权限：AI 在网页上读取、操作，以及网站工具都靠它，不需要再授权。
			</p>
		</div>
	);
}

/** One channel, its key (or endpoint) and model, tested before saving. Calls `onSaved` once saved. */
function ModelStep({ settings, onSaved, footer }: { settings: Settings; onSaved: () => void; footer: (actions: ReactNode) => ReactNode }) {
	const [provider, setProvider] = useState(settings.provider);
	const [apiKeys, setApiKeys] = useState(settings.apiKeys);
	const [custom, setCustom] = useState(settings.custom);
	const [models, setModels] = useState<Record<string, string>>({});
	const [reply, setReply] = useState<string>();
	const test = useAsyncAction();
	const save = useAsyncAction();
	const draft: Settings = { ...settings, provider, apiKeys, custom };
	const isCustom = provider === CUSTOM_PROVIDER;
	const catalog = listModels(draft, provider);
	const modelId = isCustom ? custom.modelId : (models[provider] ?? startModel(settings, provider));
	const ready = isConfigured(draft, provider) && !!modelId;
	const meta = providerMeta(provider);
	const providers = PROVIDER_ORDER.filter((id) => listProviders(draft).some((p) => p.id === id));

	// A different channel, key or endpoint invalidates the last test.
	useEffect(() => {
		setReply(undefined);
		test.clearError();
	}, [provider, apiKeys, custom, modelId]);

	return (
		<>
			<div className="ob-body">
				<p className="ob-lead">AI 对话、网站工具和每日简报都需要一个模型。选一个渠道，填入它的 API Key：密钥只保存在本机，请求直接从浏览器发给服务商。</p>
				<div className="ob-provs" role="radiogroup" aria-label="渠道">
					{providers.map((id) => (
						<button key={id} type="button" role="radio" aria-checked={id === provider} className={`ob-prov${id === provider ? " on" : ""}`} onClick={() => setProvider(id)}>
							<ProviderIcon id={id} size={22} />
							<span className="ellipsis">{providerMeta(id).name}</span>
							{id !== CUSTOM_PROVIDER && apiKeys[id] && <span className="st-dot" title="已填写 API Key" />}
						</button>
					))}
				</div>
				<div className="ob-form">
					{isCustom ? (
						<>
							<label className="ob-field">
								<span>Base URL</span>
								<input className="inp mono" value={custom.baseUrl} placeholder="http://localhost:11434/v1" onChange={(e) => setCustom({ ...custom, baseUrl: e.target.value.trim() })} />
							</label>
							<label className="ob-field">
								<span>模型 ID</span>
								<input className="inp mono" value={custom.modelId} placeholder="qwen3:8b" onChange={(e) => setCustom({ ...custom, modelId: e.target.value.trim() })} />
							</label>
							<div className="ob-field">
								<span>API Key（本地模型可留空）</span>
								<SecretInput value={custom.apiKey} placeholder="sk-…" onChange={(apiKey) => setCustom({ ...custom, apiKey })} />
							</div>
						</>
					) : (
						<>
							<div className="ob-field">
								<span className="ob-field-head">
									{meta.name} API Key
									{meta.keyUrl && (
										<a className="ob-link" href={meta.keyUrl} target="_blank" rel="noreferrer">
											获取 API Key
											<Icon name="ext" size="s" />
										</a>
									)}
								</span>
								<SecretInput value={apiKeys[provider] ?? ""} placeholder="粘贴 API Key" onChange={(key) => setApiKeys({ ...apiKeys, [provider]: key })} />
							</div>
							<label className="ob-field">
								<span>默认模型</span>
								<select className="inp" value={modelId} onChange={(e) => setModels({ ...models, [provider]: e.target.value })}>
									{catalog.map((m) => (
										<option key={m.id} value={m.id}>
											{m.name}
										</option>
									))}
								</select>
							</label>
						</>
					)}
					<div className="ob-test">
						<button type="button" className="btn sm" disabled={!ready || test.busy} onClick={() => test.run(async (signal) => setReply(await pingModel(draft, provider, modelId, signal)))}>
							<Icon name="play" size="s" />
							{test.busy ? "测试中…" : "测试连接"}
						</button>
						<Status action={test} label="正在请求模型…" />
						{reply && !test.busy && (
							<span className="ob-ok ellipsis" title={reply}>
								<Icon name="check" size="s" />
								{reply}
							</span>
						)}
					</div>
					{isCustom && <p className="ob-note">Ollama 需允许扩展来源：设置环境变量 OLLAMA_ORIGINS=chrome-extension://* 后重启 Ollama。</p>}
					<Status action={save} label="保存中…" />
				</div>
			</div>
			{footer(
				<button
					type="button"
					className="btn primary"
					disabled={!ready || save.busy}
					title={ready ? undefined : isCustom ? "先填写 Base URL 和模型 ID" : "先填写 API Key"}
					onClick={() =>
						save.run(async () => {
							await saveSettings(isCustom ? { provider, apiKeys, custom } : { provider, modelId, apiKeys, custom });
							onSaved();
						})
					}
				>
					保存，下一步
				</button>,
			)}
		</>
	);
}

function DoneStep({ settings, onAsk }: { settings: Settings; onAsk: (text: string) => void }) {
	const history = usePermission("history");
	const bookmarks = usePermission("bookmarks");
	const topSites = usePermission("topSites");
	const granted = PERMISSIONS.filter((p) => ({ history, bookmarks, topSites })[p.id]).map((p) => p.label);
	const connected = isConfigured(settings, settings.provider);
	const model = settings.provider === CUSTOM_PROVIDER ? settings.custom.modelId : settings.modelId;
	return (
		<div className="ob-body">
			<div className="ob-summary">
				<div className={`ob-sum${connected ? " on" : ""}`}>
					<Icon name={connected ? "check" : "sparkles"} size="s" />
					<span className="grow">{connected ? `模型：${providerMeta(settings.provider).name} · ${model}` : "还没有连接模型：AI 对话需要模型，随时可以在「设置 → 模型」里配置"}</span>
				</div>
				<div className={`ob-sum${granted.length ? " on" : ""}`}>
					<Icon name={granted.length ? "check" : "shield"} size="s" />
					<span className="grow">{granted.length ? `已开启：${granted.join("、")}` : "没有开启可选权限，需要时在「设置 → 隐私与权限」里开启"}</span>
				</div>
			</div>
			{connected && (
				<div className="ob-sec">
					<h3>试着问问</h3>
					<div className="ob-examples">
						{EXAMPLES.map((text) => (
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
				<h3>小技巧</h3>
				<ul className="ob-tips">
					<li>
						<kbd>Alt</kbd>+<kbd>K</kbd> 在任何网页打开侧边栏，和 AI 聊「这个页面」
					</li>
					<li>网页上选中文字，右键「问 TokenyTab」或保存到笔记</li>
					<li>
						输入框里 <kbd>@</kbd> 引用网站工具、标签页和笔记，<kbd>/</kbd> 唤起指令和技能
					</li>
				</ul>
			</div>
		</div>
	);
}

export function Onboarding() {
	const { ask } = useShell();
	const settings = useSettings();
	const [open, setOpen] = useState(false);
	const [step, setStep] = useState(0);
	useEffect(() => watchOnboarding(setOpen), []);
	if (!open) return null;

	const close = () => {
		setOpen(false);
		void finishOnboarding();
	};
	const footer = (primary: ReactNode) => (
		<footer className="ob-foot">
			{step > 0 && (
				<button type="button" className="btn ghost" onClick={() => setStep(step - 1)}>
					上一步
				</button>
			)}
			<span className="grow" />
			{step < STEPS.length - 1 && (
				<button type="button" className="btn ghost" onClick={() => setStep(step + 1)}>
					跳过
				</button>
			)}
			{primary}
		</footer>
	);

	return createPortal(
		<>
			<div className="modal-backdrop" />
			<section className="modal ob" role="dialog" aria-modal="true" aria-label="欢迎使用 TokenyTab">
				<header className="ob-head">
					<img className="ob-logo" src="/icons/128.png" alt="" />
					<div className="grow">
						<h2>欢迎使用 TokenyTab</h2>
						<ol className="steps ob-steps">
							{STEPS.map((label, i) => (
								<li key={label} className={i === step ? "on" : i < step ? "done" : ""}>
									<b>{i < step ? <Icon name="check" size="s" /> : i + 1}</b>
									{label}
								</li>
							))}
						</ol>
					</div>
					<button type="button" className="ib" title="关闭引导（之后可在设置里配置）" aria-label="关闭" onClick={close}>
						<Icon name="x" size="l" />
					</button>
				</header>
				{step === 0 && (
					<>
						<PermissionsStep />
						{footer(
							<button type="button" className="btn primary" onClick={() => setStep(1)}>
								下一步
							</button>,
						)}
					</>
				)}
				{step === 1 && <ModelStep settings={settings} onSaved={() => setStep(2)} footer={footer} />}
				{step === 2 && (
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
								开始使用
							</button>,
						)}
					</>
				)}
			</section>
		</>,
		document.body,
	);
}
