// iLoveIMG image tools (remove background, blur faces) driven in a background tab, signed out and without an API key:
// the image goes into the tool page's file input, iLoveIMG uploads and processes it on its servers, then the tab lands
// on a download page whose link serves the result with `Access-Control-Allow-Origin: *`.
import { groupAgentTab, sleep, waitForTabLoad } from "../browserOps";

/** The page builds its upload button a moment after load. */
const INPUT_MS = 30_000;
/** Upload, processing and the hop to the download page. */
const RESULT_MS = 120_000;
/** The start button stays on the tool page this long after a click: the click did not take, press it again. */
const RECLICK_MS = 15_000;

/** Runs in the tool page: put the image into its file input and press start (iLoveIMG queues it until the upload ends). */
function feed(dataUrl: string, name: string, timeoutMs: number): Promise<string | null> {
	const { promise, resolve } = Promise.withResolvers<string | null>();
	const started = Date.now();
	let fed = false;
	const tick = async () => {
		if (Date.now() - started > timeoutMs) return resolve(fed ? "页面没有出现处理按钮" : "页面上找不到上传入口");
		if (!fed) {
			const input = document.querySelector<HTMLInputElement>("input[type=file]");
			if (input) {
				const blob = await (await fetch(dataUrl)).blob();
				const files = new DataTransfer();
				files.items.add(new File([blob], name, { type: blob.type }));
				input.files = files.files;
				input.dispatchEvent(new Event("change", { bubbles: true }));
				fed = true;
			}
		} else {
			const start = document.querySelector<HTMLElement>("#processTask");
			if (start) {
				start.click();
				return resolve(null);
			}
		}
		setTimeout(tick, 300);
	};
	void tick();
	return promise;
}

type PageState = { link: string } | { blocked: string } | { waiting: true; startVisible: boolean };

/** Runs in the tab while processing: the result link, a paywall / limit notice, or still working. */
function inspect(): PageState {
	if (location.pathname.includes("/download/")) {
		const link = document.querySelector<HTMLAnchorElement>("a#pickfiles[href*='/v1/download/']")?.href;
		return link ? { link } : { waiting: true, startVisible: false };
	}
	const notice = [...document.querySelectorAll<HTMLElement>(".modal, [class*=premium], [class*=limit]")]
		.filter((e) => e.offsetParent && /premium|升级|高级|限额|次数|limit/i.test(e.innerText))
		.map((e) => e.innerText.replace(/\s+/g, " ").trim())[0];
	if (notice) return { blocked: notice.slice(0, 120) };
	return { waiting: true, startVisible: !!document.querySelector<HTMLElement>("#processTask")?.offsetParent };
}

function pressStart(): void {
	document.querySelector<HTMLElement>("#processTask")?.click();
}

/** Process a JPEG/PNG (as a data URL) with the iLoveIMG tool at `pageUrl` and return the resulting image. */
export async function runIloveimg(pageUrl: string, image: { dataUrl: string; name: string }, signal?: AbortSignal): Promise<Blob> {
	const tab = await chrome.tabs.create({ url: pageUrl, active: false });
	const tabId = tab.id!;
	void groupAgentTab(tabId);
	const close = () => chrome.tabs.remove(tabId).catch(() => {});
	signal?.addEventListener("abort", close, { once: true });
	try {
		await waitForTabLoad(tabId, 30_000);
		const [fed] = await chrome.scripting.executeScript({ target: { tabId }, func: feed, args: [image.dataUrl, image.name, INPUT_MS] });
		if (fed?.result) throw new Error(`iLoveIMG：${fed.result}`);
		const deadline = Date.now() + RESULT_MS;
		let pressedAt = Date.now();
		while (Date.now() < deadline) {
			signal?.throwIfAborted();
			await sleep(1000);
			// The tab is navigating to the download page in between: a failed injection just means "not there yet".
			const state = await chrome.scripting.executeScript({ target: { tabId }, func: inspect }).then(
				([r]) => r?.result,
				() => undefined,
			);
			if (!state) continue;
			if ("blocked" in state) throw new Error(`iLoveIMG 暂时不能免费处理：${state.blocked}`);
			if ("waiting" in state) {
				if (state.startVisible && Date.now() - pressedAt > RECLICK_MS) {
					await chrome.scripting.executeScript({ target: { tabId }, func: pressStart }).catch(() => {});
					pressedAt = Date.now();
				}
				continue;
			}
			const res = await fetch(state.link, { credentials: "omit", signal });
			if (!res.ok) throw new Error(`iLoveIMG 结果下载失败 ${res.status}`);
			const blob = await res.blob();
			if (!blob.type.startsWith("image/")) throw new Error(`iLoveIMG 返回的不是图片（${blob.type || "未知类型"}）`);
			return blob;
		}
		throw new Error("iLoveIMG 处理超时，请稍后再试");
	} finally {
		signal?.removeEventListener("abort", close);
		await close();
	}
}
