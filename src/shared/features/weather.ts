// Weather from Open-Meteo (free, no key): resolve the place (shared/features/places.ts), then current conditions +
// 7-day forecast.
import { kvGet, kvSet } from "../db";
import { bi, getLocale, type Locale } from "../i18n";
import { type Place, resolvePlace } from "./places";

export interface WeatherDay {
	date: string;
	code: number;
	max: number;
	min: number;
	rain: number;
}

export interface WeatherHour {
	/** Local time, "YYYY-MM-DDTHH:MM". */
	time: string;
	code: number;
	temp: number;
	rain: number;
}

export interface Weather {
	city: string;
	at: number;
	temp: number;
	feels: number;
	code: number;
	humidity: number;
	wind: number;
	days: WeatherDay[];
	/** Next 24 hours from the current hour; absent in snapshots cached before it was fetched. */
	hours?: WeatherHour[];
}

const CODES: [number[], string, string, string][] = [
	[[0], "晴", "Clear", "☀️"],
	[[1, 2], "多云", "Partly Cloudy", "⛅"],
	[[3], "阴", "Overcast", "☁️"],
	[[45, 48], "雾", "Fog", "🌫️"],
	[[51, 53, 55, 56, 57], "毛毛雨", "Drizzle", "🌦️"],
	[[61, 63, 65, 66, 67, 80, 81, 82], "雨", "Rain", "🌧️"],
	[[71, 73, 75, 77, 85, 86], "雪", "Snow", "🌨️"],
	[[95, 96, 99], "雷雨", "Thunderstorm", "⛈️"],
];

export function describeWeather(code: number, locale: Locale = getLocale()): { text: string; icon: string } {
	const hit = CODES.find(([codes]) => codes.includes(code));
	return hit ? { text: bi(hit[1], hit[2], locale), icon: hit[3] } : { text: "—", icon: "🌡️" };
}

const TTL = 30 * 60_000;

/** A place's identity in the weather cache and the city lists: its name, or its name and coordinates when known. */
export const placeKey = (city: string | Place) => (typeof city === "string" ? city : `${city.name}@${city.lat},${city.lon}`);

/** The forecast for a city name (looked up first) or a place picked from the list. */
export async function getWeather(city: string | Place, options: { force?: boolean; signal?: AbortSignal } = {}): Promise<Weather> {
	const key = `weather:${placeKey(city)}`;
	if (!options.force) {
		const cached = await kvGet<Weather>(key);
		if (cached && Date.now() - cached.at < TTL) return cached;
	}
	const place = typeof city === "string" ? await resolvePlace(city, options.signal) : city;
	const url = new URL("https://api.open-meteo.com/v1/forecast");
	url.search = new URLSearchParams({
		latitude: String(place.lat),
		longitude: String(place.lon),
		current: "temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m",
		daily: "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max",
		hourly: "temperature_2m,weather_code,precipitation_probability",
		timezone: "auto",
		forecast_days: "7",
	}).toString();
	const res = await fetch(url, { signal: options.signal });
	if (!res.ok) throw new Error(`天气请求失败 ${res.status}`);
	const d = (await res.json()) as {
		current: { time: string; temperature_2m: number; apparent_temperature: number; relative_humidity_2m: number; weather_code: number; wind_speed_10m: number };
		daily: { time: string[]; weather_code: number[]; temperature_2m_max: number[]; temperature_2m_min: number[]; precipitation_probability_max: number[] };
		hourly: { time: string[]; temperature_2m: number[]; weather_code: number[]; precipitation_probability: number[] };
	};
	// Hourly series start at local midnight; keep the 24 hours from the current one.
	const hour = d.current.time.slice(0, 13);
	const from = Math.max(0, d.hourly.time.findIndex((t) => t.slice(0, 13) >= hour));
	const weather: Weather = {
		city: place.name,
		at: Date.now(),
		temp: Math.round(d.current.temperature_2m),
		feels: Math.round(d.current.apparent_temperature),
		code: d.current.weather_code,
		humidity: d.current.relative_humidity_2m,
		wind: Math.round(d.current.wind_speed_10m),
		days: d.daily.time.map((date, i) => ({
			date,
			code: d.daily.weather_code[i],
			max: Math.round(d.daily.temperature_2m_max[i]),
			min: Math.round(d.daily.temperature_2m_min[i]),
			rain: d.daily.precipitation_probability_max[i] ?? 0,
		})),
		hours: d.hourly.time.slice(from, from + 24).map((time, k) => ({
			time,
			code: d.hourly.weather_code[from + k],
			temp: Math.round(d.hourly.temperature_2m[from + k]),
			rain: d.hourly.precipitation_probability[from + k] ?? 0,
		})),
	};
	await kvSet(key, weather);
	return weather;
}
