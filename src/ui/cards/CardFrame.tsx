import { Copy, LoaderCircle, type LucideIcon, PinIcon, Quote } from "lucide-react";
import { type CSSProperties, createContext, type ReactNode, useContext, useState } from "react";
import { addToBoard, type CardSpec, describeCard } from "../../shared/cards";
import { newId } from "../../shared/db";
import { type AsyncAction, useBi } from "../hooks";
import { addMenuSection, copyText } from "../shell/ContextMenu";
import { Icon, type IconName } from "../shell/Icon";
import { useCanvas } from "./context";
import "./cards.css";

/** Where a card renders: inside a board tile (`.w`) or as a complete `.card` in the conversation. */
export type CardVariant = "tile" | "chat";

/**
 * Provided by CardView: the spec being rendered and its variant, so every card frame can quote/pin it. Board tiles add
 * their own controls (放大 / 固定 / 移除) through `tileActions`, rendered in the same action bar as the card's.
 * `tinted`: the user gave the tile a 背景色, which wins over a card's own `backdrop`.
 */
export const CardHost = createContext<{ card: CardSpec; variant: CardVariant; tileActions?: ReactNode; tinted?: boolean } | null>(null);

/** The enclosing frame's icon, reused by `Empty` so empty states match their card. */
const FrameIcon = createContext<IconName | undefined>(undefined);

/** Icon tile colours from the prototype; the tinted background is mixed with --surface so dark theme works. */
export const TONES = {
	violet: "#7a5af8",
	green: "var(--green)",
	red: "var(--red)",
	orange: "var(--orange)",
	yellow: "var(--yellow)",
	blue: "var(--blue)",
	indigo: "#4c5df0",
	teal: "var(--teal)",
	pink: "#e0468f",
	slate: "var(--fg-2)",
} as const;

export type Tone = keyof typeof TONES;

export function IconButton({
	icon: Glyph,
	label,
	onClick,
	disabled,
	active,
}: {
	icon: LucideIcon;
	label: string;
	onClick: () => void;
	disabled?: boolean;
	active?: boolean;
}) {
	return (
		<button type="button" className={`ib sm${active ? " on" : ""}`} title={label} aria-label={label} onClick={onClick} disabled={disabled}>
			<Glyph className="i s" />
		</button>
	);
}

/** Quote into the composer (both variants) and, in the conversation, pin to the home board. */
function FrameMenu({ variant, pinned, onQuote, onPin }: { variant: CardVariant; pinned: boolean; onQuote: () => void; onPin: () => void }) {
	const t = useBi();
	return (
		<span className="frame-menu">
			<IconButton icon={Quote} label={t("引用到对话", "Quote in chat")} onClick={onQuote} />
			{variant === "chat" && (
				<IconButton icon={PinIcon} label={pinned ? t("已固定到首页", "Pinned to home") : t("固定到首页", "Pin to home")} active={pinned} disabled={pinned} onClick={onPin} />
			)}
		</span>
	);
}

