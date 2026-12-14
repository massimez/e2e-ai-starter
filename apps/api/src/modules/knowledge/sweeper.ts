import { runObjectDeletionSweep } from "@workspace/api-core/storage";
import { logError, logInfo } from "@workspace/shared/logger";
import { env } from "../../env";
import { dispatchUploadExtraction, scheduleUploadExtraction } from "./extract";
import { enqueueKnowledgeIndex } from "./queue";
import { claimKnowledgeSweep } from "./sweep-repository";

const SWEEP_INTERVAL_MS = 5 * 60 * 1000;
const BOOT_SWEEP_DELAY_MS = 5000;

let bootTimer: ReturnType<typeof setTimeout> | null = null;
let intervalTimer: ReturnType<typeof setInterval> | null = null;
const activeSweeps = new Set<Promise<unknown>>();
let objectDeletionSweepInFlight = false;

export async function runKnowledgeSweep(): Promise<{
	backfilled: number;
	recoveredExtracting: number;
	recoveredQueued: number;
	skippedLock: boolean;
}> {
	const now = new Date();

	const claimed = await claimKnowledgeSweep(now);

	if (!claimed) {
		return {
			backfilled: 0,
			recoveredExtracting: 0,
			recoveredQueued: 0,
			skippedLock: true,
		};
	}

	let backfilled = 0;
	for (const item of claimed.missingDocs) {
		try {
			// biome-ignore lint/performance/noAwaitInLoops: bounded sequential batch prevents DB/S3 burst
			const scheduled = await scheduleUploadExtraction({
				organizationId: item.organizationId,
				reason: "backfill",
				uploadId: item.uploadId,
			});
			if (scheduled) {
				backfilled += 1;
			}
		} catch (error) {
			logError("KnowledgeSweeper:Backfill", error, {
				organizationId: item.organizationId,
				uploadId: item.uploadId,
			});
		}
	}

	let recoveredExtracting = 0;
	for (const doc of claimed.toExtract) {
		const accepted = dispatchUploadExtraction({
			documentId: doc.id,
			organizationId: doc.organizationId,
			reason: "retry",
		});
		if (accepted) {
			recoveredExtracting += 1;
		}
	}

	let recoveredQueued = 0;
	for (const doc of claimed.toEnqueue) {
		try {
			// biome-ignore lint/performance/noAwaitInLoops: bounded sequential enqueue
			const accepted = await enqueueKnowledgeIndex({
				documentId: doc.id,
				organizationId: doc.organizationId,
				reason: "retry",
			});
			if (accepted) {
				recoveredQueued += 1;
			}
		} catch (error) {
			logError("KnowledgeSweeper:Enqueue", error, {
				documentId: doc.id,
				organizationId: doc.organizationId,
			});
		}
	}

	if (backfilled + recoveredExtracting + recoveredQueued > 0) {
		logInfo("KnowledgeSweeper", "Completed knowledge sweep", {
			backfilled,
			recoveredExtracting,
			recoveredQueued,
		});
	}

	return {
		backfilled,
		recoveredExtracting,
		recoveredQueued,
		skippedLock: false,
	};
}

async function sweepObjectDeletions(): Promise<void> {
	if (objectDeletionSweepInFlight) {
		return;
	}
	objectDeletionSweepInFlight = true;
	try {
		const summary = await runObjectDeletionSweep({ drainAll: true });
		if (summary.processedCount > 0) {
			logInfo(
				"StorageDeletionSweep",
				"Completed storage object deletion sweep",
				{
					...summary,
				}
			);
		}
	} catch (error) {
		logError("StorageDeletionSweep", error);
	} finally {
		objectDeletionSweepInFlight = false;
	}
}

export function startKnowledgeSweeper(): void {
	if (env.NODE_ENV === "test" || bootTimer || intervalTimer) {
		return;
	}

	const trigger = () => {
		const sweep = Promise.all([
			sweepObjectDeletions(),
			runKnowledgeSweep().catch((error) => {
				logError("KnowledgeSweeper", error);
			}),
		]);
		activeSweeps.add(sweep);
		void sweep.finally(() => activeSweeps.delete(sweep));
	};

	bootTimer = setTimeout(trigger, BOOT_SWEEP_DELAY_MS);
	if (typeof bootTimer.unref === "function") {
		bootTimer.unref();
	}

	intervalTimer = setInterval(trigger, SWEEP_INTERVAL_MS);
	if (typeof intervalTimer.unref === "function") {
		intervalTimer.unref();
	}
}

export async function stopKnowledgeSweeper(): Promise<void> {
	if (bootTimer) {
		clearTimeout(bootTimer);
		bootTimer = null;
	}
	if (intervalTimer) {
		clearInterval(intervalTimer);
		intervalTimer = null;
	}
	await Promise.all(activeSweeps);
}
