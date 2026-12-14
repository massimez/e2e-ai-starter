import { db } from "@workspace/db";
import {
	billingOrder,
	invitation,
	notification,
	notificationDedupe,
	storageObjectDeletions,
	uploads,
	verification,
} from "@workspace/db/schema";
import {
	type RetentionJobData,
	retentionJobDataSchema,
} from "@workspace/shared/queues";
import { type Job, UnrecoverableError } from "bullmq";
import { and, eq, isNotNull, isNull, lt, sql } from "drizzle-orm";
import { env } from "../../env";
import { logInfo } from "../../lib/logger";

export {
	RETENTION_QUEUE_NAME,
	type RetentionJobData,
} from "@workspace/shared/queues";

const MS_PER_HOUR = 60 * 60 * 1000;
const MS_PER_DAY = 24 * MS_PER_HOUR;
const INVITATION_ARCHIVE_DAYS = 30;
// Exceeds Stripe's 24h checkout expiry + 72h webhook retry window (96h)
const STALE_BILLING_ORDER_HOURS = 120;
const OBJECT_DELETION_INSERT_BATCH_SIZE = 1000;

export interface RetentionCleanupSummary {
	abandonedUploadsMarkedFailed: number;
	expiredAuditLogsDeleted: number;
	expiredInvitationsDeleted: number;
	expiredInvitationsMarked: number;
	expiredNotificationDedupeDeleted: number;
	expiredVerificationsDeleted: number;
	oldReadNotificationsDeleted: number;
	ranAt: string;
	stalePendingBillingOrdersCanceled: number;
}

export interface RunDataRetentionOptions {
	auditRetentionDays?: number;
	notificationRetentionDays?: number;
	now?: Date;
}

async function pruneExpiredInvitations(
	now: Date,
	invitationDeleteCutoff: Date
) {
	const marked = await db
		.update(invitation)
		.set({ status: "expired" })
		.where(
			and(eq(invitation.status, "pending"), lt(invitation.expiresAt, now))
		);
	const deleted = await db
		.delete(invitation)
		.where(
			and(
				eq(invitation.status, "expired"),
				lt(invitation.expiresAt, invitationDeleteCutoff)
			)
		);
	return { deleted: deleted.count ?? 0, marked: marked.count ?? 0 };
}

async function markAbandonedUploads(
	abandonedUploadCutoff: Date,
	now: Date
): Promise<number> {
	return await db.transaction(async (tx) => {
		const failedRows = await tx
			.update(uploads)
			.set({ status: "failed" })
			.where(
				and(
					eq(uploads.status, "pending"),
					isNull(uploads.deletedAt),
					lt(uploads.expiresAt, abandonedUploadCutoff)
				)
			)
			.returning({
				bucket: uploads.bucket,
				fileKey: uploads.fileKey,
				id: uploads.id,
			});

		for (
			let i = 0;
			i < failedRows.length;
			i += OBJECT_DELETION_INSERT_BATCH_SIZE
		) {
			const batch = failedRows.slice(i, i + OBJECT_DELETION_INSERT_BATCH_SIZE);
			// biome-ignore lint/performance/noAwaitInLoops: bounded sequential batches keep Postgres bind parameters under 65535
			await tx
				.insert(storageObjectDeletions)
				.values(
					batch.map((row) => ({
						bucket: row.bucket,
						dueAt: now,
						fileKey: row.fileKey,
						uploadId: row.id,
					}))
				)
				.onConflictDoNothing({
					target: storageObjectDeletions.uploadId,
				});
		}

		return failedRows.length;
	});
}

function cancelStaleBillingOrders(staleBillingOrderCutoff: Date) {
	return db
		.update(billingOrder)
		.set({ status: "canceled" })
		.where(
			and(
				eq(billingOrder.status, "pending"),
				lt(billingOrder.createdAt, staleBillingOrderCutoff)
			)
		);
}

