// 天气: no header — the card is its content, on its own sky that follows the weather (sun, clouds, rain, snow, stars at
// night; shared/features/weatherScene.ts). The temperature and the condition are the hero; where it is, 体感, 湿度 and
// wind stay quiet. The forecast is a calm strip of equal columns. Line icons replace emoji, which render at uneven
// weights. A 背景色 the user picks replaces the sky. Besides the home city (设置) the card keeps more cities: the city
// name opens the list (switch, add, remove), the dots and the right-click menu switch directly.
import { Check, ChevronDown, Cloud, CloudDrizzle, CloudFog, CloudLightning, CloudMoon, CloudRain, CloudSnow, CloudSun, Droplets, type LucideIcon, MapPin, Moon, Plus, RotateCw, Sun, Thermometer, Umbrella, Wind, X } from "lucide-react";
import { type FormEvent, type MouseEvent, useEffect, useMemo, useRef, useState } from "react";
import { type Place, type PlaceHit, resolvePlace, searchPlaces } from "../../shared/features/places";
import { KV } from "../../shared/features/planner";
import { describeWeather, getWeather, placeKey, type Weather } from "../../shared/features/weather";
import { isNight, type Sky, sceneOf, skyOf } from "../../shared/features/weatherScene";
import { sceneBackdrop } from "../components/WeatherScene";
import { useAsyncAction, useBi, useKv, useLocale, useSettings } from "../hooks";
import { addMenuSection } from "../shell/ContextMenu";
import { CardFrame, IconButton, Status } from "./CardFrame";
import { useBodyHeight } from "./parts";
import "./weather.css";

const ICONS: Record<Sky, [day: LucideIcon, night: LucideIcon]> = {
	clear: [Sun, Moon],
	partly: [CloudSun, CloudMoon],
	cloudy: [Cloud, Cloud],
	fog: [CloudFog, CloudFog],
	drizzle: [CloudDrizzle, CloudDrizzle],
	rain: [CloudRain, CloudRain],
	snow: [CloudSnow, CloudSnow],
	storm: [CloudLightning, CloudLightning],
};

/** Colour class for a condition: `--sky` drives the icon and the mark's tint. */
const skyClass = (code: number, night: boolean) => {
	const sky = skyOf(code);
	return `sky-${sky}${night && (sky === "clear" || sky === "partly") ? " night" : ""}`;
};

function SkyIcon({ code, night = false }: { code: number; night?: boolean }) {
	const Glyph = ICONS[skyOf(code)][night ? 1 : 0];
	return <Glyph className={`sky ${skyClass(code, night)}`} strokeWidth={1.75} aria-hidden />;
}

const weekday = (date: string, i: number, locale: "zh-CN" | "en") => {
	if (locale === "en") return i === 0 ? "Today" : i === 1 ? "Tmrw" : new Date(`${date}T00:00`).toLocaleDateString("en-US", { weekday: "short" });
	return i === 0 ? "今天" : i === 1 ? "明天" : new Date(`${date}T00:00`).toLocaleDateString("zh-CN", { weekday: "short" });
};

/** A city of the card: the home city from 设置 (a name, looked up), or a place picked from the list (exact coordinates). */
type City = string | Place;

interface CityList {
	/** Cities added besides the home city, in the order they were added (names saved by older versions still work). */
	cities: City[];
	/** placeKey of the city shown; the home city when unset or removed. */
	active?: string;
	/** Temperature unit override ("C" | "F"). */
	unit?: "C" | "F";
}

const label = (c: City) => (typeof c === "string" ? c : c.name);
const toDispTemp = (c: number, unit: "C" | "F") => (unit === "F" ? Math.round((c * 9) / 5 + 32) : c);
const toDispWind = (kmh: number, unit: "C" | "F") => (unit === "F" ? `${Math.round(kmh * 0.621371)} mph` : `${kmh} km/h`);

/**
 * The city list: switch, remove (not the home city, which lives in 设置), add. Typing searches the bundled place list
 * (cities, districts, counties, scenic spots, cities abroad) as you type; Enter takes the first match, and a name the
 * list does not know is looked up online.
 */
