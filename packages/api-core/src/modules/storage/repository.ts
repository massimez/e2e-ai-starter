import { db } from "@workspace/db";
import {
	knowledgeDocuments,
	organizationStorageLimits,
	storageFolders,
	storageObjectDeletions,
	uploads,
} from "@workspace/db/schema";
import {
	IMAGE_UPLOAD_CONTENT_TYPES,
	STORAGE_CONFIG,
} from "@workspace/shared/storage";
import {
	and,
	asc,
	count,
	desc,
	eq,
	gt,
	inArray,
	isNull,
	lte,
	or,
	type SQL,
	sql,
} from "drizzle-orm";
import { AppError, ConflictError, isPgErrorCode } from "../../lib/errors";
import { withActiveOrg } from "../../lib/tenant";
import type { ListUploadsQuery } from "./schema";

const normalizedUploadContentType = sql`lower(btrim(split_part(${uploads.contentType}, ';', 1)))`;

export const indexableUploadContentType = inArray(
	normalizedUploadContentType,
	STORAGE_CONFIG.RAG_INDEXABLE_CONTENT_TYPES
);

/**
 * Computes the earliest safe cleanup time. The row must outlive the presigned
 * PUT window because a replayed upload can recreate the key after an earlier
 * delete; callers must not remove it before `dueAt`.
 */
function pendingObjectDeletion(row: UploadRow, deletedAt: Date) {
	return {
		uploadId: row.id,
		bucket: row.bucket,
		fileKey: row.fileKey,
		dueAt: new Date(
			Math.max(
				row.expiresAt?.getTime() ?? 0,
				deletedAt.getTime() + STORAGE_CONFIG.PRESIGN_EXPIRY_SECONDS * 1000
			)
		),
	};
}

export type UploadRow = typeof uploads.$inferSelect;
export type UploadInsert = typeof uploads.$inferInsert;
export type StorageLimitRow = typeof organizationStorageLimits.$inferSelect;

function getStorageLimitRow(
	executor: Pick<typeof db, "select">,
	organizationId: string
): Promise<StorageLimitRow[]> {
	return executor
		.select()
		.from(organizationStorageLimits)
		.where(eq(organizationStorageLimits.organizationId, organizationId))
		.limit(1);
}

async function getPendingReservedBytesFromExecutor(
	executor: Pick<typeof db, "select">,
	organizationId: string,
	now: Date
): Promise<number> {
	const [pendingRow] = await executor
		.select({
			reservedBytes: sql<number>`COALESCE(SUM(${uploads.size}), 0)`,
		})
		.from(uploads)
		.where(
			withActiveOrg(
				uploads,
				organizationId,
				eq(uploads.status, "pending"),
				or(isNull(uploads.expiresAt), gt(uploads.expiresAt, now))
			)
		);
	return Number(pendingRow?.reservedBytes ?? 0);
}

async function commitPendingUploads(
	tx: typeof db,
	params: {
		fileKeys: string[];
		now: Date;
		organizationId: string;
		updatedBy?: string;
	}
) {
	return await tx
		.update(uploads)
		.set({
			status: "committed",
			updatedAt: params.now,
			updatedBy: params.updatedBy ?? null,
		})
		.where(
			withActiveOrg(
				uploads,
				params.organizationId,
				inArray(uploads.fileKey, params.fileKeys),
				eq(uploads.status, "pending")
			)
		)
		.returning();
}

async function decrementStorageUsage(
	tx: typeof db,
	organizationId: string,
	bytes: number,
	now: Date
): Promise<void> {
	await tx
		.update(organizationStorageLimits)
		.set({
			currentUsage: sql`GREATEST(0, ${organizationStorageLimits.currentUsage} - ${bytes})`,
			updatedAt: now,
		})
		.where(eq(organizationStorageLimits.organizationId, organizationId));
}

async function ensureAndLockStorageLimit(
	tx: typeof db,
	organizationId: string
) {
	await tx
		.insert(organizationStorageLimits)
		.values({
			currentUsage: 0,
			organizationId,
		})
		.onConflictDoNothing({
			target: organizationStorageLimits.organizationId,
		});

	const [lockedLimit] = await tx
		.select()
		.from(organizationStorageLimits)
		.where(eq(organizationStorageLimits.organizationId, organizationId))
		.for("update");
	return lockedLimit ?? null;
}

async function findFolderSummaries(tx: typeof db, organizationId: string) {
	return await tx
		.select({
			id: storageFolders.id,
			parentId: storageFolders.parentId,
		})
		.from(storageFolders)
		.where(withActiveOrg(storageFolders, organizationId));
}

