import { logError } from "@workspace/shared/logger";
import {
	isRagIndexableContentType,
	type KnowledgeIndexStatus,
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
import { isSemanticRecallEnabled } from "../ai/runtime";
import { scheduleUploadExtraction } from "../knowledge/extract";
import { deleteS3ObjectWithRetry } from "./folders";
import {
	assertQuotaFits,
	escapeIlikePattern,
	getPrivateFileProxyUrl,
	requireCommittedUpload,
	resolveFilePresentation,
} from "./helpers";
import type { StorageRepository, UploadRow } from "./repository";
import {
	ensureDevBucketExists,
	getS3ObjectStream,
	hasConfiguredS3Credentials,
	headS3Object,
	isS3NotFoundError,
	presignGetObject,
	presignPutObject,
} from "./s3";
import type {
	CommitUploadsInput,
	ListUploadsQuery,
	PresignUploadInput,
	UpdateUploadInput,
} from "./schema";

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
	return verifiedSizes.reduce((sum, sz) => sum + sz, 0);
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
			scheduleUploadExtraction({
				organizationId,
				reason: "commit",
				uploadId: row.id,
			}).catch((error) => {
				logError("commitUploads:ScheduleExtraction", error, {
					organizationId,
					uploadId: row.id,
				});
			})
		)
	);
}