function CityPanel({
	cities,
	city,
	onPick,
	onRemove,
	onAdd,
	onClose,
}: {
	cities: City[];
	city: City;
	onPick: (city: City) => void;
	onRemove: (city: City) => void;
	onAdd: (place: Place) => void;
	onClose: () => void;
}) {
	const t = useBi();
	const kindTag: Record<PlaceHit["kind"], string | undefined> = {
		city: undefined,
		district: t("区县", "District"),
		scenic: t("景区", "Landmark"),
		abroad: undefined,
	};
	const [query, setQuery] = useState("");
	const [hits, setHits] = useState<PlaceHit[]>([]);
	const [cursor, setCursor] = useState(0);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string>();
	const inputRef = useRef<HTMLInputElement>(null);
	useEffect(() => inputRef.current?.focus({ preventScroll: true }), []);

	useEffect(() => {
		let live = true;
		setError(undefined);
		setCursor(0);
		if (!query.trim()) return setHits([]);
		searchPlaces(query, 6).then(
			(found) => live && setHits(found),
			(err: Error) => live && setError(err.message),
		);
		return () => {
			live = false;
		};
	}, [query]);

	const submit = async (e: FormEvent) => {
		e.preventDefault();
		const q = query.trim();
		if (!q || busy) return;
		if (hits[cursor]) return onAdd(hits[cursor]);
		setBusy(true);
		try {
			onAdd(await resolvePlace(q));
		} catch (err) {
			setError((err as Error).message);
			setBusy(false);
		}
	};

	const homeKey = placeKey(cities[0]);
	const cityKey = placeKey(city);
	return (
		<div
			className="wx-panel"
			data-nodrag
			data-keys
			role="dialog"
			aria-label={t("天气城市", "Weather cities")}
			onKeyDown={(e) => {
				if (e.key === "Escape") {
					e.stopPropagation();
					if (query) setQuery("");
					else onClose();
				} else if ((e.key === "ArrowDown" || e.key === "ArrowUp") && hits.length) {
					e.preventDefault();
					setCursor((i) => (i + (e.key === "ArrowDown" ? 1 : hits.length - 1)) % hits.length);
				}
			}}
		>
			<div className="wx-panel-head">
				<MapPin className="i s" />
				<b className="grow">{query.trim() ? t("选择要添加的地点", "Select a location") : t("城市", "Cities")}</b>
				<button type="button" className="ib sm" title={t("关闭", "Close")} aria-label={t("关闭", "Close")} onClick={onClose}>
					<X className="i s" />
				</button>
			</div>
			<div className="wx-panel-list">
				{query.trim()
					? hits.map((h, i) => (
							<div key={placeKey(h)} className={`wx-panel-row${i === cursor ? " on" : ""}`} onMouseEnter={() => setCursor(i)}>
								<button type="button" className="wx-panel-pick" onClick={() => onAdd(h)}>
									<span className="ellipsis">
										{h.name}
										{h.adm && <small>{h.adm}</small>}
									</span>
									{kindTag[h.kind] && <span className="wx-panel-tag">{kindTag[h.kind]}</span>}
									<Plus className="i s" />
								</button>
							</div>
						))
					: cities.map((c) => {
							const key = placeKey(c);
							return (
								<div key={key} className={`wx-panel-row${key === cityKey ? " on" : ""}`}>
									<button type="button" className="wx-panel-pick" onClick={() => onPick(c)}>
										<span className="ellipsis">
											{label(c)}
											{typeof c !== "string" && c.adm && <small>{c.adm}</small>}
										</span>
										{key === homeKey && <span className="wx-panel-tag">{t("常驻", "Home")}</span>}
										{key === cityKey && <Check className="i s" />}
									</button>
									{key !== homeKey && (
										<button type="button" className="ib sm" title={t(`移除「${label(c)}」`, `Remove ${label(c)}`)} aria-label={t(`移除「${label(c)}」`, `Remove ${label(c)}`)} onClick={() => onRemove(c)}>
											<X className="i s" />
										</button>
									)}
								</div>
							);
						})}
				{query.trim() && !hits.length && !error && <div className="wx-panel-empty">{t(`列表里没有「${query.trim()}」，按回车联网查找`, `No local match for "${query.trim()}". Press Enter to search online.`)}</div>}
			</div>
			<form className="wx-panel-add" onSubmit={(e) => void submit(e)}>
				<input ref={inputRef} value={query} maxLength={30} placeholder={t("搜索城市、区县或景区，如：厦门", "Search city worldwide, e.g. London")} onChange={(e) => setQuery(e.target.value)} disabled={busy} />
				<button type="submit" disabled={busy || !query.trim()}>
					{busy ? t("查找中…", "Finding…") : t("添加", "Add")}
				</button>
			</form>
			{error && <div className="wx-panel-err">{error}</div>}
		</div>
	);
}