async function findLockedPendingUploads(
	tx: typeof db,
	params: {
		fileKeys: string[];
		now: Date;
		organizationId: string;
	}
) {
	return await tx
		.select()
		.from(uploads)
		.where(
			withActiveOrg(
				uploads,
				params.organizationId,
				inArray(uploads.fileKey, params.fileKeys),
				eq(uploads.status, "pending"),
				or(isNull(uploads.expiresAt), gt(uploads.expiresAt, params.now))
			)
		)
		.orderBy(asc(uploads.id))
		.for("update");
}

async function findLockedUploadByFilter(
	tx: typeof db,
	params: {
		fileKey?: string;
		id?: string;
		organizationId: string;
	}
) {
	let filter: SQL | null = null;
	if (params.id) {
		filter = withActiveOrg(
			uploads,
			params.organizationId,
			eq(uploads.id, params.id)
		);
	} else if (params.fileKey) {
		filter = withActiveOrg(
			uploads,
			params.organizationId,
			eq(uploads.fileKey, params.fileKey)
		);
	}
	if (!filter) {
		return null;
	}
	const [existing] = await tx
		.select()
		.from(uploads)
		.where(filter)
		.for("update")
		.limit(1);
	return existing ?? null;
}

async function findLockedUploadsByFolderIds(
	tx: typeof db,
	organizationId: string,
	folderIds: string[]
) {
	if (folderIds.length === 0) {
		return [];
	}
	return await tx
		.select()
		.from(uploads)
		.where(
			withActiveOrg(
				uploads,
				organizationId,
				inArray(uploads.folderId, folderIds)
			)
		)
		.for("update");
}

async function getPendingReservedBytes(
	tx: typeof db,
	organizationId: string,
	now: Date
): Promise<number> {
	return await getPendingReservedBytesFromExecutor(tx, organizationId, now);
}

async function incrementStorageUsage(
	tx: typeof db,
	organizationId: string,
	bytes: number,
	now: Date
): Promise<void> {
	await tx
		.update(organizationStorageLimits)
		.set({
			currentUsage: sql`${organizationStorageLimits.currentUsage} + ${bytes}`,
			updatedAt: now,
		})
		.where(eq(organizationStorageLimits.organizationId, organizationId));
}

async function insertPendingUpload(tx: typeof db, values: UploadInsert) {
	const [inserted] = await tx.insert(uploads).values(values).returning();
	if (!inserted) {
		throw new AppError("Failed to create upload record", 500);
	}
	return inserted;
}

async function softDeleteFoldersByIds(
	tx: typeof db,
	organizationId: string,
	ids: string[],
	now: Date,
	updatedBy?: string
) {
	if (ids.length === 0) {
		return [];
	}
	return await tx
		.update(storageFolders)
		.set({
			deletedAt: now,
			updatedAt: now,
			updatedBy: updatedBy ?? null,
		})
		.where(
			withActiveOrg(
				storageFolders,
				organizationId,
				inArray(storageFolders.id, ids)
			)
		)
		.returning();
}

async function softDeleteUploadsByIds(
	tx: typeof db,
	organizationId: string,
	ids: string[],
	now: Date,
	updatedBy?: string
): Promise<UploadRow[]> {
	if (ids.length === 0) {
		return [];
	}
	const deleted = await tx
		.update(uploads)
		.set({
			deletedAt: now,
			updatedAt: now,
			updatedBy: updatedBy ?? null,
		})
		.where(withActiveOrg(uploads, organizationId, inArray(uploads.id, ids)))
		.returning();
	if (deleted.length === 0) {
		return [];
	}
	await tx
		.insert(storageObjectDeletions)
		.values(deleted.map((row) => pendingObjectDeletion(row, now)))
		.onConflictDoNothing({ target: storageObjectDeletions.uploadId });
	await tx.delete(knowledgeDocuments).where(
		and(
			eq(knowledgeDocuments.organizationId, organizationId),
			inArray(
				knowledgeDocuments.uploadId,
				deleted.map((row) => row.id)
			)
		)
	);
	return deleted;
}

function createDrizzleStorageTxRepository(tx: typeof db) {
	return {
		commitPendingUploads: commitPendingUploads.bind(null, tx),

		decrementStorageUsage: decrementStorageUsage.bind(null, tx),

		ensureAndLockStorageLimit: ensureAndLockStorageLimit.bind(null, tx),

		findFolderSummaries: findFolderSummaries.bind(null, tx),

		findLockedPendingUploads: findLockedPendingUploads.bind(null, tx),

		findLockedUploadByFilter: findLockedUploadByFilter.bind(null, tx),

		findLockedUploadsByFolderIds: findLockedUploadsByFolderIds.bind(null, tx),

		getPendingReservedBytes: getPendingReservedBytes.bind(null, tx),

		incrementStorageUsage: incrementStorageUsage.bind(null, tx),

		insertPendingUpload: insertPendingUpload.bind(null, tx),

		softDeleteFoldersByIds: softDeleteFoldersByIds.bind(null, tx),

		softDeleteUploadsByIds: softDeleteUploadsByIds.bind(null, tx),
	};
}

