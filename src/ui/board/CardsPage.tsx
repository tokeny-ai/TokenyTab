import { listBoard, resetBoardLayout } from "../../shared/cards";
import type { BoardItem } from "../../shared/types";
import { useBi, useStoreQuery } from "../hooks";
import { useShell } from "../shell/context";
import { Icon } from "../shell/Icon";
import { BoardGrid } from "./BoardGrid";
import "./board.css";

/** 卡片 page: every board card that is not pinned to the 导航 page. */
export function CardsPage() {
	const { go } = useShell();
	const t = useBi();
	const board = useStoreQuery(["board"], listBoard, [] as BoardItem[]);
	const count = board.filter((i) => !i.pinned).length;
	return (
		<div className="home">
			<section className="section" id="today">
				<div className="sec-head">
					<span className="pin-title sec-name">
						<Icon name="blocks" size="s" />
						{t("卡片", "Cards")}
						{count > 0 && <span className="sec-count">{count}</span>}
					</span>
					<div className="right">
						<button type="button" className="btn ghost sm" onClick={() => void resetBoardLayout()} title={t("恢复默认的卡片顺序、尺寸和固定位置", "Reset card order, sizes & pins")}>
							<Icon name="refresh" size="s" />
							{t("重置布局", "Reset layout")}
						</button>
						<button type="button" className="btn ghost sm" onClick={() => go("customize")}>
							<Icon name="layout" size="s" />
							{t("定制", "Customize")}
						</button>
					</div>
				</div>
				<BoardGrid variant="full" />
				{count === 0 && (
					<button type="button" className="cards-empty" onClick={() => go("customize")}>
						<Icon name="plus" size="s" />
						{board.length ? t("卡片都固定到了导航页 · 从卡片库添加更多", "All cards are pinned to Home · Add more from Library") : t("还没有卡片 · 从卡片库添加", "No cards yet · Add from Library")}
					</button>
				)}
			</section>
		</div>
	);
}
