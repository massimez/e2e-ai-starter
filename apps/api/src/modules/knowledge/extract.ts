import { PARSER_NAME, PARSER_VERSION } from "@workspace/ai-core";
import { db } from "@workspace/db";
import { knowledgeDocuments } from "@workspace/db/schema";
import { logError, logWarning } from "@workspace/shared/logger";
import {
	type KnowledgeIndexJobData,
	withTimeout,
} from "@workspace/shared/queues";
import { and, eq, isNull, lt, ne, or } from "drizzle-orm";
import { env } from "../../env";
import { runUploadExtraction } from "./extraction-worker";
import { drainInlineKnowledgeJobs } from "./queue";

const MAX_PENDING_EXTRACTIONS = 100;
const inFlightExtractions = new Map<string, Promise<void>>();
let extractionSlots: [Promise<void>, Promise<void>] = [
	Promise.resolve(),
	Promise.resolve(),
];

export function dispatchUploadExtraction(
	params: KnowledgeIndexJobData
): boolean {
	if (
		inFlightExtractions.has(params.documentId) ||
		inFlightExtractions.size >= MAX_PENDING_EXTRACTIONS
	) {
		return false;
	}

	const [available, next] = extractionSlots;
	const task = available
		.then(() => runUploadExtraction(params))
		.catch((error) => {
			logError("KnowledgeExtract:Dispatch", "Extraction could not start", {
				errorType: error instanceof Error ? error.name : "unknown",
				organizationId: params.organizationId,
				documentId: params.documentId,
			});
		})
		.finally(() => {
			inFlightExtractions.delete(params.documentId);
		});
	extractionSlots = [next, task];
	inFlightExtractions.set(params.documentId, task);
	return true;
}

export async function drainKnowledgeWork(timeoutMs = 3000): Promise<void> {
	const pending = Array.from(inFlightExtractions.values());
	if (pending.length > 0) {
		try {
			await withTimeout(Promise.allSettled(pending), timeoutMs);
		} catch {
			logWarning(
				"KnowledgeExtract",
				"Timed out draining in-flight extraction tasks",
				{ pendingCount: inFlightExtractions.size }
			);
		}
	}
	await drainInlineKnowledgeJobs(timeoutMs);
}

export async function scheduleUploadExtraction(params: {
	force?: boolean;
	organizationId: string;
	reason: KnowledgeIndexJobData["reason"];
	uploadId: string;
}): Promise<{ documentId: string; status: "extracting" } | null> {
	const now = new Date();

	const extractionState = {
		attempts: 0,
		errorCode: null,
		errorMessage: null,
		leaseExpiresAt: null,
		status: "extracting" as const,
		updatedAt: now,
	};
	const [doc] = await db
		.insert(knowledgeDocuments)
		.values({
			...extractionState,
			organizationId: params.organizationId,
			parser: PARSER_NAME,
			parserVersion: PARSER_VERSION,
			uploadId: params.uploadId,
		})
		.onConflictDoUpdate({
			set: extractionState,
			target: knowledgeDocuments.uploadId,
			setWhere: or(
				eq(knowledgeDocuments.status, "failed"),
				lt(knowledgeDocuments.leaseExpiresAt, now),
				and(
					isNull(knowledgeDocuments.leaseExpiresAt),
					params.force
						? and(
								ne(knowledgeDocuments.status, "queued"),
								ne(knowledgeDocuments.status, "extracting")
							)
						: eq(knowledgeDocuments.status, "unavailable")
				)
			),
		})
		.returning({ id: knowledgeDocuments.id });

	if (!doc) {
		return null;
	}

	if (env.NODE_ENV !== "test") {
		dispatchUploadExtraction({
			documentId: doc.id,
			organizationId: params.organizationId,
			reason: params.reason,
		});
	}

	return {
		documentId: doc.id,
		status: "extracting",
	};
}