/**
 * Runs deterministic ISO 27001 A.8.10 / A.5.33 data retention cleanup across
 * verification tokens, invitations, abandoned uploads, old read notifications,
 * expired audit logs, and stale pending billing orders.
 */
export async function runDataRetentionCleanup(
	options: RunDataRetentionOptions = {}
): Promise<RetentionCleanupSummary> {
	const now = options.now ?? new Date();
	const auditRetentionDays =
		options.auditRetentionDays ?? env.AUDIT_RETENTION_DAYS;
	const notificationRetentionDays =
		options.notificationRetentionDays ?? env.NOTIFICATION_RETENTION_DAYS;

	const invitationDeleteCutoff = new Date(
		now.getTime() - INVITATION_ARCHIVE_DAYS * MS_PER_DAY
	);
	const abandonedUploadCutoff = new Date(now.getTime() - MS_PER_HOUR);
	const staleBillingOrderCutoff = new Date(
		now.getTime() - STALE_BILLING_ORDER_HOURS * MS_PER_HOUR
	);
	const notificationCutoff = new Date(
		now.getTime() - notificationRetentionDays * MS_PER_DAY
	);

	const [
		deletedVerifications,
		invitationCounts,
		failedUploads,
		deletedNotifications,
		deletedNotificationDedupe,
		auditPruneRows,
		canceledBillingOrders,
	] = await Promise.all([
		// 1. Delete expired verification tokens
		db.delete(verification).where(lt(verification.expiresAt, now)),

		pruneExpiredInvitations(now, invitationDeleteCutoff),

		markAbandonedUploads(abandonedUploadCutoff, now),

		// 4. Prune old read notifications beyond NOTIFICATION_RETENTION_DAYS
		db
			.delete(notification)
			.where(
				and(
					eq(notification.isRead, true),
					lt(notification.createdAt, notificationCutoff)
				)
			),

		// 5. Prune expired notification deduplication entries
		db
			.delete(notificationDedupe)
			.where(
				and(
					isNotNull(notificationDedupe.expiresAt),
					lt(notificationDedupe.expiresAt, now)
				)
			),

		// 6. Prune expired audit_log rows via SECURITY DEFINER function (enforces 30-day floor)
		db.execute<{ deleted_count: number | string }>(
			sql`SELECT public.prune_expired_audit_logs(${auditRetentionDays}::integer) AS deleted_count`
		),

		cancelStaleBillingOrders(staleBillingOrderCutoff),
	]);

	const summary: RetentionCleanupSummary = {
		abandonedUploadsMarkedFailed: failedUploads,
		expiredAuditLogsDeleted: Number(auditPruneRows[0]?.deleted_count ?? 0),
		expiredInvitationsDeleted: invitationCounts.deleted,
		expiredInvitationsMarked: invitationCounts.marked,
		expiredNotificationDedupeDeleted: deletedNotificationDedupe.count ?? 0,
		expiredVerificationsDeleted: deletedVerifications.count ?? 0,
		oldReadNotificationsDeleted: deletedNotifications.count ?? 0,
		ranAt: now.toISOString(),
		stalePendingBillingOrdersCanceled: canceledBillingOrders.count ?? 0,
	};

	logInfo("RetentionWorker", "Completed data retention cleanup", {
		...summary,
		auditRetentionDays,
		notificationRetentionDays,
	});

	return summary;
}

export async function processRetentionJob(
	job: Job<RetentionJobData>
): Promise<RetentionCleanupSummary> {
	const parsed = retentionJobDataSchema.safeParse(job.data ?? {});
	if (!parsed.success) {
		throw new UnrecoverableError(
			`Invalid retention job payload: ${parsed.error.message}`
		);
	}

	logInfo("RetentionWorker", "Starting data retention job", {
		jobId: job.id,
		triggeredBy: parsed.data.triggeredBy,
	});

	return await runDataRetentionCleanup();
}
