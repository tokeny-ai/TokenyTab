// iLoveIMG & iLovePDF file tools driven in a background tab, signed out and without an API key:
// the file goes into the tool page's Plupload input, uploads and processes on its servers, then the tab lands
// on a download page whose link serves the result with `Access-Control-Allow-Origin: *`.
import { groupAgentTab, sleep, waitForTabLoad } from "../browserOps";

/** Upload + preview pre-generation before the process button activates (upscale-image takes ~15s). */
const INPUT_MS = 45_000;
/** Upload, processing and the hop to the download page. */
const RESULT_MS = 120_000;
/** Re-press start if the tab is still on the tool page after this long (give upscale-image ~15s to finish 2x preview). */
const RECLICK_MS = 6_000;

export interface IloveResult {
	downloadUrl: string;
	filename?: string;
}

/** Runs in the tool page (isolated world so page CSP never blocks data: fetch): feed file into Plupload and press `#processTask`. */
function feed(dataUrl: string, name: string, mime: string, timeoutMs: number): Promise<string | null> {
	const { promise, resolve } = Promise.withResolvers<string | null>();
	const started = Date.now();
	let fedAt = 0;

	const tick = async () => {
		try {
			if (
				location.pathname.includes("/download/") ||
				document.querySelector("a#pickfiles[href*='/v1/download/'], a.downloader__btn[href*='/download/'], a[href*='/v1/download/']")
			) {
				return resolve(null);
			}
			const hasFileInWorkspace = document.querySelectorAll(".file").length > 0;
			if (!hasFileInWorkspace && Date.now() - started > 16_000) {
				return resolve("在线免费额度已达上限或文件未能载入工作区");
			}
			if (Date.now() - started > timeoutMs) {
				return resolve("页面没有出现处理按钮");
			}

			if (!hasFileInWorkspace && (!fedAt || Date.now() - fedAt > 3500)) {
				const input =
					document.querySelector<HTMLInputElement>(".moxie-shim input[type=file]") ??
					(Date.now() - started > 2500 ? document.querySelector<HTMLInputElement>("input[type=file]") : null);
				if (input) {
					const res = await fetch(dataUrl);
					const blob = await res.blob();
					const file = new File([blob], name, { type: mime || blob.type });
					const files = new DataTransfer();
					files.items.add(file);
					input.files = files.files;
					input.dispatchEvent(new Event("change", { bubbles: true }));
					fedAt = Date.now();
				}
			} else if (hasFileInWorkspace) {
				const start = document.querySelector<HTMLElement>("#processTask, button.process");
				if (
					start &&
					start.getClientRects().length > 0 &&
					getComputedStyle(start).display !== "none" &&
					!start.hasAttribute("disabled")
				) {
					start.click();
					return resolve(null);
				}
			}
		} catch {
			/* transient DOM error during Plupload rebuild; retry on next tick */
		}
		setTimeout(() => void tick(), 400);
	};
	void tick();
	return promise;
}

type PageState = { link: string; filename?: string } | { blocked: string } | { waiting: true; startVisible: boolean };

/** Runs in the tab while processing: the result link, a blocking paywall modal, or still working. */
function inspect(): PageState {
	const isVisible = (el: Element | null): el is HTMLElement => {
		if (!el || !(el instanceof HTMLElement)) return false;
		if (el.getClientRects().length === 0) return false;
		const st = getComputedStyle(el);
		return st.visibility !== "hidden" && st.display !== "none";
	};

	const anchor = document.querySelector<HTMLAnchorElement>(
		"a#pickfiles[href*='/v1/download/'], a.downloader__btn[href*='/download/'], a[href*='/v1/download/']",
	);
	if (anchor?.href) {
		return { link: anchor.href, filename: anchor.getAttribute("download") || undefined };
	}
	if (location.pathname.includes("/download/")) {
		return { waiting: true, startVisible: false };
	}
	// Only check actual popup modals blocking execution, never inline 4x option badges ("请升级到高级账户以解锁4倍").
	const modal = [...document.querySelectorAll<HTMLElement>(".modal.show, .modal[style*='block'], .swal2-popup, .bootbox")]
		.filter((e) => isVisible(e) && /premium|升级|高级|限额|次数|limit|login|登录/i.test(e.innerText))
		.map((e) => e.innerText.replace(/\s+/g, " ").trim())[0];
	if (modal) return { blocked: modal.slice(0, 120) };

	const start = document.querySelector<HTMLElement>("#processTask, button.process");
	return { waiting: true, startVisible: isVisible(start) && !start.hasAttribute("disabled") };
}

function pressStart(): void {
	const start = document.querySelector<HTMLElement>("#processTask, button.process");
	if (start && start.getClientRects().length > 0 && !start.hasAttribute("disabled")) start.click();
}

