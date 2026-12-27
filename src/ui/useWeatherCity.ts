import type { Place } from "../shared/features/places";
import { KV } from "../shared/features/planner";
import { placeKey } from "../shared/features/weather";
import { useKv } from "./hooks";

export type City = string | Place;

interface CityList {
	cities: City[];
	active?: string;
	unit?: "C" | "F";
}

/** The greeting follows the card selection without changing the default city in Settings. */
export function useWeatherCity(home: string) {
	const [list, setList, loaded] = useKv<CityList>(KV.weatherCities, { cities: [] });
	const cities = [home, ...list.cities.filter((c) => placeKey(c) !== home)];
	const city = cities.find((c) => placeKey(c) === list.active) ?? home;
	const unit = list.unit ?? "C";
	const temp = (c: number) => unit === "F" ? Math.round((c * 9) / 5 + 32) : c;
	return { city, cityKey: placeKey(city), cities, unit, temp, setList, loaded };
}
