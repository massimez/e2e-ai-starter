"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
	formatBytes,
	isAllowedContentType,
	type KnowledgeIndexStatus,
	STORAGE_CONFIG,
} from "@workspace/shared/storage";
import {
	client,
	orgHeadersInit,
	parseApiResponse,
} from "@workspace/web-core/api-client";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import type {
	StorageFolderItem,
	StorageUploadItem,
} from "./files-workspace-dialogs";
import { getStorageErrorMessage, StorageUploadError } from "./storage-errors";

export interface StorageUsageData {
	availableSpace: number;
	currentUsage: number;
	formattedCurrentUsage: string;
	formattedStorageLimit: string;
	storageLimit: number;
	usagePercent: number;
}

export interface ListUploadsResponse {
	items: StorageUploadItem[];
	pagination: {
		hasMore: boolean;
		limit: number;
		page: number;
		total: number;
		totalPages: number;
	};
}

function resolveUploadContentType(file: File): string {
	if (
		file.name.toLowerCase().endsWith(".md") &&
		(!file.type || file.type === "text/x-markdown")
	) {
		return "text/markdown";
	}
	return file.type || "text/plain";
}

export async function indexWorkspaceFile(
	uploadId: string,
	activeOrgId?: string
) {
	return parseApiResponse<{
		errorMessage: string | null;
		status: "accepted" | "unavailable";
	}>(
		await client.api.storage.files[":id"].reindex.$post(
			{ param: { id: uploadId } },
			orgHeadersInit(activeOrgId)
		)
	);
}

const ACTIVE_INDEX_STATUSES = new Set<KnowledgeIndexStatus>([
	"extracting",
	"queued",
	"processing",
]);
const ACTIVE_INDEX_POLL_INTERVAL_MS = 3000;

export function hasInFlightRagIndexing(
	items: readonly StorageUploadItem[] | undefined
): boolean {
	if (!items) {
		return false;
	}
	return items.some(
		(item) =>
			Boolean(item.ragStatus) &&
			ACTIVE_INDEX_STATUSES.has(item.ragStatus as KnowledgeIndexStatus)
	);
}

export async function uploadAndCommitSingleFile(params: {
	activeOrgId: string | undefined;
	file: File;
	folderId: string | null;
	t: ReturnType<typeof useTranslations<"Files.upload">>;
}) {
	const { activeOrgId, file, folderId, t } = params;
	const contentType = resolveUploadContentType(file);
	if (!isAllowedContentType(contentType)) {
		throw new StorageUploadError(t("typeNotAllowed", { type: contentType }));
	}
	if (file.size <= 0 || file.size > STORAGE_CONFIG.MAX_FILE_SIZE) {
		throw new StorageUploadError(
			t("sizeLimit", {
				limit: formatBytes(STORAGE_CONFIG.MAX_FILE_SIZE),
				name: file.name,
			})
		);
	}

	const presigned = await parseApiResponse<{
		fileKey: string;
		uploadId: string;
		url: string;
	}>(
		await client.api.storage.presign.$post(
			{
				json: {
					contentType,
					fileName: file.name,
					folderId,
					size: file.size,
				},
			},
			orgHeadersInit(activeOrgId)
		)
	);

	const putRes = await fetch(presigned.url, {
		body: file,
		headers: {
			"Content-Type": contentType,
			"If-None-Match": "*",
		},
		method: "PUT",
	});

	if (!putRes.ok) {
		throw new StorageUploadError(t("putFailed", { name: file.name }));
	}

	await parseApiResponse(
		await client.api.storage.commit.$post(
			{
				json: {
					fileKeys: [presigned.fileKey],
				},
			},
			orgHeadersInit(activeOrgId)
		)
	);
}

export function useStorageQueries(params: {
	activeOrgId: string | undefined;
	searchQuery: string;
	selectedFolderId: string | null;
}) {
	const { activeOrgId, searchQuery, selectedFolderId } = params;
	const orgScope = activeOrgId ?? "none";

	const usageQuery = useQuery<StorageUsageData>({
		enabled: Boolean(activeOrgId),
		queryFn: async () =>
			parseApiResponse<StorageUsageData>(
				await client.api.storage.usage.$get(
					undefined,
					orgHeadersInit(activeOrgId)
				)
			),
		queryKey: ["storage", "usage", orgScope],
	});

	const foldersQuery = useQuery<StorageFolderItem[]>({
		enabled: Boolean(activeOrgId),
		queryFn: async () =>
			parseApiResponse<StorageFolderItem[]>(
				await client.api.storage.folders.$get(
					undefined,
					orgHeadersInit(activeOrgId)
				)
			),
		queryKey: ["storage", "folders", orgScope],
	});

	const uploadsQuery = useQuery<ListUploadsResponse>({
		enabled: Boolean(activeOrgId),
		queryFn: async () =>
			parseApiResponse<ListUploadsResponse>(
				await client.api.storage.$get(
					{
						query: {
							...(selectedFolderId ? { folderId: selectedFolderId } : {}),
							limit: "50",
							page: "1",
							...(searchQuery.trim() ? { search: searchQuery.trim() } : {}),
							status: "committed",
						},
					},
					orgHeadersInit(activeOrgId)
				)
			),
		queryKey: [
			"storage",
			"uploads",
			orgScope,
			selectedFolderId ?? "all",
			searchQuery.trim(),
		],
		refetchInterval: (query) =>
			hasInFlightRagIndexing(query.state.data?.items)
				? ACTIVE_INDEX_POLL_INTERVAL_MS
				: false,
	});

	return { foldersQuery, uploadsQuery, usageQuery };
}

