import { useEffect, useRef, useState } from "react";
import { configuredProviders, currentModelId, hasProviderCredentials, listModels } from "../../shared/ai/models";
import { providerDisplayName } from "../../shared/ai/providerMeta";
import { saveSettings } from "../../shared/settings";
import { useBi, useLocale, useSettings } from "../hooks";
import { useShell } from "../shell/context";
import { Icon } from "../shell/Icon";

const MAX_PER_PROVIDER = 40;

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

	const openSettings = () => {
		setOpen(false);
		if (surface === "newtab") go("models");
		else void chrome.tabs.create({});
	};

	const activeModel = hasProviderCredentials(settings, settings.provider) ? currentModelId(settings) : "";
	const activeProviderName = providerDisplayName(settings, settings.provider, undefined, locale);
	const triggerTitle = activeModel
		? t(`切换模型（当前：${activeProviderName} · ${activeModel}）`, `Switch model (${activeProviderName} · ${activeModel})`)
		: t("选择模型", "Select model");

	return (
		<span className="model-anchor" ref={root}>
			<button type="button" className="model" title={triggerTitle} aria-label={triggerTitle} aria-expanded={open} onClick={() => setOpen(!open)}>
				<Icon name="layers" className="model-icon" />
				<span className="ellipsis">{activeModel || t("选择模型", "Select model")}</span>
				<Icon name="chevd" size="s" />
			</button>
			{open && (
				<div className="model-pop" role="listbox">
					<input className="model-q" placeholder={t("筛选模型…", "Filter models…")} value={query} autoFocus onChange={(e) => setQuery(e.target.value)} />
					<div className="model-list">
						{groups.map((g) => (
							<div key={g.id}>
								<div className="dd-sec">{g.name}</div>
								{g.models.length === 0 && <div className="meta model-empty">{t("没有匹配的模型", "No matching models")}</div>}
								{g.models.map((m) => {
									const on = settings.provider === g.id && activeModel === m.id;
									return (
										<button
											type="button"
											key={m.id}
											className={`dd-item model-item${on ? " sel" : ""}`}
											onClick={() => {
												void saveSettings({ provider: g.id, modelId: m.id });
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
								{t("尚未配置模型，请先添加渠道。", "No models configured. Add a provider to get started.")}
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
