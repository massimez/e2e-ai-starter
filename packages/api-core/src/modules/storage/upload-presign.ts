import { logError } from "@workspace/shared/logger";
import {
	normalizeStorageContentType,
	STORAGE_CONFIG,
} from "@workspace/shared/storage";
import { env } from "../../env";
import { AppError, NotFoundError, ValidationError } from "../../lib/errors";
import {
	formatBytes,
	generateStorageKey,
	isAllowedContentType,
	isValidFileSize,
} from "../../lib/storage";
import { getPlatformSettingsWithFallback } from "../admin/settings/service";
import { assertQuotaFits, getPrivateFileProxyUrl } from "./helpers";
import type { StorageRepository } from "./repository";
import {
	ensureDevBucketExists,
	presignPutObject,
	requireS3Credentials,
} from "./s3";
import type { PresignUploadInput } from "./schema";

async function validatePresignInput(
	repository: StorageRepository,
	organizationId: string,
	input: PresignUploadInput
) {
	if (!isAllowedContentType(input.contentType)) {
		throw new ValidationError(
			`Content-Type "${input.contentType}" is not permitted.`,
			"contentType"
		);
	}

	if (!isValidFileSize(input.size)) {
		throw new ValidationError(
			`File size must be a positive integer up to ${formatBytes(STORAGE_CONFIG.MAX_FILE_SIZE)}.`,
			"size"
		);
	}

	if (input.folderId) {
		const folderId = await repository.findFolderId(
			organizationId,
			input.folderId
		);
		if (!folderId) {
			throw new NotFoundError("Folder", "folderId");
		}
	}
}

async function signPendingUpload(
	input: PresignUploadInput,
	fileKey: string,
	organizationId: string
): Promise<string> {
	requireS3Credentials();

	await ensureDevBucketExists();

	try {
		return await presignPutObject({
			contentLength: input.size,
			contentType: input.contentType,
			expiresIn: STORAGE_CONFIG.PRESIGN_EXPIRY_SECONDS,
			fileKey,
		});
	} catch (error) {
		logError("presignUpload:S3Signer", error, { organizationId });
		throw new AppError("Failed to generate storage upload URL", {
			cause: error,
			code: "STORAGE_UNAVAILABLE",
			statusCode: 503,
		});
	}
}

export async function presignUpload(
	repository: StorageRepository,
	params: {
		input: PresignUploadInput;
		organizationId: string;
		userId: string;
	}
) {
	const { input, organizationId, userId } = params;

	await validatePresignInput(repository, organizationId, input);

	const now = new Date();
	const [preflightQuota, settings] = await Promise.all([
		repository.getQuotaSnapshot(organizationId, now),
		getPlatformSettingsWithFallback(),
	]);
	assertQuotaFits({
		additionalBytes: input.size,
		defaultStorageLimitBytes: settings.defaultStorageLimitBytes,
		limit: preflightQuota.limit,
		pendingReservedBytes: preflightQuota.pendingReservedBytes,
	});

	const fileKey = generateStorageKey({
		entityId: input.folderId ?? null,
		entityType: "uploads",
		fileName: input.fileName,
		organizationId,
	});

	const expiresAt = new Date(
		Date.now() + STORAGE_CONFIG.PRESIGN_EXPIRY_SECONDS * 1000
	);

	const uploadUrl = await signPendingUpload(input, fileKey, organizationId);

	const created = await repository.transaction(async (tx) => {
		const lockedLimit = await tx.ensureAndLockStorageLimit(organizationId);
		const pendingReservedBytes = await tx.getPendingReservedBytes(
			organizationId,
			now
		);
		assertQuotaFits({
			additionalBytes: input.size,
			limit: lockedLimit,
			pendingReservedBytes,
		});

		return await tx.insertPendingUpload({
			bucket: env.S3_BUCKET,
			contentType: normalizeStorageContentType(input.contentType),
			createdBy: userId,
			expiresAt,
			fileKey,
			folderId: input.folderId ?? null,
			metadata: {
				...(input.metadata ?? {}),
				originalName: input.fileName,
			},
			organizationId,
			size: input.size,
			status: "pending",
			updatedBy: userId,
			userId,
		});
	});

	const fileUrl = getPrivateFileProxyUrl(created.id);

	return {
		expiresAt: expiresAt.toISOString(),
		fileKey,
		fileUrl,
		publicUrl: fileUrl,
		uploadId: created.id,
		url: uploadUrl,
	};
}
