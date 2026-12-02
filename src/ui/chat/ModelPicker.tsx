import { useEffect, useRef, useState } from "react";
import { configuredProviders, currentModelId, listModels } from "../../shared/ai/models";
import { providerDisplayName } from "../../shared/ai/providerMeta";
import { saveSettings } from "../../shared/settings";
import { aiChatDisplayName, isAiChatProviderId, listAiChatTargets } from "../../shared/sitetools/aiChat";
import { useBi, useLocale, useSettings } from "../hooks";
import { useShell } from "../shell/context";
import { Icon } from "../shell/Icon";

const MAX_PER_PROVIDER = 40;

/** `.model`: switches between direct Web Chat targets (live DOM streaming, no API key) and configured API models. */
export function ModelPicker() {
	const settings = useSettings();
	const locale = useLocale();
	const t = useBi();
	const { surface, go } = useShell();
	const [open, setOpen] = useState(false);
	const [query, setQuery] = useState("");
	const root = useRef<HTMLSpanElement>(null);

	useEffect(() => {
		if (!open) return;
		const onDown = (e: MouseEvent) => {
			if (!root.current?.contains(e.target as Node)) setOpen(false);
		};
		const onKey = (e: KeyboardEvent) => {
			if (e.key !== "Escape") return;
			e.preventDefault();
			setOpen(false);
		};
		document.addEventListener("mousedown", onDown);
		window.addEventListener("keydown", onKey, true);
		return () => {
			document.removeEventListener("mousedown", onDown);
			window.removeEventListener("keydown", onKey, true);
		};
	}, [open]);

	const q = query.trim().toLowerCase();
	const groups = open
		? configuredProviders(settings).map((p) => ({
				...p,
				models: listModels(settings, p.id)
					.filter((m) => !q || m.id.toLowerCase().includes(q) || m.name.toLowerCase().includes(q))
					.slice(0, MAX_PER_PROVIDER),
			}))
		: [];
	const webChats = open
		? listAiChatTargets(locale).filter(
				(w) =>
					!q ||
					w.id.includes(q) ||
					w.name.toLowerCase().includes(q) ||
					w.nameEn.toLowerCase().includes(q) ||
					w.domain.toLowerCase().includes(q),
			)
		: [];

	const openSettings = () => {
		setOpen(false);
		if (surface === "newtab") go("models");
		else void chrome.tabs.create({});
	};

	const activeWebChat = isAiChatProviderId(settings.webChatTarget) ? settings.webChatTarget : undefined;
	const activeModel = currentModelId(settings);
	const activeProviderName = providerDisplayName(settings, settings.provider, undefined, locale);
	const triggerLabel = activeWebChat
		? `${aiChatDisplayName(activeWebChat, locale)} · ${t("网页", "Web")}`
		: activeModel || t("选择模型", "Select model");
	const triggerTitle = activeWebChat
		? t(
				`当前：${aiChatDisplayName(activeWebChat, locale)} 网页直连（实时流式返回） · 点击切换`,
				`Current: ${aiChatDisplayName(activeWebChat, locale)} Web Direct (live streaming) · Click to switch`,
			)
		: activeModel
			? t(`切换模型（当前：${activeProviderName} · ${activeModel}）`, `Switch model (${activeProviderName} · ${activeModel})`)
			: t("切换模型或选择网页直连对话", "Switch model or select Web Chat Direct");

	return (
		<span className="model-anchor" ref={root}>
			<button type="button" className={`model${activeWebChat ? " is-webchat" : ""}`} title={triggerTitle} onClick={() => setOpen(!open)}>
				{activeWebChat && <Icon name="globe" size="s" />}
				<span className="ellipsis">{triggerLabel}</span>
				<Icon name="chevd" size="s" />
			</button>
			{open && (
				<div className="model-pop" role="listbox">
					<input className="model-q" placeholder={t("筛选模型或网页对话…", "Filter models or web chat…")} value={query} autoFocus onChange={(e) => setQuery(e.target.value)} />
					<div className="model-list">
						{webChats.length > 0 && (
							<div>
								<div className="dd-sec">{t("网页对话直连（实时流式 · 免 Key）", "Web Chat Direct (Live Stream)")}</div>
								{webChats.map((w) => {
									const on = activeWebChat === w.id;
									const label = locale === "en" ? w.nameEn : w.name;
									return (
										<button
											type="button"
											key={w.id}
											className={`dd-item model-item${on ? " sel" : ""}`}
											onClick={() => {
												void saveSettings({ webChatTarget: w.id });
												setOpen(false);
											}}
										>
											<span className="webchat-dot" style={{ background: w.color }}>
												{w.icon}
											</span>
											<span className="grow ellipsis">{label}</span>
											<span className="meta">{w.domain.replace(/^www\./, "")}</span>
											{on && <Icon name="check" size="s" />}
										</button>
									);
								})}
							</div>
						)}
						{groups.map((g) => (
							<div key={g.id}>
								<div className="dd-sec">{g.name}</div>
								{g.models.length === 0 && <div className="meta model-empty">{t("没有匹配的模型", "No matching models")}</div>}
								{g.models.map((m) => {
									const on = !activeWebChat && settings.provider === g.id && activeModel === m.id;
									return (
										<button
											type="button"
											key={m.id}
											className={`dd-item model-item${on ? " sel" : ""}`}
											onClick={() => {
												void saveSettings({ provider: g.id, modelId: m.id, webChatTarget: "" });
												setOpen(false);
											}}
										>
											<span className="grow ellipsis">{m.name || m.id}</span>
											{on && <Icon name="check" size="s" />}
										</button>
									);
								})}
							</div>
						))}
						{groups.length === 0 && (
							<div className="meta model-empty">
								{t("API 渠道尚未配置 Key；可直接选用上方网页直连对话", "No API keys configured yet — pick any Web Chat above or add an API key below")}
							</div>
						)}
					</div>
					<button type="button" className="dd-item model-item" onClick={openSettings}>
						<Icon name="settings" size="s" />
						<span className="grow">{t("模型与渠道设置", "Model & Channel Settings")}</span>
					</button>
				</div>
			)}
		</span>
	);
}