/** Upload a file to an iLoveIMG / iLovePDF tool page and resolve its processed download link. */
export async function runIloveTask(
	pageUrl: string,
	file: { dataUrl: string; name: string; mime?: string },
	signal?: AbortSignal,
): Promise<IloveResult> {
	const tab = await chrome.tabs.create({ url: pageUrl, active: false });
	const tabId = tab.id!;
	void groupAgentTab(tabId);
	const close = () => chrome.tabs.remove(tabId).catch(() => {});
	signal?.addEventListener("abort", close, { once: true });
	try {
		await waitForTabLoad(tabId, 30_000);
		// Polyfill rAF in MAIN world so hidden-tab AI previews (remove-background, upscale) never stall
		await chrome.scripting
			.executeScript({
				target: { tabId },
				world: "MAIN",
				func: () => {
					window.requestAnimationFrame = (cb) => window.setTimeout(() => cb(performance.now()), 16);
				},
			})
			.catch(() => {});
		await sleep(1200);
		const fed = await chrome.scripting
			.executeScript({ target: { tabId }, func: feed, args: [file.dataUrl, file.name, file.mime ?? "", INPUT_MS] })
			.then(([r]) => r?.result, () => null);
		if (fed) throw new Error(fed);

		const deadline = Date.now() + RESULT_MS;
		let pressedAt = Date.now();
		while (Date.now() < deadline) {
			signal?.throwIfAborted();
			await sleep(1000);
			// The tab navigates to /download/ in between: a transient injection error means "still navigating".
			const state = await chrome.scripting.executeScript({ target: { tabId }, func: inspect }).then(
				([r]) => r?.result,
				() => undefined,
			);
			if (!state) continue;
			if ("blocked" in state) throw new Error(`暂时不能免费处理：${state.blocked}`);
			if ("waiting" in state) {
				if (state.startVisible && Date.now() - pressedAt > RECLICK_MS) {
					await chrome.scripting.executeScript({ target: { tabId }, func: pressStart }).catch(() => {});
					pressedAt = Date.now();
				}
				continue;
			}
			return { downloadUrl: state.link, filename: state.filename };
		}
		throw new Error("在线处理超时，请稍后再试");
	} finally {
		signal?.removeEventListener("abort", close);
		await close();
	}
}

/** Extract the first PNG/JPEG/WebP image from a standard PKZIP buffer (Stored=0 or Deflate=8) when iLoveIMG zips output. */
async function extractFirstImageFromZip(zipBlob: Blob): Promise<Blob | undefined> {
	const buf = await zipBlob.arrayBuffer();
	const bytes = new Uint8Array(buf);
	const view = new DataView(buf);
	let offset = 0;
	while (offset + 30 <= bytes.length) {
		if (view.getUint32(offset, true) !== 0x04034b50) break;
		const flags = view.getUint16(offset + 6, true);
		const method = view.getUint16(offset + 8, true);
		let compSize = view.getUint32(offset + 18, true);
		const nameLen = view.getUint16(offset + 26, true);
		const extraLen = view.getUint16(offset + 28, true);
		const name = new TextDecoder().decode(bytes.subarray(offset + 30, offset + 30 + nameLen));
		const dataStart = offset + 30 + nameLen + extraLen;

		// If bit 3 (data descriptor) is set and compSize is 0 in local header, read central directory at EOF for exact size.
		if (compSize === 0 && (flags & 0x08) !== 0) {
			for (let eocd = bytes.length - 22; eocd >= Math.max(0, bytes.length - 65557); eocd--) {
				if (view.getUint32(eocd, true) === 0x06054b50) {
					let cdOff = view.getUint32(eocd + 16, true);
					const cdCount = view.getUint16(eocd + 10, true);
					for (let i = 0; i < cdCount && cdOff + 46 <= bytes.length; i++) {
						const cdNameLen = view.getUint16(cdOff + 28, true);
						const cdExtraLen = view.getUint16(cdOff + 30, true);
						const cdCommentLen = view.getUint16(cdOff + 32, true);
						const cdLocalOff = view.getUint32(cdOff + 42, true);
						if (cdLocalOff === offset) {
							compSize = view.getUint32(cdOff + 20, true);
							break;
						}
						cdOff += 46 + cdNameLen + cdExtraLen + cdCommentLen;
					}
					break;
				}
			}
		}

		const extMatch = /\.(png|jpe?g|webp)$/i.exec(name);
		if (extMatch && dataStart + compSize <= bytes.length) {
			const mime = extMatch[1].toLowerCase() === "png" ? "image/png" : extMatch[1].toLowerCase() === "webp" ? "image/webp" : "image/jpeg";
			const slice = bytes.subarray(dataStart, dataStart + compSize);
			if (method === 0) return new Blob([slice], { type: mime });
			if (method === 8) {
				const ds = new DecompressionStream("deflate-raw");
				const stream = new Blob([slice]).stream().pipeThrough(ds);
				const outBuf = await new Response(stream).arrayBuffer();
				return new Blob([outBuf], { type: mime });
			}
		}
		if (compSize === 0) break;
		offset = dataStart + compSize;
	}
	return undefined;
}

/** Process a JPEG/PNG (as a data URL) with the iLoveIMG tool at `pageUrl` and return the resulting image Blob. */
export async function runIloveimg(pageUrl: string, image: { dataUrl: string; name: string }, signal?: AbortSignal): Promise<Blob> {
	const { downloadUrl } = await runIloveTask(pageUrl, image, signal);
	const res = await fetch(downloadUrl, { credentials: "omit", signal });
	if (!res.ok) throw new Error(`iLoveIMG 结果下载失败 ${res.status}`);
	const blob = await res.blob();
	if (blob.type.startsWith("image/")) return blob;
	if (blob.type === "application/zip" || blob.type === "application/x-zip-compressed" || blob.type === "application/octet-stream") {
		const unpacked = await extractFirstImageFromZip(blob);
		if (unpacked) return unpacked;
	}
	throw new Error(`iLoveIMG 返回的不是图片（${blob.type || "未知类型"}）`);
}
