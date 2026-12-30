import { useState } from "react";
import { useBi } from "../hooks";
import "./quote-demo.css";

export function QuoteDemo() {
	const t = useBi();
	const [people, setPeople] = useState(5);
	const a = people * 24;
	const withinLimit = people <= 5;
	const pending = t("待确认", "Unconfirmed");
	const rows = [
		[t("松林", "Pine"), t("每人每月 ¥24", "¥24 per person/month"), "24 × " + people, "¥" + a],
		[t("海湾", "Bay"), t("整队每月 ¥99，最多 5 人", "¥99/month for up to 5 people"), withinLimit ? t("1 个团队", "1 team") : t("超出人数上限", "Over seat limit"), withinLimit ? "¥99" : pending],
		[t("麦田", "Wheat"), t("¥12 起，未注明计费周期", "From ¥12, billing period missing"), t("缺少月付条件", "No monthly terms"), pending],
	];
	const columns = [t("方案", "Plan"), t("示例原文", "Sample terms"), t("核算依据", "Basis"), t("每月合计", "Monthly cost")];
	const finding = !withinLimit
		? t("超过 5 人，海湾的团队价不再适用。", "Bay’s team rate does not cover more than five people.")
		: a > 99 ? t("海湾每月少花 ¥", "Monthly savings with Bay are ¥") + (a - 99) + t("。", ".")
			: t("松林每月少花 ¥", "Monthly savings with Pine are ¥") + (99 - a) + t("。", ".");
	const exportCsv = () => {
		const count = t("团队人数", "Team size");
		const text = [[count, ...columns], ...rows.map(row => [String(people), ...row])]
			.map(row => row.map(cell => '"' + cell.replaceAll('"', '""') + '"').join(",")).join("\r\n");
		const url = URL.createObjectURL(new Blob(["\uFEFF", text], { type: "text/csv;charset=utf-8" }));
		const anchor = document.createElement("a");
		anchor.href = url;
		anchor.download = "TokenyTab-sample-" + people + ".csv";
		anchor.click();
		setTimeout(() => URL.revokeObjectURL(url), 1000);
	};
	return (
		<div className="ob-body quote-demo">
			<div className="qd-label">{t("本地练习 · 虚构报价", "Local exercise · Fictional quotes")}</div>
			<h3>{t("换个人数，哪份报价更划算？", "Which plan fits your team?")}</h3>
			<p>{t("拖动滑块，按示例条款重新计算月费。练习不读取网页，也不调用 AI。", "Adjust team size to recalculate sample prices. This exercise reads no tabs and uses no AI.")}</p>
			<label className="qd-control">
				<span>{t("团队人数", "Team size")}</span>
				<input type="range" min="1" max="10" value={people} onChange={event => setPeople(event.target.valueAsNumber)} />
				<strong>{people}{t(" 人", "")}</strong>
			</label>
			<div className="qd-panel">
				<table>
					<thead><tr>{columns.map(column => <th key={column}>{column}</th>)}</tr></thead>
					<tbody>{rows.map((row, index) => (
						<tr key={row[0]} className={withinLimit && index === (a < 99 ? 0 : 1) ? "qd-best" : ""}>
							{row.map((cell, i) => <td key={i}>{cell}</td>)}
						</tr>
					))}</tbody>
				</table>
				<div className="qd-result">
					<strong aria-live="polite">{finding}</strong>
					<button type="button" className="btn sm" onClick={exportCsv}>{t("导出示例 CSV", "Export sample CSV")}</button>
				</div>
			</div>
			<p>{t("想比较自己的网页？先连接支持工具调用的模型。按 Alt+K 打开侧栏，输入 @ 逐个选择标签页，再让 AI 对比并列出原链接。", "For real pages, connect a tool-capable model. Open the side panel with Alt+K, select each tab with @ and ask for a comparison with source links.")}</p>
		</div>
	);
}