export type StorageTxRepository = ReturnType<
	typeof createDrizzleStorageTxRepository
>;

async function createFolder(
	database: typeof db,
	params: {
		createdBy?: string;
		name: string;
		organizationId: string;
		parentId: string | null;
	}
) {
	try {
		const [created] = await database
			.insert(storageFolders)
			.values({
				createdBy: params.createdBy ?? null,
				name: params.name,
				organizationId: params.organizationId,
				parentId: params.parentId,
				updatedBy: params.createdBy ?? null,
			})
			.returning();
		if (!created) {
			throw new AppError("Failed to create folder", 500);
		}
		return created;
	} catch (error) {
		if (isPgErrorCode(error, "23505")) {
			throw new ConflictError("A folder with this name already exists", {
				cause: error,
				code: "STORAGE_FOLDER_NAME_TAKEN",
				field: "name",
			});
		}
		throw error;
	}
}

async function findCommittedUploadIds(
	database: typeof db,
	organizationId: string,
	ids: string[]
) {
	if (ids.length === 0) {
		return [];
	}
	const rows = await database
		.select({ id: uploads.id })
		.from(uploads)
		.where(
			withActiveOrg(
				uploads,
				organizationId,
				inArray(uploads.id, ids),
				eq(uploads.status, "committed")
			)
		);
	return rows.map((row) => row.id);
}

async function findCommittedUploadById(
	database: typeof db,
	organizationId: string,
	id: string
) {
	const [record] = await database
		.select()
		.from(uploads)
		.where(
			withActiveOrg(
				uploads,
				organizationId,
				eq(uploads.id, id),
				eq(uploads.status, "committed")
			)
		)
		.limit(1);
	return record ?? null;
}

async function findFolderId(
	database: typeof db,
	organizationId: string,
	id: string
): Promise<string | null> {
	const [folder] = await database
		.select({ id: storageFolders.id })
		.from(storageFolders)
		.where(
			withActiveOrg(storageFolders, organizationId, eq(storageFolders.id, id))
		)
		.limit(1);
	return folder?.id ?? null;
}

async function findPendingUploadsByKeys(
	database: typeof db,
	organizationId: string,
	fileKeys: string[]
) {
	if (fileKeys.length === 0) {
		return [];
	}
	return await database
		.select()
		.from(uploads)
		.where(
			withActiveOrg(
				uploads,
				organizationId,
				inArray(uploads.fileKey, fileKeys),
				eq(uploads.status, "pending")
			)
		);
}

async function getQuotaSnapshot(
	database: typeof db,
	organizationId: string,
	now: Date
) {
	const [limitRows, pendingReservedBytes] = await Promise.all([
		getStorageLimitRow(database, organizationId),
		getPendingReservedBytesFromExecutor(database, organizationId, now),
	]);
	return {
		limit: limitRows[0] ?? null,
		pendingReservedBytes,
	};
}

async function getStorageLimit(database: typeof db, organizationId: string) {
	const [record] = await getStorageLimitRow(database, organizationId);
	return record ?? null;
}

async function listFoldersWithCounts(
	database: typeof db,
	organizationId: string
) {
	const [folders, fileCounts] = await Promise.all([
		database
			.select()
			.from(storageFolders)
			.where(withActiveOrg(storageFolders, organizationId))
			.orderBy(asc(storageFolders.name)),
		database
			.select({
				fileCount: count(),
				folderId: uploads.folderId,
			})
			.from(uploads)
			.where(
				and(
					withActiveOrg(
						uploads,
						organizationId,
						eq(uploads.status, "committed")
					),
					sql`${uploads.folderId} IS NOT NULL`
				)
			)
			.groupBy(uploads.folderId),
	]);

	return {
		fileCounts: fileCounts.map((row) => ({
			fileCount: Number(row.fileCount ?? 0),
			folderId: row.folderId,
		})),
		folders,
	};
}

