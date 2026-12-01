import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from "react";
import { ACCENTS, type Appearance, cacheCustomWallpaperPreview, DEFAULT_APPEARANCE, measureLuma, saveAppearance, WALLPAPERS, type Wallpaper, WEATHER_SCENE_OPTIONS, wallpaperLook } from "../../shared/appearance";
import { useLiveSceneId } from "../components/WeatherScene";
import { kvGet, kvSet } from "../../shared/db";
import { loadNav, type NavSite, siteColor, siteLetter } from "../../shared/nav";
import { toolsForUrl } from "../../shared/sitetools/store";
import { useBi, useLocale, useStoreQuery } from "../hooks";
import { SiteIcon } from "../nav/SiteIcon";
import { useShell } from "../shell/context";
import { Icon, type IconName } from "../shell/Icon";
import { CUSTOM_WALLPAPER_KEY } from "../shell/ShellProvider";
import "./panels.css";

type Patch = Partial<Appearance>;

/** Segmented choice (`.choice`): one button per option, the current one `.on`. */
function Choice<T extends string | number>({ value, options, onChange }: { value: T; options: [T, string][]; onChange: (v: T) => void }) {
	return (
		<div className="choice">
			{options.map(([v, label]) => (
				<button key={String(v)} type="button" className={v === value ? "on" : ""} onClick={() => onChange(v)}>
					{label}
				</button>
			))}
		</div>
	);
}

function Switch({ on, onChange, label }: { on: boolean; onChange: (on: boolean) => void; label: string }) {
	return <button type="button" role="switch" aria-checked={on} aria-label={label} className={`switch${on ? " on" : ""}`} onClick={() => onChange(!on)} />;
}

function Range({ value, min, max, step, output, onChange }: { value: number; min: number; max: number; step: number; output: string; onChange: (v: number) => void }) {
	return (
		<div className="ap-range">
			<input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
			<output>{output}</output>
		</div>
	);
}

function Row({ label, children }: { label: string; children: ReactNode }) {
	return (
		<div className="ap-row">
			<span>{label}</span>
			{children}
		</div>
	);
}

/** A labelled group of rows on one bordered card. */
function Section({ icon, title, children }: { icon: IconName; title: string; children: ReactNode }) {
	return (
		<section className="ap-sec">
			<h3>
				<Icon name={icon} size="s" />
				{title}
			</h3>
			<div className="ap-card">{children}</div>
		</section>
	);
}

function useObjectUrl(blob: Blob | undefined): string | undefined {
	const [url, setUrl] = useState<string>();
	useEffect(() => {
		if (!blob) return setUrl(undefined);
		const u = URL.createObjectURL(blob);
		setUrl(u);
		return () => URL.revokeObjectURL(u);
	}, [blob]);
	return url;
}

/** The first few navigation sites, to preview the icon style on the user's own sites. */
function IconPreview() {
	const { siteTools } = useShell();
	const t = useBi();
	const sites = useStoreQuery(["kv"], async () => (await loadNav()).flatMap((g) => g.sites).slice(0, 4), [] as NavSite[]);
	return (
		<div className="icon-preview">
			{sites.length === 0 && <span className="empty-preview">{t("在首页添加网站后，这里会预览图标样式", "Add sites on Home to preview icon styles here")}</span>}
			{sites.map((s) => {
				const brand = toolsForUrl(siteTools, s.url)[0];
				return (
					<span key={s.id} className="site">
						<SiteIcon key={s.url} url={s.url} color={brand?.color ?? siteColor(s.url)} letter={brand?.icon ?? siteLetter(s.title, s.url)} />
						<span className="site-name">{s.title}</span>
					</span>
				);
			})}
		</div>
	);
}

const GLASS_PRESETS = [
	{ id: "clear", label: "清透", labelEn: "Clear", opacity: 15, blur: 24 },
	{ id: "balanced", label: "标准", labelEn: "Balanced", opacity: 45, blur: 24 },
	{ id: "frosted", label: "雾面", labelEn: "Frosted", opacity: 75, blur: 36 },
] as const;

