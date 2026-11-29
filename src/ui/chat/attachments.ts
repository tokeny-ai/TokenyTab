// Composer attachments: screenshots and uploaded files.
import { newId } from "../../shared/db";
import type { ImageAttachment, Reference } from "../thread/session";

/** An image waiting in the composer; `url` is its preview. */
export interface PendingImage extends ImageAttachment {
	id: string;
	name: string;
	url: string;
}

const MAX_TEXT_FILE_CHARS = 20000;
const TEXT_FILE = /\.(txt|md|markdown|csv|tsv|json|jsonl|xml|html?|ya?ml|toml|ini|log|js|jsx|ts|tsx|py|java|go|rs|c|cc|cpp|h|cs|rb|php|sh|sql|css|scss)$/i;

function fromDataUrl(dataUrl: string, name: string): PendingImage {
	const [head, data] = dataUrl.split(",", 2);
	const mimeType = head.match(/^data:([^;]+)/)?.[1] ?? "image/png";
	return { id: newId(), name, data, mimeType, url: dataUrl };
}

const ALL_SITES: chrome.permissions.Permissions = { origins: ["<all_urls>"] };
const RESTRICTED_CAPTURE_PAGE = /^(?:chrome|edge|about|devtools|view-source|chrome-extension):|^https?:\/\/(?:chromewebstore\.google\.com|chrome\.google\.com\/webstore|microsoftedge\.microsoft\.com\/addons)/i;
const PERMISSION_OR_RESTRICTED_ERR = /activeTab|permission|chrome:\/\/|chrome-extension:|webstore|Cannot access/i;

// Keep `<all_urls>` state cached so we can call `chrome.permissions.request()` synchronously on click
// without losing the user gesture to an intervening `await chrome.permissions.contains()`.
let hasAllSitesCache: boolean | undefined;
if (typeof chrome !== "undefined" && chrome.permissions) {
	const syncAllSites = () => {
		void chrome.permissions
			.contains(ALL_SITES)
			.then((ok) => {
				hasAllSitesCache = ok;
			})
			.catch(() => undefined);
	};
	syncAllSites();
	chrome.permissions.onAdded.addListener(syncAllSites);
	chrome.permissions.onRemoved.addListener(syncAllSites);
}

function screenshotName(): string {
	return `截图 ${new Date().toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })}`;
}

async function grabFrameFromStream(stream: MediaStream): Promise<string> {
	const video = document.createElement("video");
	video.muted = true;
	video.playsInline = true;
	video.srcObject = stream;
	try {
		await new Promise<void>((resolve, reject) => {
			video.onloadedmetadata = () => resolve();
			video.onerror = () => reject(new Error("无法读取截屏画面"));
		});
		await video.play();
		// Wait for a decoded video frame so the first capture is never blank.
		if ("requestVideoFrameCallback" in video) {
			await new Promise<void>((resolve) => {
				(video as HTMLVideoElement & { requestVideoFrameCallback: (cb: () => void) => number }).requestVideoFrameCallback(() => resolve());
			});
		} else {
			await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
		}
		const width = video.videoWidth;
		const height = video.videoHeight;
		if (!width || !height) throw new Error("无法获取截屏画面尺寸");
		const canvas = document.createElement("canvas");
		canvas.width = width;
		canvas.height = height;
		const ctx = canvas.getContext("2d");
		if (!ctx) throw new Error("无法创建画布");
		ctx.drawImage(video, 0, 0, width, height);
		return canvas.toDataURL("image/png");
	} finally {
		video.pause();
		video.srcObject = null;
	}
}

/**
 * Ask the browser for screen/window/tab capture permission via getDisplayMedia and grab a single PNG frame.
 * Works on chrome://newtab and any restricted page where `captureVisibleTab` cannot run.
 * Returns `undefined` when the user cancels the picker.
 */
async function captureViaDisplayMedia(): Promise<PendingImage | undefined> {
	if (!navigator.mediaDevices?.getDisplayMedia) {
		throw new Error("当前浏览器环境不支持选择屏幕或标签页截图");
	}
	let stream: MediaStream;
	try {
		stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
	} catch (err) {
		const name = (err as DOMException)?.name;
		if (name === "NotAllowedError" || name === "AbortError") return undefined;
		throw err;
	}
	try {
		const dataUrl = await grabFrameFromStream(stream);
		return fromDataUrl(dataUrl, screenshotName());
	} finally {
		for (const track of stream.getTracks()) track.stop();
	}
}

/**
 * Capture a screenshot for the composer.
 * - From the side panel (`preferCurrentTab: true`): requests `<all_urls>` synchronously if missing, then captures
 *   the active normal web tab directly; falls back to the browser's screen/tab picker on restricted pages or if
 *   Chrome withholds site access (`activeTab` not invoked).
 * - From the new tab page (`preferCurrentTab: false`): `chrome://newtab` cannot be captured by `captureVisibleTab`,
 *   so open the browser's screen/window/tab picker directly to request permission and grab one frame.
 * Must be called from a click handler (user gesture). Returns `undefined` if the user cancels.
 */
export async function captureScreenshot(options: { preferCurrentTab?: boolean } = {}): Promise<PendingImage | undefined> {
	if (!options.preferCurrentTab) {
		return captureViaDisplayMedia();
	}

	let siteAccessGranted = hasAllSitesCache;
	if (siteAccessGranted === false) {
		siteAccessGranted = await chrome.permissions.request(ALL_SITES);
		hasAllSitesCache = siteAccessGranted;
	}

	if (siteAccessGranted !== false) {
		const [activeTab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
		const url = activeTab?.url ?? "";
		const canCaptureTab = !!activeTab?.windowId && /^https?:\/\//i.test(url) && !RESTRICTED_CAPTURE_PAGE.test(url);

		if (canCaptureTab) {
			if (siteAccessGranted === undefined) {
				const granted = (await chrome.permissions.contains(ALL_SITES)) || (await chrome.permissions.request(ALL_SITES));
				hasAllSitesCache = granted;
				siteAccessGranted = granted;
			}
			if (siteAccessGranted) {
				try {
					const dataUrl = await chrome.tabs.captureVisibleTab(activeTab.windowId, { format: "png" });
					return fromDataUrl(dataUrl, screenshotName());
				} catch (err) {
					if (!PERMISSION_OR_RESTRICTED_ERR.test((err as Error).message)) throw err;
					// Fall through to the interactive display picker when Chrome enforces per-click host access.
				}
			}
		}
	}

	return captureViaDisplayMedia();
}

/** Images become attachments, text files become references; anything else is rejected. */
export async function readFile(file: File): Promise<{ image: PendingImage } | { reference: Reference }> {
	if (file.type.startsWith("image/")) {
		const reader = new FileReader();
		const { promise, resolve, reject } = Promise.withResolvers<string>();
		reader.onload = () => resolve(reader.result as string);
		reader.onerror = () => reject(reader.error ?? new Error(`无法读取 ${file.name}`));
		reader.readAsDataURL(file);
		return { image: fromDataUrl(await promise, file.name) };
	}
	if (file.type.startsWith("text/") || /json|xml|javascript|yaml/.test(file.type) || TEXT_FILE.test(file.name)) {
		const text = await file.text();
		const clipped = text.length > MAX_TEXT_FILE_CHARS ? `${text.slice(0, MAX_TEXT_FILE_CHARS)}\n…（已截断，共 ${text.length} 字）` : text;
		return { reference: { id: `file-${newId()}`, label: file.name, context: `文件「${file.name}」内容：\n${clipped}` } };
	}
	throw new Error(`暂不支持「${file.name}」：只能添加图片或文本文件`);
}