export function CardFrame({
	icon,
	tone,
	badge,
	title,
	detail,
	hint,
	subtitle,
	actions,
	children,
	input,
	footer,
	className,
	bare = false,
	backdrop,
}: {
	icon: IconName;
	tone: Tone;
	/** Replaces the icon tile (e.g. a website tool's favicon badge). */
	badge?: ReactNode;
	title: ReactNode;
	/** Short, live information that fits beside the title, e.g. progress or a date. */
	detail?: string;
	/** Secondary help or provenance, available on the title without taking up a row. */
	hint?: string;
	/** Content supplied by a user or a result, such as a brief summary. */
	subtitle?: ReactNode;
	/** Card-specific head actions; quote / pin are added by the frame. */
	actions?: ReactNode;
	children?: ReactNode;
	/** Capture field under the body (`.mini-input`); hidden on the pinned grid. */
	input?: ReactNode;
	footer?: ReactNode;
	/** Extra class on the body. */
	className?: string;
	/**
	 * Board tiles without a header row: the content is the card (天气, 网站格子). The title stays for menus and screen
	 * readers; the action bar still appears on hover, and the tile drags from any spot that is not a control.
	 */
	bare?: boolean;
	/**
	 * A live background under the whole card (the 天气 card's sky): its layer, the text palette that reads on it
	 * (shared/cardColor.ts) and whether it is dark. Left out when the user picked a 背景色 for the tile.
	 */
	backdrop?: { layer: ReactNode; vars: CSSProperties; dark: boolean };
}) {
	const host = useContext(CardHost);
	const canvas = useCanvas();
	const t = useBi();
	const [pinned, setPinned] = useState(false);
	if (!host) throw new Error("CardFrame outside CardView");
	const color = TONES[tone];
	const mark = badge ?? (
		<span className="w-icon" style={{ "--tone": color } as CSSProperties}>
			<Icon name={icon} size="s" />
		</span>
	);
	const quote = () => canvas.quote({ id: newId(), label: describeCard(host.card).slice(0, 24), context: describeCard(host.card) });
	const pin = async () => {
		await addToBoard(host.card, { pinned: true });
		setPinned(true);
		canvas.toast(t("已固定到首页", "Pinned to home"));
	};
	const menu = <FrameMenu variant={host.variant} pinned={pinned} onQuote={quote} onPin={() => void pin()} />;
	const body = <FrameIcon.Provider value={icon}>{children}</FrameIcon.Provider>;
	const scene = backdrop && !host.tinted ? backdrop : undefined;
	const vars = scene?.vars;
	const sceneLayer = scene && <div className={`w-backdrop${scene.dark ? " dark" : ""}`}>{scene.layer}</div>;
	const Title = host.variant === "tile" ? "div" : "b";
	const titleTip = [typeof title === "string" && title, hint ?? detail].filter(Boolean).join(" · ");
	const heading = (
		<div className="card-heading">
			<Title className="w-title ellipsis" title={titleTip || undefined}>{title}</Title>
			{detail && <span className="card-detail ellipsis" title={detail}>{detail}</span>}
		</div>
	);

	if (host.variant === "tile")
		return (
			<>
				{sceneLayer}
				<div className={`w-head${bare ? " bare" : ""}`} data-tone={bare ? undefined : tone} style={vars}>
					{!bare && mark}
					<div className={bare ? "sr-only" : "grow"}>
						{heading}
						{subtitle && !bare && <div className="w-sub ellipsis">{subtitle}</div>}
					</div>
					<div className="acts">
						{actions}
						{actions && <span className="acts-sep" aria-hidden />}
						{menu}
						{host.tileActions}
					</div>
				</div>
				<div className={`w-body ${className ?? ""}`} style={vars}>
					{body}
				</div>
				{input}
				{footer && (
					<div className="w-foot" style={vars}>
						{footer}
					</div>
				)}
			</>
		);

	return (
		<section
			className="card"
			data-tone={tone}
			style={vars}
			onContextMenu={(e) =>
				addMenuSection(e, {
					title: typeof title === "string" ? title : undefined,
					items: [
						{
							label: t("引用到对话", "Quote in chat"),
							icon: <Quote />,
							run: () => {
								quote();
								canvas.toast(t("已引用到输入框", "Quoted into composer"));
							},
						},
						{ label: pinned ? t("已固定到首页", "Pinned to home") : t("固定到首页", "Pin to home"), icon: <PinIcon />, disabled: pinned, run: () => void pin() },
						{ label: t("复制内容", "Copy content"), icon: <Copy />, run: () => copyText(describeCard(host.card), canvas.toast) },
					],
				})
			}
		>
			{sceneLayer}
			<div className="card-head">
				{mark}
				<div className="grow">
					{heading}
					{subtitle && <div className="meta">{subtitle}</div>}
				</div>
				<div className="acts">
					{actions}
					{menu}
				</div>
			</div>
			<div className={`card-body ${className ?? ""}`}>{body}</div>
			{input}
			{footer && <div className="card-foot">{footer}</div>}
		</section>
	);
}

export function Status({ action, label }: { action: AsyncAction; label?: string }) {
	const t = useBi();
	const text = label ?? t("AI 处理中…", "AI thinking…");
	if (action.busy)
		return (
			<div className="status">
				<LoaderCircle className="i s spin" /> {text}
			</div>
		);
	if (action.error)
		return (
			<button type="button" className="status error" onClick={action.clearError} title={t("点击关闭", "Click to dismiss")}>
				{action.error}
			</button>
		);
	return null;
}

/** Centered, muted empty state; inside a card it shows the card's icon unless `icon` overrides it. */
export function Empty({ children, icon }: { children: ReactNode; icon?: IconName }) {
	const frameIcon = useContext(FrameIcon);
	const glyph = icon ?? frameIcon;
	return (
		<div className="card-empty">
			{glyph && (
				<span className="card-empty-ico">
					<Icon name={glyph} />
				</span>
			)}
			<span>{children}</span>
		</div>
	);
}

export function Skeleton({ lines = 3 }: { lines?: number }) {
	return (
		<div className="skeleton" aria-busy="true">
			{Array.from({ length: lines }, (_, i) => (
				<span key={i} style={{ width: `${90 - i * 18}%` }} />
			))}
		</div>
	);
}
