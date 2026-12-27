// A plain-text file the AI generated (create_file): name, format and size, a preview that fits the format (rendered
// Markdown, a table for CSV, a sandboxed page for HTML, text otherwise), and 下载 / 保存到文件夹 / 复制.
import { Check, Copy, Download, ExternalLink, FolderInput } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import type { CardSpec } from "../../shared/cards";
import { downloadBlob, FILE_FORMATS, fileBlob, fileText, parseCsv, textSize } from "../../shared/features/files";
import { saveToFolder } from "../../shared/features/localfiles";
import { Markdown } from "../components/Markdown";
import { useLocalFolder } from "../hooks";
import { CardFrame, IconButton } from "./CardFrame";
import { useCanvas } from "./context";
import { MoreToggle } from "./parts";
import "./file.css";

type Spec = Extract<CardSpec, { kind: "file" }>;

/** CSV rows shown in the preview. */
const CSV_PREVIEW_ROWS = 30;

const titleOf = (name: string) => name.replace(/\.[^.]+$/, "");

function Preview({ card }: { card: Spec }) {
	if (card.format === "md") return <Markdown text={card.content} />;
	if (card.format === "html") return <iframe className="file-frame" title={card.name} sandbox="" srcDoc={fileText(card.content, "html", titleOf(card.name))} />;
	if (card.format === "csv") {
		const rows = parseCsv(card.content, CSV_PREVIEW_ROWS + 1);
		const [head, ...body] = rows;
		if (!head) return <pre className="file-pre">{card.content}</pre>;
		return (
			<div className="tbl file-tbl">
				<table>
					<thead>
						<tr>
							{head.map((h, i) => (
								<th key={i}>{h}</th>
							))}
						</tr>
					</thead>
					<tbody>
						{body.map((r, i) => (
							<tr key={i}>
								{head.map((_, j) => (
									<td key={j}>{r[j] ?? ""}</td>
								))}
							</tr>
						))}
					</tbody>
				</table>
			</div>
		);
	}
	return <pre className="file-pre">{card.content}</pre>;
}

export function FileCard({ card }: { card: Spec }) {
	const canvas = useCanvas();
	const folder = useLocalFolder();
	const [savedTo, setSavedTo] = useState(card.savedTo);
	const [copied, setCopied] = useState(false);
	const [open, setOpen] = useState(false);
	const [overflows, setOverflows] = useState(false);
	const box = useRef<HTMLDivElement>(null);
	const blob = () => fileBlob(card.content, card.format, titleOf(card.name));
	const lines = card.format === "csv" ? Math.max(0, parseCsv(card.content).length - 1) : 0;

	useLayoutEffect(() => {
		const el = box.current;
		if (el && card.format !== "html") setOverflows(el.scrollHeight > el.clientHeight + 4);
	}, [card.content, card.format]);

	const save = async () => {
		try {
			const r = await saveToFolder(card.name, blob());
			setSavedTo(`${r.folder}/${r.name}`);
			canvas.toast(`已保存到「${r.folder}」：${r.name}`);
		} catch (err) {
			canvas.toast((err as Error).message);
		}
	};
	const copy = () =>
		void navigator.clipboard.writeText(card.content).then(() => {
			setCopied(true);
			setTimeout(() => setCopied(false), 1500);
		});
	const openPage = () => {
		const url = URL.createObjectURL(blob());
		void chrome.tabs.create({ url });
		setTimeout(() => URL.revokeObjectURL(url), 60_000);
	};

	const meta = [FILE_FORMATS[card.format].label, textSize(card.content), lines ? `${lines} 行` : "", savedTo ? `已保存到 ${savedTo}` : ""].filter(Boolean).join(" · ");
	return (
		<CardFrame
			icon="file"
			tone="indigo"
			title={card.name}
			detail={meta}
			className="file-body"
			actions={
				<>
					{card.format === "html" && <IconButton icon={ExternalLink} label="在新标签页打开" onClick={openPage} />}
					<IconButton icon={copied ? Check : Copy} label={copied ? "已复制" : "复制内容"} onClick={copy} />
				</>
			}
			footer={
				<>
					<button type="button" className="btn sm primary" onClick={() => downloadBlob(blob(), card.name)}>
						<Download className="i s" />
						下载
					</button>
					{folder && (
						<button type="button" className="btn sm" title={savedTo ? `已保存为 ${savedTo}，再存一份不会覆盖` : `存进本地文件夹「${folder.name}」`} onClick={() => void save()}>
							<FolderInput className="i s" />
							{savedTo ? "再存一份" : `保存到「${folder.name}」`}
						</button>
					)}
					<span className="grow" />
					<span className="meta ellipsis">{folder ? "" : "在设置 →「隐私与权限」连接本地文件夹后，可直接存进文件夹"}</span>
				</>
			}
		>
			<div ref={box} className={`file-preview ${card.format}${open ? " open" : overflows ? " clamped" : ""}`}>
				<Preview card={card} />
			</div>
			{overflows && <MoreToggle open={open} onToggle={() => setOpen(!open)} label="展开全文" />}
		</CardFrame>
	);
}
