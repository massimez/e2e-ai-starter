import { logError } from "@workspace/shared/logger";
import {
	isRagIndexableContentType,
	normalizeStorageContentType,
	STORAGE_CONFIG,
} from "@workspace/shared/storage";
import { AppError, NotFoundError, ValidationError } from "../../lib/errors";
import { scheduleUploadExtractionHook } from "../../lib/hooks";
import { formatBytes, isAllowedContentType } from "../../lib/storage";
import { getPlatformSettingsWithFallback } from "../admin/settings/service";
import { getPrivateFileProxyUrl } from "./helpers";
import type { StorageRepository, UploadRow } from "./repository";
import { headS3Object, isS3NotFoundError } from "./s3";
import type { CommitUploadsInput } from "./schema";

async function verifyUploadedObject(uploadRow: UploadRow): Promise<number> {
	try {
		const head = await headS3Object({
			bucket: uploadRow.bucket,
			fileKey: uploadRow.fileKey,
		});

		const actualSize = Number(head.ContentLength ?? 0);
		if (actualSize <= 0 || actualSize > STORAGE_CONFIG.MAX_FILE_SIZE) {
			throw new ValidationError(
				`Invalid uploaded object size for ${uploadRow.fileKey}`,
				"fileKeys"
			);
		}
		if (uploadRow.size !== null && actualSize !== uploadRow.size) {
			throw new ValidationError(
				`Uploaded size (${actualSize}) does not match declared size (${uploadRow.size})`,
				"fileKeys"
			);
		}
		const actualContentType = normalizeStorageContentType(head.ContentType);
		const expectedContentType = normalizeStorageContentType(
			uploadRow.contentType
		);

		if (!(actualContentType && isAllowedContentType(actualContentType))) {
			throw new ValidationError(
				`Uploaded Content-Type is missing or not allowed for ${uploadRow.fileKey}`,
				"contentType"
			);
		}
		if (expectedContentType && actualContentType !== expectedContentType) {
			throw new ValidationError(
				`Uploaded Content-Type (${actualContentType}) does not match declared Content-Type (${expectedContentType})`,
				"contentType"
			);
		}
		return actualSize;
	} catch (error) {
		if (error instanceof AppError) {
			throw error;
		}
		if (isS3NotFoundError(error)) {
			throw new ValidationError(
				`Object has not been uploaded to storage: ${uploadRow.fileKey}`,
				{ cause: error, field: "fileKeys" }
			);
		}
		logError("commitUploads:HeadObject", error, { fileKey: uploadRow.fileKey });
		throw new AppError("Failed to verify uploaded object", {
			cause: error,
			code: "STORAGE_UNAVAILABLE",
			statusCode: 502,
		});
	}
}

async function verifyPendingUploads(
	repository: StorageRepository,
	organizationId: string,
	uniqueKeys: string[],
	now: Date
) {
	// Pre-fetch outside lock to verify existence and run HeadObject checks before DB row locks
	const pendingPreview = await repository.findPendingUploadsByKeys(
		organizationId,
		uniqueKeys
	);

	if (pendingPreview.length !== uniqueKeys.length) {
		throw new NotFoundError(
			"One or more pending uploads not found or already committed"
		);
	}

	for (const row of pendingPreview) {
		if (row.expiresAt && row.expiresAt <= now) {
			throw new ValidationError(
				`Presigned upload expired for ${row.fileKey}`,
				"fileKeys"
			);
		}
	}

	const verifiedSizes = await Promise.all(
		pendingPreview.map((row) => verifyUploadedObject(row))
	);
	return verifiedSizes.reduce((sum, size) => sum + size, 0);
}

async function scheduleCommittedUploads(
	organizationId: string,
	result: readonly Pick<UploadRow, "id" | "contentType">[]
) {
	// Auto-schedule background RAG extraction for committed indexable files.
	// Never fail the upload commit if scheduling encounters an error; the sweeper recovers.
	const indexableRows = result.filter((row) =>
		isRagIndexableContentType(row.contentType)
	);
	await Promise.allSettled(
		indexableRows.map((row) =>
			scheduleUploadExtractionHook({
				organizationId,
				reason: "commit",
				uploadId: row.id,
			}).catch((error: unknown) => {
				logError("commitUploads:ScheduleExtraction", error, {
					organizationId,
					uploadId: row.id,
				});
			})
		)
	);
}

export async function commitUploads(
	repository: StorageRepository,
	params: {
		input: CommitUploadsInput;
		organizationId: string;
		userId?: string;
	}
) {
	const { input, organizationId, userId } = params;
	const uniqueKeys = Array.from(new Set(input.fileKeys));
	const now = new Date();

	const totalVerifiedBytes = await verifyPendingUploads(
		repository,
		organizationId,
		uniqueKeys,
		now
	);

	const result = await repository.transaction(async (tx) => {
		const lockedUploads = await tx.findLockedPendingUploads({
			fileKeys: uniqueKeys,
			now,
			organizationId,
		});

		if (lockedUploads.length !== uniqueKeys.length) {
			throw new NotFoundError(
				"One or more pending uploads expired or were already committed"
			);
		}

		const [lockedLimit, settings] = await Promise.all([
			tx.ensureAndLockStorageLimit(organizationId),
			getPlatformSettingsWithFallback(),
		]);
		const currentUsage = lockedLimit?.currentUsage ?? 0;
		const storageLimit =
			lockedLimit?.storageLimit ?? settings.defaultStorageLimitBytes;

		if (currentUsage + totalVerifiedBytes > storageLimit) {
			throw new ValidationError(
				`Storage quota exceeded. Used ${formatBytes(currentUsage)} of ${formatBytes(storageLimit)}.`,
				{ code: "STORAGE_QUOTA_EXCEEDED", field: "size" }
			);
		}

		const updatedRows = await tx.commitPendingUploads({
			fileKeys: uniqueKeys,
			now,
			organizationId,
			updatedBy: userId,
		});

		if (updatedRows.length !== uniqueKeys.length) {
			throw new ValidationError(
				"Concurrent upload commit conflict",
				"fileKeys"
			);
		}

		await tx.incrementStorageUsage(organizationId, totalVerifiedBytes, now);

		return updatedRows;
	});

	await scheduleCommittedUploads(organizationId, result);

	return {
		committedCount: result.length,
		fileKeys: uniqueKeys,
		items: result.map((row) => ({
			fileKey: row.fileKey,
			fileUrl: getPrivateFileProxyUrl(row.id),
			id: row.id,
		})),
	};
}
