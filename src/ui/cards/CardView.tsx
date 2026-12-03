import { type ReactNode, useMemo } from "react";
import type { CardSpec } from "../../shared/cards";
import { CardHost, type CardVariant } from "./CardFrame";
import { FileCard } from "./file";
import { DailyImageCard, GamesCard, HotCard, MoyuCard, PoemCard } from "./fun";
import { BriefCard, FocusCard, NotesCard, ResumeCard, ReviewCard, TabsCard, TasksCard, WorkspacesCard } from "./live";
import { WeatherCard } from "./weather";
import {
	ChecklistCard,
	ChoicesCard,
	HistoryCard,
	GenCard,
	ImageCard,
	LinksCard,
	LocalFilesCard,
	MarkdownCard,
	PagesCard,
	StatsCard,
	TableCard,
	WebCard,
} from "./snapshot";
import { TabPlanCard } from "./tabplan";
import { AmountCard, CalculatorCard, IncenseCard, UnitConvertCard } from "./tools";
import { CalendarCard, CountdownDaysCard, HabitsCard, MemoCard, WorldClockCard } from "./planner";
import { ChartCard, EntityCard, MediaCard, ProsConsCard, TimelineCard } from "./rich";
import { SitesCard } from "./sites";
import { SiteToolCard } from "./siteTool";
import { WidgetCard } from "./widgets";

function CardBody({ card }: { card: CardSpec }) {
	switch (card.kind) {
		case "resume":
			return <ResumeCard />;
		case "tasks":
			return <TasksCard scope={card.scope} ids={card.ids} />;
		case "brief":
			return <BriefCard />;
		case "review":
			return <ReviewCard />;
		case "focus":
			return <FocusCard />;
		case "weather":
			return <WeatherCard />;
		case "widget":
			return <WidgetCard id={card.id} />;
		case "tabs":
			return <TabsCard tabIds={card.tabIds} title={card.title} />;
		case "workspaces":
			return <WorkspacesCard ids={card.ids} />;
		case "notes":
			return <NotesCard ids={card.ids} query={card.query} title={card.title} />;
		case "web":
			return <WebCard card={card} />;
		case "image":
			return <ImageCard card={card} />;
		case "gen":
			return <GenCard card={card} />;
		case "tab-plan":
			return <TabPlanCard card={card} />;
		case "history":
			return <HistoryCard card={card} />;
		case "pages":
			return <PagesCard card={card} />;
		case "local-files":
			return <LocalFilesCard card={card} />;
		case "file":
			return <FileCard card={card} />;
		case "links":
			return <LinksCard card={card} />;
		case "table":
			return <TableCard card={card} />;
		case "stats":
			return <StatsCard card={card} />;
		case "checklist":
			return <ChecklistCard card={card} />;
		case "choices":
			return <ChoicesCard card={card} />;
		case "markdown":
			return <MarkdownCard card={card} />;
		case "media":
			return <MediaCard card={card} />;
		case "entity":
			return <EntityCard card={card} />;
		case "chart":
			return <ChartCard card={card} />;
		case "timeline":
			return <TimelineCard card={card} />;
		case "proscons":
			return <ProsConsCard card={card} />;
		case "hot":
			return <HotCard source={card.source} />;
		case "daily-image":
			return <DailyImageCard />;
		case "games":
			return <GamesCard />;
		case "poem":
			return <PoemCard />;
		case "moyu":
			return <MoyuCard />;
		case "memo":
			return <MemoCard />;
		case "sites":
			return <SitesCard list={card.list} />;
		case "calendar":
			return <CalendarCard />;
		case "countdown-days":
			return <CountdownDaysCard />;
		case "world-clock":
			return <WorldClockCard />;
		case "habits":
			return <HabitsCard />;
		case "calculator":
			return <CalculatorCard />;
		case "unit-convert":
			return <UnitConvertCard />;
		case "rmb-upper":
			return <AmountCard />;
		case "incense":
			return <IncenseCard />;
		case "site-tool":
			return <SiteToolCard card={card} />;
	}
}

/**
 * Render any CardSpec. "tile": the `.w-head`/`.w-body`/`.w-foot` content of a board tile (BoardGrid supplies
 * the `.w` box, `tileActions`, and `tinted` when the user coloured the tile). "chat": a complete `.card` with quote and
 * pin-to-home actions.
 */
export function CardView({ card, variant, tileActions, tinted }: { card: CardSpec; variant: CardVariant; tileActions?: ReactNode; tinted?: boolean }) {
	const host = useMemo(() => ({ card, variant, tileActions, tinted }), [card, variant, tileActions, tinted]);
	return (
		<CardHost.Provider value={host}>
			<CardBody card={card} />
		</CardHost.Provider>
	);
}