async function commitUploads(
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

		const lockedLimit = await tx.ensureAndLockStorageLimit(organizationId);
		const currentUsage = lockedLimit?.currentUsage ?? 0;
		const storageLimit =
			lockedLimit?.storageLimit ?? STORAGE_CONFIG.BYTES_PER_GB;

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

async function deleteUpload(
	repository: StorageRepository,
	params: {
		fileKey?: string;
		id?: string;
		organizationId: string;
		userId?: string;
	}
) {
	const { fileKey, id, organizationId, userId } = params;
	if (!(id || fileKey)) {
		throw new ValidationError("Upload identifier is required");
	}
	const now = new Date();

	const { deletedBucket, deletedFileKey, deletedId } =
		await repository.transaction(async (tx) => {
			const existing = await tx.findLockedUploadByFilter({
				fileKey,
				id,
				organizationId,
			});

			if (!existing) {
				throw new NotFoundError("File not found or unauthorized");
			}

			const [deleted] = await tx.softDeleteUploadsByIds(
				organizationId,
				[existing.id],
				now,
				userId
			);

			if (deleted?.size && deleted.status === "committed") {
				await tx.decrementStorageUsage(organizationId, deleted.size, now);
			}

			return {
				deletedBucket: existing.bucket,
				deletedFileKey: existing.fileKey,
				deletedId: existing.id,
			};
		});

	await deleteS3ObjectWithRetry(deletedBucket, deletedFileKey, deletedId);

	return {
		fileKey: deletedFileKey,
		id: deletedId,
		success: true,
	};
}

async function getStorageUsage(
	repository: StorageRepository,
	organizationId: string
) {
	const record = await repository.getStorageLimit(organizationId);
	const currentUsage = record?.currentUsage ?? 0;
	const storageLimit = record?.storageLimit ?? STORAGE_CONFIG.BYTES_PER_GB;
	const availableSpace = Math.max(0, storageLimit - currentUsage);
	const usagePercent =
		storageLimit > 0
			? Math.min(100, Math.round((currentUsage / storageLimit) * 100))
			: 0;

	return {
		availableSpace,
		currentUsage,
		formattedCurrentUsage: formatBytes(currentUsage),
		formattedStorageLimit: formatBytes(storageLimit),
		storageLimit,
		usagePercent,
	};
}

async function getUploadSignedDownloadUrl(
	repository: StorageRepository,
	params: {
		id: string;
		organizationId: string;
	}
) {
	if (!hasConfiguredS3Credentials()) {
		throw new AppError(
			"Object storage credentials are not configured",
			503,
			"STORAGE_UNAVAILABLE"
		);
	}

	const record = await requireCommittedUpload(
		repository,
		params.organizationId,
		params.id
	);

	const { contentType, disposition } = resolveFilePresentation(
		record.fileKey,
		record.contentType,
		record.metadata?.originalName
	);

	let url: string;
	try {
		url = await presignGetObject({
			bucket: record.bucket,
			contentDisposition: disposition,
			contentType,
			expiresIn: STORAGE_CONFIG.DOWNLOAD_URL_EXPIRY_SECONDS,
			fileKey: record.fileKey,
		});
	} catch (error) {
		logError("getUploadSignedDownloadUrl:S3Signer", error, {
			fileKey: record.fileKey,
			organizationId: params.organizationId,
		});
		throw new AppError("Failed to generate storage download URL", {
			cause: error,
			code: "STORAGE_UNAVAILABLE",
			statusCode: 503,
		});
	}

	return {
		expiresIn: STORAGE_CONFIG.DOWNLOAD_URL_EXPIRY_SECONDS,
		url,
	};
}

async function indexUploadKnowledge(
	repository: StorageRepository,
	params: { id: string; organizationId: string }
) {
	const record = await requireCommittedUpload(
		repository,
		params.organizationId,
		params.id
	);
	if (!isRagIndexableContentType(record.contentType)) {
		throw new ValidationError(
			"Only PDF, Markdown, plain text, CSV, and JSON files can be indexed for AI knowledge search",
			"contentType"
		);
	}

	if (!isSemanticRecallEnabled()) {
		return {
			errorMessage: "Embedding provider API key is not configured.",
			status: "unavailable" as const,
		};
	}

	await scheduleUploadExtraction({
		force: true,
		organizationId: params.organizationId,
		reason: "retry",
		uploadId: record.id,
	});

	return { errorMessage: null, status: "accepted" as const };
}

async function listUploads(
	repository: StorageRepository,
	params: {
		organizationId: string;
		query: ListUploadsQuery;
	}
) {
	const { organizationId, query } = params;
	const escapedSearch = query.search
		? escapeIlikePattern(query.search)
		: undefined;

	const { items, total } = await repository.listUploads({
		escapedSearch,
		organizationId,
		query,
	});

	const totalPages = Math.max(1, Math.ceil(total / query.limit));

	return {
		items: items.map(({ knowledgeDoc, ...item }) => {
			const fileUrl = getPrivateFileProxyUrl(item.id);
			const isIndexable =
				item.status === "committed" &&
				isRagIndexableContentType(item.contentType);
			const fallbackStatus: KnowledgeIndexStatus | null = isIndexable
				? "extracting"
				: null;
			const ragStatus = knowledgeDoc?.status ?? fallbackStatus;
			return {
				...item,
				fileUrl,
				publicUrl: fileUrl,
				ragChunkCount: knowledgeDoc?.chunkCount ?? 0,
				ragErrorMessage: knowledgeDoc?.errorMessage ?? null,
				ragIndexedAt: knowledgeDoc?.indexedAt
					? knowledgeDoc.indexedAt.toISOString()
					: null,
				ragStatus,
			};
		}),
		pagination: {
			hasMore: query.page < totalPages,
			limit: query.limit,
			page: query.page,
			total,
			totalPages,
		},
	};
}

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
	if (!hasConfiguredS3Credentials()) {
		throw new AppError(
			"Object storage credentials are not configured",
			503,
			"STORAGE_UNAVAILABLE"
		);
	}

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

async function presignUpload(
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
	const preflightQuota = await repository.getQuotaSnapshot(organizationId, now);
	assertQuotaFits({
		additionalBytes: input.size,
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

async function fetchUploadFileStream(
	repository: StorageRepository,
	params: {
		id: string;
		organizationId: string;
	}
) {
	const record = await requireCommittedUpload(
		repository,
		params.organizationId,
		params.id
	);

	const { contentType, downloadDisposition } = resolveFilePresentation(
		record.fileKey,
		record.contentType,
		record.metadata?.originalName
	);

	try {
		const stream = await getS3ObjectStream({
			bucket: record.bucket,
			fileKey: record.fileKey,
		});
		if (!stream) {
			throw new NotFoundError("File content");
		}
		return {
			contentType,
			disposition: downloadDisposition,
			stream,
		};
	} catch (error) {
		if (error instanceof AppError) {
			throw error;
		}
		if (isS3NotFoundError(error)) {
			throw new NotFoundError("File", { cause: error });
		}
		logError("getUploadFileStream", error, { fileKey: record.fileKey });
		throw new AppError("Failed to retrieve file from storage", {
			cause: error,
			code: "STORAGE_UNAVAILABLE",
			statusCode: 502,
		});
	}
}

export function createUploadService(repository: StorageRepository) {
	return {
		commitUploads: commitUploads.bind(null, repository),

		deleteUpload: deleteUpload.bind(null, repository),

		getStorageUsage: getStorageUsage.bind(null, repository),

		getUploadFileStream: fetchUploadFileStream.bind(null, repository),

		getUploadSignedDownloadUrl: getUploadSignedDownloadUrl.bind(
			null,
			repository
		),

		indexUploadKnowledge: indexUploadKnowledge.bind(null, repository),

		listUploads: listUploads.bind(null, repository),

		presignUpload: presignUpload.bind(null, repository),

		async updateUpload(params: {
			id: string;
			input: UpdateUploadInput;
			organizationId: string;
			userId?: string;
		}) {
			const { id, input, organizationId, userId } = params;
			const existing = await requireCommittedUpload(
				repository,
				organizationId,
				id
			);

			if (input.folderId !== undefined && input.folderId !== null) {
				const targetFolderId = await repository.findFolderId(
					organizationId,
					input.folderId
				);
				if (!targetFolderId) {
					throw new NotFoundError("Folder", "folderId");
				}
			}

			const updated = await repository.updateUpload({
				id: existing.id,
				metadataPatch:
					input.fileName === undefined
						? undefined
						: { originalName: input.fileName },
				organizationId,
				updates: {
					folderId: input.folderId,
					updatedAt: new Date(),
					updatedBy: userId ?? null,
				},
			});

			if (!updated) {
				throw new NotFoundError("File");
			}

			const fileUrl = getPrivateFileProxyUrl(updated.id);
			return {
				...updated,
				fileUrl,
				publicUrl: fileUrl,
			};
		},
	};
}
