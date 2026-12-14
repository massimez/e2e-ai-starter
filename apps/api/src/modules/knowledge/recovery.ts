import type { knowledgeDocuments } from "@workspace/db/schema";

export const MAX_KNOWLEDGE_ATTEMPTS = 3;

type StaleDocument = Pick<
	typeof knowledgeDocuments.$inferSelect,
	"id" | "organizationId" | "status" | "attempts"
>;
type SweepTarget = Pick<StaleDocument, "id" | "organizationId">;

export function partitionStaleDocuments(documents: readonly StaleDocument[]) {
	const toExtract: SweepTarget[] = [];
	const toEnqueue: SweepTarget[] = [];
	const failedIds: string[] = [];
	for (const { id, organizationId, status, attempts } of documents) {
		// A queued document can be waiting on a busy worker without a failed attempt.
		if (status !== "queued" && attempts >= MAX_KNOWLEDGE_ATTEMPTS) {
			failedIds.push(id);
		} else if (status === "extracting") {
			toExtract.push({ id, organizationId });
		} else {
			toEnqueue.push({ id, organizationId });
		}
	}
	return { failedIds, toEnqueue, toExtract };
}