/** 外观: every control writes through `saveAppearance`; the shell applies the stored value to the page live. */
export function AppearanceDrawer() {
	const { appearance, go, toast } = useShell();
	const locale = useLocale();
	const t = useBi();
	const en = locale === "en";
	// Local copy so ranges and choices respond instantly; storage round-trips update the shell.
	const [ap, setAp] = useState(appearance);
	useEffect(() => setAp(appearance), [appearance]);
	const queue = useRef<Promise<unknown>>(Promise.resolve());
	const fileInput = useRef<HTMLInputElement>(null);
	const customBlob = useStoreQuery(["kv"], () => kvGet<Blob>(CUSTOM_WALLPAPER_KEY), undefined);
	const customUrl = useObjectUrl(customBlob);
	// The 实时天气 thumbnail shows the current sky; repaint when it changes.
	useLiveSceneId();

	const set = (patch: Patch) => {
		setAp((a) => ({ ...a, ...patch }));
		// Serialize writes: saveAppearance reads then writes, so overlapping calls could drop a patch.
		queue.current = queue.current.then(() => saveAppearance(patch)).catch((err: Error) => toast(t(`保存外观失败：${err.message}`, `Failed to save appearance: ${err.message}`)));
	};

	/** An explicit theme that fights the wallpaper's tone goes back to 自动, so the theme follows the wallpaper. */
	const themeFor = (dark: boolean) => (ap.theme === "auto" || (ap.theme === "dark") === dark ? ap.theme : "auto");

	const pickWallpaper = (w: Wallpaper) =>
		set({
			wallpaper: w.id,
			dailyWallpaper: false,
			theme: w.image || w.live ? themeFor(wallpaperLook(w, ap.weatherScene).dark) : ap.theme,
			// Image wallpapers read better with glass cards.
			cardStyle: w.id !== "none" && w.id !== "glow" && ap.cardStyle === "solid" ? "glass" : ap.cardStyle,
		});

	const pickWeatherScene = (weatherScene: string) => {
		const wp = WALLPAPERS.find((w) => w.live);
		set({
			wallpaper: "weather",
			dailyWallpaper: false,
			weatherScene,
			theme: wp ? themeFor(wallpaperLook(wp, weatherScene).dark) : ap.theme,
		});
	};

	const upload = async (file: File | undefined) => {
		if (!file) return;
		if (!file.type.startsWith("image/")) return toast(t("请选择图片文件", "Please choose an image file"));
		const [luma] = await Promise.all([measureLuma(file).catch(() => 1), cacheCustomWallpaperPreview(file)]);
		await kvSet(CUSTOM_WALLPAPER_KEY, file);
		set({
			wallpaper: "custom",
			dailyWallpaper: false,
			theme: themeFor(luma < 0.5),
			cardStyle: ap.cardStyle === "solid" ? "glass" : ap.cardStyle,
			wallpaperDim: Math.max(ap.wallpaperDim, 20),
		});
	};

	const reset = () => {
		// 首页显示 switches belong to 定制首页 and are kept.
		const { showGreeting, showNav, showPinned } = ap;
		set({ ...DEFAULT_APPEARANCE, showGreeting, showNav, showPinned });
	};

	return (
		<aside className="drawer v-appearance">
			<div className="drawer-head">
				<span className="drawer-ico">
					<Icon name="sliders" />
				</span>
				<h2 className="grow">{t("外观", "Appearance")}</h2>
				<button type="button" className="btn ghost sm" onClick={reset}>
					{t("恢复默认", "Reset")}
				</button>
				<button type="button" className="btn primary sm" onClick={() => go("home")}>
					{t("完成", "Done")}
				</button>
			</div>
			<div className="drawer-body">
				<Section icon="sun" title={t("主题", "Theme")}>
					<Row label={t("模式", "Mode")}>
						<Choice
							value={ap.theme}
							options={[
								["auto", t("自动", "Auto")],
								["light", t("浅色", "Light")],
								["dark", t("深色", "Dark")],
							]}
							onChange={(theme) => set({ theme })}
						/>
					</Row>
					{ap.theme === "auto" && (
						<div className="ap-hint">
							{t("跟随壁纸明暗：深色壁纸自动用深色主题；柔光、纯色背景跟随系统。", "Follows wallpaper brightness; soft/solid backgrounds follow your OS theme.")}
						</div>
					)}
					<Row label={t("强调色", "Accent")}>
						<div className="accents">
							{ACCENTS.map((a) => (
								<button
									key={a.value}
									type="button"
									title={en ? a.nameEn : a.name}
									aria-label={en ? a.nameEn : a.name}
									className={ap.accent === a.value ? "on" : ""}
									style={{ "--c": a.value } as CSSProperties}
									onClick={() => set({ accent: a.value })}
								/>
							))}
						</div>
					</Row>
					<Row label={t("字号", "Font size")}>
						<Choice
							value={ap.fontSize}
							options={[
								[13, t("小", "S")],
								[14, t("标准", "M")],
								[15, t("大", "L")],
							]}
							onChange={(fontSize) => set({ fontSize })}
						/>
					</Row>
				</Section>

				<Section icon="layout" title={t("布局", "Layout")}>
					<Row label={t("内容宽度", "Content width")}>
						<Choice
							value={ap.width}
							options={[
								[1040, t("窄", "Narrow")],
								[1280, t("标准", "Normal")],
								[1520, t("宽", "Wide")],
								[0, t("全宽", "Full")],
							]}
							onChange={(width) => set({ width })}
						/>
					</Row>
					<Row label={t("自定义", "Custom")}>
						<Range value={ap.width || 1920} min={960} max={1920} step={20} output={ap.width ? `${ap.width}px` : t("全宽", "Full")} onChange={(width) => set({ width })} />
					</Row>
					<Row label={t("自动缩放", "Auto-scale")}>
						<Switch label={t("自动缩放", "Auto-scale")} on={ap.autoScale} onChange={(autoScale) => set({ autoScale })} />
					</Row>
					<div className="ap-hint">{t("窗口较小（如笔记本）时整体等比缩小，避免拥挤；大屏保持原始大小。", "Scales down cleanly on smaller laptop screens while keeping 100% on large displays.")}</div>
					<Row label={t("输入框宽度", "Composer width")}>
						<Choice
							value={ap.composerWidth}
							options={[
								[720, t("紧凑", "Compact")],
								[880, t("标准", "Normal")],
								[1040, t("宽", "Wide")],
							]}
							onChange={(composerWidth) => set({ composerWidth })}
						/>
					</Row>
					<Row label={t("小组件列数", "Card columns")}>
						<Choice
							value={ap.widgetCols}
							options={[
								[3, "3"],
								[4, "4"],
								[5, "5"],
								[6, "6"],
							]}
							onChange={(widgetCols) => set({ widgetCols })}
						/>
					</Row>
					<Row label={t("导航行数", "Nav rows")}>
						<Choice
							value={ap.navRows}
							options={[
								["auto", t("自动", "Auto")],
								[1, t("1 行", "1")],
								[2, t("2 行", "2")],
								[3, t("3 行", "3")],
							]}
							onChange={(navRows) => set({ navRows })}
						/>
					</Row>
				</Section>

				<Section icon="image" title={t("壁纸", "Wallpaper")}>
					<div className="wps">
						{WALLPAPERS.map((w) => {
							const look = wallpaperLook(w, ap.weatherScene);
							return (
								<button
									key={w.id}
									type="button"
									className={`wp${look.dark ? "" : " light"}${!ap.dailyWallpaper && ap.wallpaper === w.id ? " on" : ""}`}
									title={w.live ? t("跟随你所在城市的实时天气：晴、云、雨、雪、夜空会动起来", "Animated sky synced with your city's live weather") : undefined}
									// "glow" needs the page colour under the accent haze.
									style={{ "--p": look.css === "none" ? "var(--bg)" : w.id === "glow" ? `${look.css}, var(--bg)` : look.css } as CSSProperties}
									onClick={() => pickWallpaper(w)}
								>
									<span>{en ? (w.nameEn ?? w.name) : w.name}</span>
								</button>
							);
						})}
						{customUrl && (
							<button
								type="button"
								className={`wp custom${!ap.dailyWallpaper && ap.wallpaper === "custom" ? " on" : ""}`}
								style={{ "--p": `url("${customUrl}")` } as CSSProperties}
								onClick={() => set({ wallpaper: "custom", dailyWallpaper: false })}
							>
								<span>{t("自定义", "Custom")}</span>
							</button>
						)}
						<button type="button" className="wp upload" title={customUrl ? t("更换图片", "Change image") : t("上传图片", "Upload image")} onClick={() => fileInput.current?.click()}>
							<Icon name="plus" />
						</button>
					</div>
					<input
						ref={fileInput}
						type="file"
						accept="image/*"
						hidden
						onChange={(e) => {
							void upload(e.target.files?.[0]);
							e.target.value = "";
						}}
					/>
					{!ap.dailyWallpaper && ap.wallpaper === "weather" && (
						<div className="ap-wx-scenes">
							<span className="ap-wx-label">{t("天气场景", "Weather Scene")}</span>
							<div className="wx-scene-pills">
								{WEATHER_SCENE_OPTIONS.map((opt) => (
									<button
										key={opt.id}
										type="button"
										className={ap.weatherScene === opt.id ? "on" : ""}
										onClick={() => pickWeatherScene(opt.id)}
									>
										{en ? opt.nameEn : opt.name}
									</button>
								))}
							</div>
						</div>
					)}
					<Row label={t("模糊", "Blur")}>
						<Range value={ap.wallpaperBlur} min={0} max={30} step={1} output={`${ap.wallpaperBlur}px`} onChange={(wallpaperBlur) => set({ wallpaperBlur })} />
					</Row>
					<Row label={t("遮罩", "Dim")}>
						<Range value={ap.wallpaperDim} min={0} max={80} step={5} output={`${ap.wallpaperDim}%`} onChange={(wallpaperDim) => set({ wallpaperDim })} />
					</Row>
					<Row label={t("每天自动换一张", "Rotate daily")}>
						<Switch label={t("每天自动换一张", "Rotate daily")} on={ap.dailyWallpaper} onChange={(dailyWallpaper) => set({ dailyWallpaper })} />
					</Row>
				</Section>

				<Section icon="blocks" title={t("卡片", "Cards")}>
					<Row label={t("风格", "Style")}>
						<Choice
							value={ap.cardStyle}
							options={[
								["solid", t("实色", "Solid")],
								["glass", t("毛玻璃", "Glass")],
								["outline", t("线框", "Outline")],
							]}
							onChange={(cardStyle) => set({ cardStyle })}
						/>
					</Row>
					{ap.cardStyle === "glass" && (
						<>
							<Row label={t("玻璃质感", "Glass preset")}>
								<Choice
									value={GLASS_PRESETS.find((p) => p.opacity === ap.glassOpacity && p.blur === ap.glassBlur)?.id ?? ""}
									options={GLASS_PRESETS.map((p) => [p.id, en ? p.labelEn : p.label])}
									onChange={(id) => {
										const p = GLASS_PRESETS.find((x) => x.id === id);
										if (p) set({ glassOpacity: p.opacity, glassBlur: p.blur });
									}}
								/>
							</Row>
							<Row label={t("不透明度", "Opacity")}>
								<Range value={ap.glassOpacity} min={5} max={90} step={5} output={`${ap.glassOpacity}%`} onChange={(glassOpacity) => set({ glassOpacity })} />
							</Row>
							<Row label={t("模糊度", "Blur")}>
								<Range value={ap.glassBlur} min={0} max={48} step={2} output={`${ap.glassBlur}px`} onChange={(glassBlur) => set({ glassBlur })} />
							</Row>
						</>
					)}
					<Row label={t("圆角", "Corner radius")}>
						<Range value={ap.radius} min={6} max={28} step={1} output={`${ap.radius}px`} onChange={(radius) => set({ radius })} />
					</Row>
				</Section>

				<Section icon="globe" title={t("网站图标", "Site Icons")}>
					<IconPreview />
					<Row label={t("形状", "Shape")}>
						<Choice
							value={ap.iconShape}
							options={[
								["squircle", t("圆角", "Squircle")],
								["circle", t("圆形", "Circle")],
								["square", t("方形", "Square")],
							]}
							onChange={(iconShape) => set({ iconShape })}
						/>
					</Row>
					<Row label={t("填充", "Fill")}>
						<Choice
							value={ap.iconFill}
							options={[
								["color", t("彩色", "Color")],
								["soft", t("浅色", "Soft")],
								["mono", t("单色", "Mono")],
								["glass", t("玻璃", "Glass")],
							]}
							onChange={(iconFill) => set({ iconFill })}
						/>
					</Row>
					<Row label={t("大小", "Size")}>
						<Choice
							value={ap.iconSize}
							options={[
								[38, t("小", "S")],
								[46, t("中", "M")],
								[56, t("大", "L")],
							]}
							onChange={(iconSize) => set({ iconSize })}
						/>
					</Row>
					<Row label={t("每行个数", "Per row")}>
						<Choice
							value={ap.navCols}
							options={[
								[6, "6"],
								[8, "8"],
								[10, "10"],
								[12, "12"],
							]}
							onChange={(navCols) => set({ navCols })}
						/>
					</Row>
					<Row label={t("显示名称", "Show labels")}>
						<Switch label={t("显示名称", "Show labels")} on={ap.showLabels} onChange={(showLabels) => set({ showLabels })} />
					</Row>
				</Section>

				<Section icon="trend" title={t("图表", "Charts")}>
					<Row label={t("样式", "Style")}>
						<Choice
							value={ap.chart}
							options={[
								["line", t("折线", "Line")],
								["area", t("面积", "Area")],
								["bar", t("柱状", "Bar")],
								["none", t("不显示", "Off")],
							]}
							onChange={(chart) => set({ chart })}
						/>
					</Row>
					<Row label={t("涨跌颜色", "Trend colors")}>
						<Choice
							value={ap.upDown}
							options={[
								["cn", t("红涨绿跌", "Red up")],
								["intl", t("绿涨红跌", "Green up")],
							]}
							onChange={(upDown) => set({ upDown })}
						/>
					</Row>
				</Section>

				<Section icon="sparkles" title={t("动效", "Motion")}>
					<Row label={t("减少动画", "Reduce motion")}>
						<Switch label={t("减少动画", "Reduce motion")} on={ap.reduceMotion} onChange={(reduceMotion) => set({ reduceMotion })} />
					</Row>
				</Section>
			</div>
		</aside>
	);
}
