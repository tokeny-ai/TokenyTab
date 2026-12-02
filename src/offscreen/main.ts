// Offscreen document: executes AI jobs dispatched by the service worker.
import { AiNotConfiguredError, hasProviderCredentials } from "../shared/ai/models";
import { getAll } from "../shared/db";
import { runAutomation } from "../shared/features/automations";
import { buildBrief } from "../shared/features/brief";
import { reviewFocusSession } from "../shared/features/focus";
import { enrichNote } from "../shared/features/notes";
import { loadSettings } from "../shared/settings";
import type { WorkerJob, WorkerMessage } from "../shared/types";

async function run(job: WorkerJob): Promise<void> {
	switch (job.type) {
		case "enrich-note":
			await enrichNote(job.id);
			return;
		case "build-brief":
			await buildBrief({ force: job.force });
			return;
		case "focus-review":
			await reviewFocusSession(job.id);
			return;
		case "run-automation":
			await runAutomation(job.id);
			return;
	}
}

chrome.runtime.onMessage.addListener((message: WorkerMessage, _sender, sendResponse) => {
	if (message?.target !== "offscreen") return false;
	run(message.job)
		.catch((err) => {
			if (err instanceof AiNotConfiguredError || (err as Error)?.name === "AiNotConfiguredError") return;
			console.error("[offscreen]", message.job, err);
		})
		.finally(() => sendResponse(true));
	return true;
});
// Notes left pending by an interrupted job get enriched now; fresh ones arrive as explicit jobs.
void Promise.all([loadSettings(), getAll("notes")]).then(async ([settings, notes]) => {
	if (!hasProviderCredentials(settings, settings.provider)) return;
	const stale = Date.now() - 2 * 60_000;
	for (const n of notes) if (n.status === "pending" && n.createdAt < stale) await enrichNote(n.id);
});
