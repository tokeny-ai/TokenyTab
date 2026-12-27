import { CalendarDays, ListChecks, MapPin } from "lucide-react";
import { useEffect, useLayoutEffect, useState } from "react";
import { getAll } from "../../shared/db";
import { describeWeather, getWeather, type Weather } from "../../shared/features/weather";
import { today } from "../../shared/settings";
import type { Task } from "../../shared/types";
import { useBi, useLocale, useSettings, useStoreQuery } from "../hooks";
import { useWeatherCity } from "../useWeatherCity";

const WEEKDAYS_ZH = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
const WEATHER_REFRESH_MS = 30 * 60_000;

function useMinuteClock(): number {
	const [now, setNow] = useState(Date.now);
	useEffect(() => {
		const timer = setInterval(() => setNow(Date.now()), 60_000);
		return () => clearInterval(timer);
	}, []);
	return now;
}

function salutation(hour: number, en: boolean): string {
	if (en) {
		if (hour >= 5 && hour < 12) return "Good morning";
		if (hour >= 12 && hour < 18) return "Good afternoon";
		return "Good evening";
	}
	if (hour >= 5 && hour < 12) return "早上好";
	if (hour >= 12 && hour < 18) return "下午好";
	return "晚上好";
}

function taskSummary(tasks: Task[], en: boolean): string {
	const day = today();
	const open = tasks.filter((t) => !t.done);
	const planned = open.filter((t) => t.plannedFor === day);
	const base = planned.length ? planned : open;
	const urgent = base.filter((t) => t.priority === 1).length;
	if (en) {
		const extra = urgent ? `, ${urgent} priority` : "";
		if (planned.length) return `${planned.length} planned today${extra}`;
		if (open.length) return `${open.length} open tasks${extra}`;
		return "All tasks clear";
	}
	const extra = urgent ? `，${urgent} 件重要紧急` : "";
	if (planned.length) return `今天计划 ${planned.length} 件事${extra}`;
	if (open.length) return `${open.length} 件待办${extra}`;
	return "今天没有待办";
}

/** `.hello`: time-of-day greeting, then date · today's tasks · weather. Clicking toggles 简洁模式. */
export function Greeting({ onLayout, minimal, onToggleMinimal }: { onLayout: () => void; minimal?: boolean; onToggleMinimal?: () => void }) {
	const settings = useSettings();
	const locale = useLocale();
	const t = useBi();
	const en = locale === "en";
	const tasks = useStoreQuery(["tasks"], () => getAll("tasks"), [] as Task[]);
	const now = useMinuteClock();
	const [weather, setWeather] = useState<Weather>();
	const { city, cityKey, temp, loaded } = useWeatherCity(settings.city.trim());
	const weatherSlot = Math.floor(now / WEATHER_REFRESH_MS);

	useEffect(() => {
		if (!loaded || !city) {
			setWeather(undefined);
			return;
		}
		setWeather((prev) => prev?.city === (typeof city === "string" ? city : city.name) ? prev : undefined);
		const controller = new AbortController();
		getWeather(city, { signal: controller.signal }).then(
			(w) => !controller.signal.aborted && setWeather(w),
			() => !controller.signal.aborted && setWeather(undefined),
		);
		return () => controller.abort();
	}, [cityKey, loaded, weatherSlot]);

	const date = new Date(now);
	const name = settings.userName.trim();
	const title = `${salutation(date.getHours(), en)}${name ? (en ? `, ${name}` : `，${name}`) : ""}`;
	const dateText = en
		? date.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })
		: `${date.getMonth() + 1}月${date.getDate()}日 ${WEEKDAYS_ZH[date.getDay()]}`;
	const summary = tasks.some((task) => !task.done) ? taskSummary(tasks, en) : "";
	const forecast = weather ? `${weather.city} ${temp(weather.temp)}° ${describeWeather(weather.code, locale).text}` : "";

	useLayoutEffect(onLayout, [title, dateText, summary, forecast]);

	return (
		<div
			className="hello"
			role="button"
			tabIndex={0}
			aria-pressed={!!minimal}
			title={minimal ? t("点击退出简洁模式", "Click to exit minimal mode") : t("点击切换简洁模式", "Click to toggle minimal mode")}
			onClick={onToggleMinimal}
			onKeyDown={(e) => {
				if (e.key === "Enter" || e.key === " ") {
					e.preventDefault();
					onToggleMinimal?.();
				}
			}}
		>
			<h1>{title}</h1>
			<p>
				<span><CalendarDays className="i s" aria-hidden />{dateText}</span>
				{summary && <span><ListChecks className="i s" aria-hidden />{summary}</span>}
				{forecast && <span><MapPin className="i s" aria-hidden />{forecast}</span>}
			</p>
		</div>
	);
}