async function listUploads(
	database: typeof db,
	params: {
		escapedSearch?: string;
		organizationId: string;
		query: ListUploadsQuery;
	}
) {
	const { escapedSearch, organizationId, query } = params;
	const offset = (query.page - 1) * query.limit;

	const extraConditions: SQL[] = [];
	if (query.kind === "image") {
		extraConditions.push(
			inArray(normalizedUploadContentType, IMAGE_UPLOAD_CONTENT_TYPES)
		);
	}
	if (query.maxBytes !== undefined) {
		extraConditions.push(lte(uploads.size, query.maxBytes));
	}
	if (query.status) {
		extraConditions.push(eq(uploads.status, query.status));
	}
	if (query.folderId !== undefined) {
		extraConditions.push(
			query.folderId === null
				? sql`${uploads.folderId} IS NULL`
				: eq(uploads.folderId, query.folderId)
		);
	}
	if (escapedSearch) {
		const pattern = `%${escapedSearch}%`;
		extraConditions.push(
			sql`(${uploads.fileKey} ILIKE ${pattern} ESCAPE '\\' OR COALESCE(${uploads.metadata}->>'originalName', '') ILIKE ${pattern} ESCAPE '\\')`
		);
	}

	const whereClause = withActiveOrg(
		uploads,
		organizationId,
		...extraConditions
	);

	const [rows, totalRows] = await Promise.all([
		database
			.select({
				knowledgeDoc: {
					chunkCount: knowledgeDocuments.chunkCount,
					errorMessage: knowledgeDocuments.errorMessage,
					indexedAt: knowledgeDocuments.indexedAt,
					status: knowledgeDocuments.status,
				},
				upload: uploads,
			})
			.from(uploads)
			.leftJoin(
				knowledgeDocuments,
				and(
					eq(knowledgeDocuments.uploadId, uploads.id),
					eq(knowledgeDocuments.organizationId, organizationId)
				)
			)
			.where(whereClause)
			.orderBy(desc(uploads.createdAt), desc(uploads.id))
			.limit(query.limit)
			.offset(offset),
		database.select({ total: count() }).from(uploads).where(whereClause),
	]);

	return {
		items: rows.map(({ knowledgeDoc, upload }) => ({
			...upload,
			knowledgeDoc: knowledgeDoc?.status ? knowledgeDoc : null,
		})),
		total: totalRows[0]?.total ?? 0,
	};
}

async function updateFolderName(
	database: typeof db,
	params: {
		id: string;
		name: string;
		now: Date;
		organizationId: string;
		updatedBy?: string;
	}
) {
	try {
		const [updated] = await database
			.update(storageFolders)
			.set({
				name: params.name,
				updatedAt: params.now,
				updatedBy: params.updatedBy ?? null,
			})
			.where(
				withActiveOrg(
					storageFolders,
					params.organizationId,
					eq(storageFolders.id, params.id)
				)
			)
			.returning();
		return updated ?? null;
	} catch (error) {
		if (isPgErrorCode(error, "23505")) {
			throw new ConflictError("A folder with this name already exists", {
				cause: error,
				code: "STORAGE_FOLDER_NAME_TAKEN",
				field: "name",
			});
		}
		throw error;
	}
}

async function updateUpload(
	database: typeof db,
	params: {
		id: string;
		metadataPatch?: NonNullable<UploadInsert["metadata"]>;
		organizationId: string;
		updates: Partial<Omit<UploadInsert, "metadata">>;
	}
) {
	const { metadataPatch } = params;
	const [updated] = await database
		.update(uploads)
		.set({
			...params.updates,
			metadata: metadataPatch
				? sql`COALESCE(${uploads.metadata}, '{}'::jsonb) || ${sql.param(metadataPatch, uploads.metadata)}::jsonb`
				: undefined,
		})
		.where(
			withActiveOrg(
				uploads,
				params.organizationId,
				eq(uploads.id, params.id),
				eq(uploads.status, "committed")
			)
		)
		.returning();
	return updated ?? null;
}

/**
 * Builds the Drizzle-backed repository for storage uploads, folders, and quotas.
 */
export function createDrizzleStorageRepository(database = db) {
	return {
		createFolder: createFolder.bind(null, database),

		findCommittedUploadIds: findCommittedUploadIds.bind(null, database),

		findCommittedUploadById: findCommittedUploadById.bind(null, database),

		findFolderId: findFolderId.bind(null, database),

		findPendingUploadsByKeys: findPendingUploadsByKeys.bind(null, database),

		getQuotaSnapshot: getQuotaSnapshot.bind(null, database),

		getStorageLimit: getStorageLimit.bind(null, database),

		listFoldersWithCounts: listFoldersWithCounts.bind(null, database),

		listUploads: listUploads.bind(null, database),

		async transaction<T>(
			fn: (txRepo: StorageTxRepository) => Promise<T>
		): Promise<T> {
			return await database.transaction(
				async (tx) =>
					await fn(createDrizzleStorageTxRepository(tx as unknown as typeof db))
			);
		},

		updateFolderName: updateFolderName.bind(null, database),

		updateUpload: updateUpload.bind(null, database),
	};
}

export type StorageRepository = ReturnType<
	typeof createDrizzleStorageRepository
>;

export const drizzleStorageRepository = createDrizzleStorageRepository();
