import { logError } from "@workspace/shared/logger";
import {
	isRagIndexableContentType,
	type KnowledgeIndexStatus,
	STORAGE_CONFIG,
} from "@workspace/shared/storage";
import { buildPaginationMeta } from "../../http/responses";
import { AppError, NotFoundError, ValidationError } from "../../lib/errors";
import {
	deleteUploadKnowledge,
	isKnowledgeIndexingEnabled,
	scheduleUploadExtractionHook,
} from "../../lib/hooks";
import { formatBytes } from "../../lib/storage";
import { getPlatformSettingsWithFallback } from "../admin/settings/service";
import {
	escapeIlikePattern,
	getPrivateFileProxyUrl,
	requireCommittedUpload,
	resolveFilePresentation,
} from "./helpers";
import { deleteS3ObjectWithRetry } from "./object-deletion";
import type { StorageRepository } from "./repository";
import {
	getS3ObjectStream,
	isS3NotFoundError,
	presignGetObject,
	requireS3Credentials,
} from "./s3";
import type { ListUploadsQuery, UpdateUploadInput } from "./schema";
import { commitUploads } from "./upload-commit";
import { presignUpload } from "./upload-presign";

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

	await Promise.allSettled([
		deleteS3ObjectWithRetry(deletedBucket, deletedFileKey, deletedId),
		deleteUploadKnowledge({
			organizationId,
			uploadId: deletedId,
		}).catch((error) => {
			logError("deleteUpload:KnowledgeCleanup", error, {
				organizationId,
				uploadId: deletedId,
			});
		}),
	]);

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
	const [record, settings] = await Promise.all([
		repository.getStorageLimit(organizationId),
		getPlatformSettingsWithFallback(),
	]);
	const currentUsage = record?.currentUsage ?? 0;
	const storageLimit =
		record?.storageLimit ?? settings.defaultStorageLimitBytes;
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
	requireS3Credentials();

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

	if (!isKnowledgeIndexingEnabled()) {
		return {
			errorMessage: "Embedding provider API key is not configured.",
			status: "unavailable" as const,
		};
	}

	await scheduleUploadExtractionHook({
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

	const offset = (query.page - 1) * query.limit;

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
		pagination: buildPaginationMeta({
			itemCount: items.length,
			limit: query.limit,
			offset,
			page: query.page,
			total,
		}),
	};
}

async function getUploadFileStream(
	repository: StorageRepository,
	params: {
		id: string;
		organizationId: string;
	}
) {
	requireS3Credentials();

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

async function updateUpload(
	repository: StorageRepository,
	params: {
		id: string;
		input: UpdateUploadInput;
		organizationId: string;
		userId?: string;
	}
) {
	const { id, input, organizationId, userId } = params;
	const existing = await requireCommittedUpload(repository, organizationId, id);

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
}

export function createUploadService(repository: StorageRepository) {
	return {
		commitUploads: commitUploads.bind(null, repository),
		deleteUpload: deleteUpload.bind(null, repository),
		getStorageUsage: getStorageUsage.bind(null, repository),
		getUploadFileStream: getUploadFileStream.bind(null, repository),
		getUploadSignedDownloadUrl: getUploadSignedDownloadUrl.bind(
			null,
			repository
		),
		indexUploadKnowledge: indexUploadKnowledge.bind(null, repository),
		listUploads: listUploads.bind(null, repository),
		presignUpload: presignUpload.bind(null, repository),
		updateUpload: updateUpload.bind(null, repository),
	};
}