/**
 * Three densities from the tile body height: short (导航 row: now on the left, days on the right), normal (now above a
 * days strip) and roomy (tall tiles, 放大, chat: hourly strip plus the 7-day list with temperature ranges).
 */
export function WeatherCard() {
	const { city: home } = useSettings();
	const locale = useLocale();
	const t = useBi();
	const [list, setList] = useKv<CityList>(KV.weatherCities, { cities: [] });
	const unit: "C" | "F" = list.unit ?? "C";
	const temp = (c: number) => toDispTemp(c, unit);
	const cities: City[] = [home, ...list.cities.filter((c) => placeKey(c) !== home)];
	const city = cities.find((c) => placeKey(c) === list.active) ?? home;
	const cityKey = placeKey(city);
	const [panel, setPanel] = useState(false);
	const [weather, setWeather] = useState<Weather>();
	const action = useAsyncAction();
	const [boxRef, height] = useBodyHeight();
	const mode = height >= 300 ? "roomy" : height < 150 ? "short" : "normal";
	const load = (force: boolean) => action.run(async (signal) => setWeather(await getWeather(city, { force, signal })));

	useEffect(() => {
		setWeather(undefined);
		void load(false);
	}, [cityKey]);

	const pick = (c: City) => {
		setList((l) => ({ ...l, active: placeKey(c) }));
		setPanel(false);
	};
	const remove = (c: City) => {
		const key = placeKey(c);
		setList((l) => ({ ...l, cities: l.cities.filter((x) => placeKey(x) !== key), active: l.active === key ? undefined : l.active }));
	};
	/** A picked place is kept with its coordinates, so 朝阳 (北京) and 朝阳 (辽宁) stay apart. */
	const add = (place: Place) => {
		const saved: Place = { name: place.name, adm: place.adm, lat: place.lat, lon: place.lon };
		const key = placeKey(saved);
		setList((l) => ({ ...l, cities: l.cities.some((c) => placeKey(c) === key) ? l.cities : [...l.cities, saved], active: key }));
		setPanel(false);
	};
	const toggleUnit = () => setList((l) => ({ ...l, unit: (l.unit ?? "C") === "C" ? "F" : "C" }));

	/** Right-click: switch city, unit, or open the list. */
	const cityMenu = (e: MouseEvent) =>
		addMenuSection(e, {
			title: t("天气城市", "Weather"),
			items: [
				...(cities.length > 1 ? [{ label: t("切换", "Switch city"), icon: <MapPin />, choices: cities.map((c) => ({ label: label(c), on: placeKey(c) === cityKey, run: () => pick(c) })) }] : []),
				{ label: t("添加或管理城市…", "Manage cities…"), icon: <MapPin />, run: () => setPanel(true) },
				{ label: unit === "C" ? t("切换为华氏度 (°F)", "Switch to °F") : t("切换为摄氏度 (°C)", "Switch to °C"), icon: <Thermometer />, run: toggleUnit },
			],
		});

	const days = weather?.days ?? [];
	const [today, tomorrow] = days;
	// Now is now on the clock: a forecast cached before sunset still turns to night.
	const night = isNight();
	const scene = weather ? sceneOf(weather.code, night) : undefined;
	// Rebuilt only when the sky changes: the palette reads computed styles and the layer remounts its animations.
	const backdrop = useMemo(() => scene && sceneBackdrop(scene), [scene?.id]);
	const alert =
		tomorrow && tomorrow.rain >= 50
			? t(`明天${describeWeather(tomorrow.code, locale).text}，记得带伞`, `${describeWeather(tomorrow.code, locale).text} tomorrow — bring an umbrella`)
			: today && today.rain >= 50
				? t(`今天降水概率 ${today.rain}%，记得带伞`, `${today.rain}% chance of rain today`)
				: "";
	const lo = Math.min(...days.map((d) => d.min));
	const span = Math.max(...days.map((d) => d.max)) - lo || 1;
	const panelEl = panel && <CityPanel cities={cities} city={city} onPick={pick} onRemove={remove} onAdd={add} onClose={() => setPanel(false)} />;

	return (
		<CardFrame
			icon="sun"
			tone="yellow"
			bare
			backdrop={backdrop}
			title={weather ? t(`${weather.city}天气`, `${weather.city} Weather`) : t("天气", "Weather")}
			actions={
				<>
					<IconButton icon={Thermometer} label={unit === "C" ? t("切换 °F", "Switch to °F") : t("切换 °C", "Switch to °C")} onClick={toggleUnit} />
					<IconButton icon={MapPin} label={t("城市：切换、添加", "Cities: switch or add")} onClick={() => setPanel(true)} />
					<IconButton icon={RotateCw} label={t("刷新", "Refresh")} disabled={action.busy} onClick={() => load(true)} />
				</>
			}
		>
			<Status action={weather ? { ...action, busy: false } : action} label={t(`正在获取${label(city)}天气…`, `Loading weather for ${label(city)}…`)} />
			{weather && (
				<div ref={boxRef} className={`wx ${mode}`} onContextMenu={cityMenu}>
					<div className="wx-now" title={`${weather.city} · ${t("体感", "Feels like")} ${temp(weather.feels)}°${unit} · ${t("湿度", "Humidity")} ${weather.humidity}% · ${t("风速", "Wind")} ${toDispWind(weather.wind, unit)}`}>
						<span className="wx-deg">{temp(weather.temp)}°</span>
						<span className="wx-cond">
							<b>
								<SkyIcon code={weather.code} night={night} />
								{describeWeather(weather.code, locale).text}
							</b>
							<span className="wx-lohi">
								{today && `${temp(today.min)}° ~ ${temp(today.max)}° · `}
								<button type="button" className="wx-city" title={t("切换或添加城市", "Switch or add city")} onClick={() => setPanel(true)}>
									{label(city)}
									<ChevronDown className="i" />
								</button>
								{cities.length > 1 && (
									<span className="wx-dots">
										{cities.map((c) => (
											<button key={placeKey(c)} type="button" className={placeKey(c) === cityKey ? "on" : ""} title={label(c)} aria-label={t(`切换到${label(c)}`, `Switch to ${label(c)}`)} onClick={() => pick(c)} />
										))}
									</span>
								)}
							</span>
						</span>
						<span className="wx-extra">
							<span title={t("体感温度", "Feels like")}>
								<Thermometer className="i" />
								{t("体感", "Feels")} {temp(weather.feels)}°
							</span>
							<span title={t("相对湿度", "Humidity")}>
								<Droplets className="i" />
								{weather.humidity}%
							</span>
							<span title={t("风速", "Wind speed")}>
								<Wind className="i" />
								{toDispWind(weather.wind, unit)}
							</span>
						</span>
					</div>
					{alert && (
						<div className="wx-alert">
							<Umbrella className="i s" />
							{alert}
						</div>
					)}

					{mode === "roomy" && weather.hours && weather.hours.length > 0 && (
						<div className="wx-hours">
							{weather.hours.map((h, i) => (
								<div key={h.time} className="wx-h" title={`${h.time.slice(11, 16)} ${describeWeather(h.code, locale).text} ${temp(h.temp)}° · ${t("降水", "Rain")} ${h.rain}%`}>
									<span className="wx-wd">{i === 0 ? t("现在", "Now") : t(`${Number(h.time.slice(11, 13))}时`, `${Number(h.time.slice(11, 13))}:00`)}</span>
									<SkyIcon code={h.code} night={isNight(h.time)} />
									<b>{temp(h.temp)}°</b>
								</div>
							))}
						</div>
					)}

					{mode === "roomy" ? (
						<div className="wx-week">
							{days.map((d, i) => (
								<div key={d.date} className="wx-row" title={`${describeWeather(d.code, locale).text} ${temp(d.min)}° ~ ${temp(d.max)}° · ${t("降水", "Rain")} ${d.rain}%`}>
									<span className="wx-row-day">{weekday(d.date, i, locale)}</span>
									<SkyIcon code={d.code} />
									<span className="wx-row-rain">{d.rain >= 30 ? `${d.rain}%` : ""}</span>
									<span className="wx-row-min">{temp(d.min)}°</span>
									<span className="wx-range">
										<span style={{ left: `${((d.min - lo) / span) * 100}%`, right: `${100 - ((d.max - lo) / span) * 100}%` }} />
									</span>
									<b className="wx-row-max">{temp(d.max)}°</b>
								</div>
							))}
						</div>
					) : (
						<div className="wx-days">
							{days.slice(1).map((d, i) => (
								<div key={d.date} className="wx-day" title={`${describeWeather(d.code, locale).text} ${temp(d.min)}° ~ ${temp(d.max)}° · ${t("降水", "Rain")} ${d.rain}%`}>
									<span className="wx-wd">{weekday(d.date, i + 1, locale)}</span>
									<SkyIcon code={d.code} />
									<b className="wx-max">{temp(d.max)}°</b>
									<span className="wx-min">{temp(d.min)}°</span>
								</div>
							))}
						</div>
					)}
				</div>
			)}
			{panelEl}
		</CardFrame>
	);
}
