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
import { useAsyncAction, useKv, useSettings } from "../hooks";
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

const weekday = (date: string, i: number) => (i === 0 ? "今天" : i === 1 ? "明天" : new Date(`${date}T00:00`).toLocaleDateString("zh-CN", { weekday: "short" }));

/** A city of the card: the home city from 设置 (a name, looked up), or a place picked from the list (exact coordinates). */
type City = string | Place;

interface CityList {
	/** Cities added besides the home city, in the order they were added (names saved by older versions still work). */
	cities: City[];
	/** placeKey of the city shown; the home city when unset or removed. */
	active?: string;
}

const label = (c: City) => (typeof c === "string" ? c : c.name);
const KIND_TAG: Record<PlaceHit["kind"], string | undefined> = { city: undefined, district: "区县", scenic: "景区", abroad: undefined };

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
			aria-label="天气城市"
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
				<b className="grow">{query.trim() ? "选择要添加的地点" : "城市"}</b>
				<button type="button" className="ib sm" title="关闭" aria-label="关闭" onClick={onClose}>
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
									{KIND_TAG[h.kind] && <span className="wx-panel-tag">{KIND_TAG[h.kind]}</span>}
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
										{key === homeKey && <span className="wx-panel-tag">常驻</span>}
										{key === cityKey && <Check className="i s" />}
									</button>
									{key !== homeKey && (
										<button type="button" className="ib sm" title={`移除「${label(c)}」`} aria-label={`移除「${label(c)}」`} onClick={() => onRemove(c)}>
											<X className="i s" />
										</button>
									)}
								</div>
							);
						})}
				{query.trim() && !hits.length && !error && <div className="wx-panel-empty">列表里没有「{query.trim()}」，按回车联网查找</div>}
			</div>
			<form className="wx-panel-add" onSubmit={(e) => void submit(e)}>
				<input ref={inputRef} value={query} maxLength={30} placeholder="搜索城市、区县或景区，如：厦门" onChange={(e) => setQuery(e.target.value)} disabled={busy} />
				<button type="submit" disabled={busy || !query.trim()}>
					{busy ? "查找中…" : "添加"}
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
	const [list, setList] = useKv<CityList>(KV.weatherCities, { cities: [] });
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
		setList((l) => ({ cities: l.cities.filter((x) => placeKey(x) !== key), active: l.active === key ? undefined : l.active }));
	};
	/** A picked place is kept with its coordinates, so 朝阳 (北京) and 朝阳 (辽宁) stay apart. */
	const add = (place: Place) => {
		const saved: Place = { name: place.name, adm: place.adm, lat: place.lat, lon: place.lon };
		const key = placeKey(saved);
		setList((l) => ({ cities: l.cities.some((c) => placeKey(c) === key) ? l.cities : [...l.cities, saved], active: key }));
		setPanel(false);
	};

	/** Right-click: switch city or open the list. */
	const cityMenu = (e: MouseEvent) =>
		addMenuSection(e, {
			title: "天气城市",
			items: [
				...(cities.length > 1 ? [{ label: "切换", icon: <MapPin />, choices: cities.map((c) => ({ label: label(c), on: placeKey(c) === cityKey, run: () => pick(c) })) }] : []),
				{ label: "添加或管理城市…", icon: <MapPin />, run: () => setPanel(true) },
			],
		});

	const days = weather?.days ?? [];
	const [today, tomorrow] = days;
	// Now is now on the clock: a forecast cached before sunset still turns to night.
	const night = isNight();
	const scene = weather ? sceneOf(weather.code, night) : undefined;
	// Rebuilt only when the sky changes: the palette reads computed styles and the layer remounts its animations.
	const backdrop = useMemo(() => scene && sceneBackdrop(scene), [scene?.id]);
	const alert = tomorrow && tomorrow.rain >= 50 ? `明天${describeWeather(tomorrow.code).text}，记得带伞` : today && today.rain >= 50 ? `今天降水概率 ${today.rain}%，记得带伞` : "";
	const lo = Math.min(...days.map((d) => d.min));
	const span = Math.max(...days.map((d) => d.max)) - lo || 1;
	const panelEl = panel && <CityPanel cities={cities} city={city} onPick={pick} onRemove={remove} onAdd={add} onClose={() => setPanel(false)} />;

	return (
		<CardFrame
			icon="sun"
			tone="yellow"
			bare
			backdrop={backdrop}
			title={weather ? `${weather.city}天气` : "天气"}
			actions={
				<>
					<IconButton icon={MapPin} label="城市：切换、添加" onClick={() => setPanel(true)} />
					<IconButton icon={RotateCw} label="刷新" disabled={action.busy} onClick={() => load(true)} />
				</>
			}
		>
			<Status action={weather ? { ...action, busy: false } : action} label={`正在获取${label(city)}天气…`} />
			{weather && (
				<div ref={boxRef} className={`wx ${mode}`} onContextMenu={cityMenu}>
					<div className="wx-now" title={`${weather.city} · 体感 ${weather.feels}° · 湿度 ${weather.humidity}% · 风速 ${weather.wind} km/h`}>
						<span className="wx-deg">{weather.temp}°</span>
						<span className="wx-cond">
							<b>
								<SkyIcon code={weather.code} night={night} />
								{describeWeather(weather.code).text}
							</b>
							<span className="wx-lohi">
								{today && `${today.min}° ~ ${today.max}° · `}
								<button type="button" className="wx-city" title="切换或添加城市" onClick={() => setPanel(true)}>
									{label(city)}
									<ChevronDown className="i" />
								</button>
								{cities.length > 1 && (
									<span className="wx-dots">
										{cities.map((c) => (
											<button key={placeKey(c)} type="button" className={placeKey(c) === cityKey ? "on" : ""} title={label(c)} aria-label={`切换到${label(c)}`} onClick={() => pick(c)} />
										))}
									</span>
								)}
							</span>
						</span>
						<span className="wx-extra">
							<span title="体感温度">
								<Thermometer className="i" />
								体感 {weather.feels}°
							</span>
							<span title="相对湿度">
								<Droplets className="i" />
								{weather.humidity}%
							</span>
							<span title="风速">
								<Wind className="i" />
								{weather.wind} km/h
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
								<div key={h.time} className="wx-h" title={`${h.time.slice(11, 16)} ${describeWeather(h.code).text} ${h.temp}° · 降水 ${h.rain}%`}>
									<span className="wx-wd">{i === 0 ? "现在" : `${Number(h.time.slice(11, 13))}时`}</span>
									<SkyIcon code={h.code} night={isNight(h.time)} />
									<b>{h.temp}°</b>
								</div>
							))}
						</div>
					)}

					{mode === "roomy" ? (
						<div className="wx-week">
							{days.map((d, i) => (
								<div key={d.date} className="wx-row" title={`${describeWeather(d.code).text} ${d.min}° ~ ${d.max}° · 降水 ${d.rain}%`}>
									<span className="wx-row-day">{weekday(d.date, i)}</span>
									<SkyIcon code={d.code} />
									<span className="wx-row-rain">{d.rain >= 30 ? `${d.rain}%` : ""}</span>
									<span className="wx-row-min">{d.min}°</span>
									<span className="wx-range">
										<span style={{ left: `${((d.min - lo) / span) * 100}%`, right: `${100 - ((d.max - lo) / span) * 100}%` }} />
									</span>
									<b className="wx-row-max">{d.max}°</b>
								</div>
							))}
						</div>
					) : (
						<div className="wx-days">
							{days.slice(1).map((d, i) => (
								<div key={d.date} className="wx-day" title={`${describeWeather(d.code).text} ${d.min}° ~ ${d.max}° · 降水 ${d.rain}%`}>
									<span className="wx-wd">{weekday(d.date, i + 1)}</span>
									<SkyIcon code={d.code} />
									<b className="wx-max">{d.max}°</b>
									<span className="wx-min">{d.min}°</span>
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
