import { useBi } from "../hooks";
import { useShell } from "../shell/context";
import { Icon, type IconName } from "../shell/Icon";
import { KnowledgeView } from "./KnowledgeView";
import { SettingsView } from "./SettingsView";
import { WorkspacesView } from "./WorkspacesView";
import "../overlays/panels.css";

type PanelView = "models" | "settings" | "knowledge" | "workspaces";

/** In tab order; the topbar's gear opens 设置. */
const PANELS: Record<PanelView, { title: string; titleEn: string; icon: IconName }> = {
	settings: { title: "设置", titleEn: "Settings", icon: "settings" },
	models: { title: "模型", titleEn: "Models", icon: "sparkles" },
	knowledge: { title: "知识库", titleEn: "Knowledge", icon: "book" },
	workspaces: { title: "工作区", titleEn: "Workspaces", icon: "briefcase" },
};

/** Centre sheet hosting 设置 / 知识库 / 工作区; a segmented switch in the header moves between them. */
export function PanelSheet({ view }: { view: PanelView }) {
	const { go } = useShell();
	const t = useBi();
	return (
		<>
			<div className="backdrop" onClick={() => go("home")} />
			<section className={`sheet v-panel is-${view}`} role="dialog" aria-label={t(PANELS[view].title, PANELS[view].titleEn)}>
				<div className="pn-top">
					<div className="seg pn-tabs" role="tablist">
						{(Object.keys(PANELS) as PanelView[]).map((v) => (
							<button key={v} type="button" role="tab" aria-selected={v === view} className={v === view ? "on" : ""} onClick={() => go(v)}>
								<Icon name={PANELS[v].icon} size="s" />
								{t(PANELS[v].title, PANELS[v].titleEn)}
							</button>
						))}
					</div>
					<span className="grow" />
					<button type="button" className="ib" title={t("关闭", "Close")} aria-label={t("关闭", "Close")} onClick={() => go("home")}>
						<Icon name="x" size="l" />
					</button>
				</div>
				{view === "models" || view === "settings" ? (
					<div className="pn-body-flush">
						<SettingsView section={view} />
					</div>
				) : (
					<div className="sheet-body">
						{view === "knowledge" && <KnowledgeView />}
						{view === "workspaces" && <WorkspacesView />}
					</div>
				)}
			</section>
		</>
	);
}