interface StorageMutationParams {
	activeOrgId: string | undefined;
	onCreatedFolder: (folder: StorageFolderItem) => void;
	onDeletedFolder: (folderId: string, deletedFilesCount: number) => void;
	onDeletedUpload: () => void;
	onMovedUpload: () => void;
	onRenamedFolder: () => void;
	onRenamedUpload: () => void;
}

function useStorageFolderMutations(
	params: StorageMutationParams,
	invalidateStorage: () => void,
	t: ReturnType<typeof useTranslations<"Files.notices">>,
	tErrors: ReturnType<typeof useTranslations<"Files.errors">>
) {
	const { activeOrgId } = params;
	const createFolderMutation = useMutation({
		mutationFn: async (name: string) =>
			parseApiResponse<StorageFolderItem>(
				await client.api.storage.folders.$post(
					{ json: { name } },
					orgHeadersInit(activeOrgId)
				)
			),
		onError: (err: Error) => {
			toast.error(getStorageErrorMessage(err, tErrors, t("createFolderError")));
		},
		onSuccess: (created) => {
			toast.success(t("folderCreated", { name: created.name }));
			params.onCreatedFolder(created);
			invalidateStorage();
		},
	});

	const renameFolderMutation = useMutation({
		mutationFn: async ({ id, name }: { id: string; name: string }) =>
			parseApiResponse<StorageFolderItem>(
				await client.api.storage.folders[":id"].$patch(
					{ json: { name }, param: { id } },
					orgHeadersInit(activeOrgId)
				)
			),
		onError: (err: Error) => {
			toast.error(getStorageErrorMessage(err, tErrors, t("renameFolderError")));
		},
		onSuccess: (updated) => {
			toast.success(t("folderRenamed", { name: updated.name }));
			params.onRenamedFolder();
			invalidateStorage();
		},
	});

	const deleteFolderMutation = useMutation({
		mutationFn: async (folderId: string) =>
			parseApiResponse<{
				deletedBytes: number;
				deletedFilesCount: number;
				id: string;
				success: boolean;
			}>(
				await client.api.storage.folders[":id"].$delete(
					{ param: { id: folderId } },
					orgHeadersInit(activeOrgId)
				)
			),
		onError: (err: Error) => {
			toast.error(getStorageErrorMessage(err, tErrors, t("deleteFolderError")));
		},
		onSuccess: (result) => {
			params.onDeletedFolder(result.id, result.deletedFilesCount);
			invalidateStorage();
		},
	});
	return { createFolderMutation, deleteFolderMutation, renameFolderMutation };
}

function useUpdateStorageUpload(
	params: StorageMutationParams,
	invalidateStorage: () => void,
	t: ReturnType<typeof useTranslations<"Files.notices">>,
	tErrors: ReturnType<typeof useTranslations<"Files.errors">>
) {
	const { activeOrgId } = params;
	const updateUploadMutation = useMutation({
		mutationFn: async ({
			fileName,
			folderId,
			id,
		}: {
			fileName?: string;
			folderId?: string | null;
			id: string;
		}) =>
			parseApiResponse<StorageUploadItem>(
				await client.api.storage.files[":id"].$patch(
					{
						json: {
							...(fileName === undefined ? {} : { fileName }),
							...(folderId === undefined ? {} : { folderId }),
						},
						param: { id },
					},
					orgHeadersInit(activeOrgId)
				)
			),
		onError: (err: Error) => {
			toast.error(getStorageErrorMessage(err, tErrors, t("updateFileError")));
		},
		onSuccess: (_updated, variables) => {
			if (variables.fileName !== undefined) {
				toast.success(t("fileRenamed"));
				params.onRenamedUpload();
			}
			if (variables.folderId !== undefined) {
				toast.success(t("fileMoved"));
				params.onMovedUpload();
			}
			invalidateStorage();
		},
	});
	return { updateUploadMutation };
}

export function useStorageMutations(params: StorageMutationParams) {
	const t = useTranslations("Files.notices");
	const tErrors = useTranslations("Files.errors");
	const queryClient = useQueryClient();
	const { activeOrgId } = params;

	const invalidateStorage = () => {
		void queryClient.invalidateQueries({
			queryKey: ["storage"],
		});
	};

	const { createFolderMutation, deleteFolderMutation, renameFolderMutation } =
		useStorageFolderMutations(params, invalidateStorage, t, tErrors);

	const { updateUploadMutation } = useUpdateStorageUpload(
		params,
		invalidateStorage,
		t,
		tErrors
	);

	const indexKnowledgeMutation = useMutation({
		mutationFn: (uploadId: string) => indexWorkspaceFile(uploadId, activeOrgId),
		onError: (err: Error) => {
			toast.error(getStorageErrorMessage(err, tErrors, t("indexError")));
		},
		onSuccess: (result) => {
			toast.info(
				result.status === "unavailable"
					? t("indexUnavailable")
					: t("indexQueued")
			);
		},
		onSettled: invalidateStorage,
	});

	const deleteUploadMutation = useMutation({
		mutationFn: async (uploadId: string) =>
			parseApiResponse<{ id: string; success: boolean }>(
				await client.api.storage.files[":id"].$delete(
					{ param: { id: uploadId } },
					orgHeadersInit(activeOrgId)
				)
			),
		onError: (err: Error) => {
			toast.error(getStorageErrorMessage(err, tErrors, t("deleteFileError")));
		},
		onSuccess: () => {
			toast.success(t("fileDeleted"));
			params.onDeletedUpload();
			invalidateStorage();
		},
	});

	return {
		createFolderMutation,
		deleteFolderMutation,
		deleteUploadMutation,
		indexKnowledgeMutation,
		invalidateStorage,
		renameFolderMutation,
		updateUploadMutation,
	};
}
