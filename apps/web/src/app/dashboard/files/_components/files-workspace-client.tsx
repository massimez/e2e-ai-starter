"use client";

import { STORAGE_CONFIG } from "@workspace/shared/storage";
import { Badge } from "@workspace/ui/components/badge";
import { Button } from "@workspace/ui/components/button";
import { DeleteConfirmationDialog } from "@workspace/ui/components/delete-confirmation-dialog";
import { ArrowLeft, FileText, FolderOpen, Loader2, Upload } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import {
	type ChangeEvent,
	type FormEvent,
	useId,
	useMemo,
	useRef,
	useState,
} from "react";
import { toast } from "sonner";
import { useCurrentOrganization } from "@/lib/organization-hooks";
import { resolveDisplayFileName } from "@/lib/storage-upload";
import { FilesExplorerCard } from "./files-explorer-card";
import {
	MoveFileFolderDialog,
	RenameDialog,
	type StorageFolderItem,
	type StorageUploadItem,
} from "./files-workspace-dialogs";
import { FoldersSidebarCard, StorageQuotaCard } from "./folders-sidebar";
import { getStorageErrorMessage } from "./storage-errors";
import {
	uploadAndCommitSingleFile,
	useStorageMutations,
	useStorageQueries,
} from "./use-storage-workspace";

function FilesWorkspaceHeader({
	activeOrg,
	canCreateStorage,
	fileInputRef,
	handleFilesSelected,
	isUploading,
	t,
}: {
	activeOrg: ReturnType<typeof useCurrentOrganization>["activeOrg"];
	canCreateStorage: boolean;
	fileInputRef: React.RefObject<HTMLInputElement | null>;
	handleFilesSelected: (event: ChangeEvent<HTMLInputElement>) => Promise<void>;
	isUploading: boolean;
	t: ReturnType<typeof useTranslations<"Files">>;
}) {
	return (
		<div className="border-border/70 bg-card/70 relative overflow-hidden rounded-2xl border p-6 shadow-xs backdrop-blur-md">
			<div className="from-primary/10 via-primary/5 dark:from-primary/15 pointer-events-none absolute inset-0 bg-linear-to-r to-transparent" />
			<div className="relative flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
				<div className="space-y-1.5">
					<Link
						className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1.5 text-xs font-medium transition-colors"
						href="/dashboard"
					>
						<ArrowLeft
							aria-hidden="true"
							className="h-3.5 w-3.5 rtl:rotate-180"
						/>
						{t("header.back")}
					</Link>
					<div className="flex flex-wrap items-center gap-2.5">
						<h1 className="text-foreground text-xl font-bold tracking-tight sm:text-2xl">
							{t("header.title")}
						</h1>
						{activeOrg ? (
							<Badge appearance="light" size="sm" variant="primary">
								{activeOrg.name}
							</Badge>
						) : null}
					</div>
					<p className="text-muted-foreground max-w-2xl text-sm">
						{t("header.description")}
					</p>
				</div>

				<div className="flex shrink-0 items-center gap-2">
					<input
						accept={`${STORAGE_CONFIG.ALLOWED_CONTENT_TYPES.join(",")},.md`}
						className="hidden"
						multiple
						onChange={handleFilesSelected}
						ref={fileInputRef}
						type="file"
					/>
					<Button
						disabled={!canCreateStorage || isUploading}
						onClick={() => fileInputRef.current?.click()}
						size="sm"
						type="button"
					>
						{isUploading ? (
							<Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
						) : (
							<Upload aria-hidden="true" className="h-4 w-4" />
						)}
						{isUploading ? t("header.uploading") : t("header.upload")}
					</Button>
				</div>
			</div>
		</div>
	);
}

function createStorageFilePicker({
	activeOrgId,
	canCreateStorage,
	invalidateStorage,
	selectedFolderId,
	setIsUploading,
	tErrors,
	tUpload,
}: {
	activeOrgId: string | undefined;
	canCreateStorage: boolean;
	invalidateStorage: () => void;
	selectedFolderId: string | null;
	setIsUploading: React.Dispatch<React.SetStateAction<boolean>>;
	tErrors: ReturnType<typeof useTranslations<"Files.errors">>;
	tUpload: ReturnType<typeof useTranslations<"Files.upload">>;
}) {
	const processSelectedFiles = async (files: File[]) => {
		if (files.length === 0 || !activeOrgId || !canCreateStorage) {
			return;
		}
		setIsUploading(true);
		try {
			for (const file of files) {
				// Sequential presign -> PUT -> commit keeps quota locking deterministic
				// biome-ignore lint/performance/noAwaitInLoops: sequential per-file S3 upload + commit
				await uploadAndCommitSingleFile({
					activeOrgId,
					file,
					folderId: selectedFolderId,
					t: tUpload,
				});
			}
			toast.success(tUpload("success", { count: files.length }));
			invalidateStorage();
		} catch (error) {
			toast.error(getStorageErrorMessage(error, tErrors, tUpload("failed")));
		} finally {
			setIsUploading(false);
		}
	};

	const handleFilesSelected = async (event: ChangeEvent<HTMLInputElement>) => {
		const fileList = event.target.files;
		if (!fileList || fileList.length === 0) {
			return;
		}
		const files = Array.from(fileList);
		event.target.value = "";
		await processSelectedFiles(files);
	};
	return { handleFilesSelected, processSelectedFiles };
}

function StorageManagementDialogs({
	deleteFolderMutation,
	deleteUploadMutation,
	folderDeleteCount,
	folderToDelete,
	folderToRename,
	folders,
	renameFolderMutation,
	setFolderToDelete,
	setFolderToRename,
	setUploadToDelete,
	setUploadToMove,
	setUploadToRename,
	t,
	updateUploadMutation,
	uploadToDelete,
	uploadToMove,
	uploadToRename,
}: {
	deleteFolderMutation: Pick<
		ReturnType<typeof useStorageMutations>["deleteFolderMutation"],
		"mutateAsync"
	>;
	deleteUploadMutation: Pick<
		ReturnType<typeof useStorageMutations>["deleteUploadMutation"],
		"mutateAsync"
	>;
	folderDeleteCount: number;
	folderToDelete: StorageFolderItem | null;
	folderToRename: StorageFolderItem | null;
	folders: StorageFolderItem[];
	renameFolderMutation: Pick<
		ReturnType<typeof useStorageMutations>["renameFolderMutation"],
		"isPending" | "mutateAsync"
	>;
	setFolderToDelete: React.Dispatch<
		React.SetStateAction<StorageFolderItem | null>
	>;
	setFolderToRename: React.Dispatch<
		React.SetStateAction<StorageFolderItem | null>
	>;
	setUploadToDelete: React.Dispatch<
		React.SetStateAction<StorageUploadItem | null>
	>;
	setUploadToMove: React.Dispatch<
		React.SetStateAction<StorageUploadItem | null>
	>;
	setUploadToRename: React.Dispatch<
		React.SetStateAction<StorageUploadItem | null>
	>;
	t: ReturnType<typeof useTranslations<"Files">>;
	updateUploadMutation: Pick<
		ReturnType<typeof useStorageMutations>["updateUploadMutation"],
		"isPending" | "mutateAsync"
	>;
	uploadToDelete: StorageUploadItem | null;
	uploadToMove: StorageUploadItem | null;
	uploadToRename: StorageUploadItem | null;
}) {
	return (
		<>
			<RenameDialog
				description={t.rich("dialogs.renameFolderDescription", {
					name: folderToRename?.name ?? "",
					label: (chunks) => (
						<bdi className="text-foreground font-medium">{chunks}</bdi>
					),
				})}
				fieldLabel={t("dialogs.folderName")}
				Icon={FolderOpen}
				initialValue={folderToRename?.name ?? ""}
				isPending={renameFolderMutation.isPending}
				maxLength={120}
				onClose={() => setFolderToRename(null)}
				onSubmit={async (name) => {
					if (folderToRename) {
						await renameFolderMutation.mutateAsync({
							id: folderToRename.id,
							name,
						});
					}
				}}
				open={Boolean(folderToRename)}
				placeholder={t("dialogs.folderNamePlaceholder")}
				title={t("dialogs.renameFolder")}
			/>

			<RenameDialog
				description={t("dialogs.renameFileDescription")}
				fieldLabel={t("dialogs.fileName")}
				Icon={FileText}
				initialValue={
					uploadToRename ? resolveDisplayFileName(uploadToRename) : ""
				}
				isPending={updateUploadMutation.isPending}
				maxLength={255}
				onClose={() => setUploadToRename(null)}
				onSubmit={async (fileName) => {
					if (uploadToRename) {
						await updateUploadMutation.mutateAsync({
							fileName,
							id: uploadToRename.id,
						});
					}
				}}
				open={Boolean(uploadToRename)}
				placeholder={t("dialogs.fileNamePlaceholder")}
				title={t("dialogs.renameFile")}
			/>

			<MoveFileFolderDialog
				folders={folders}
				isPending={updateUploadMutation.isPending}
				onClose={() => setUploadToMove(null)}
				onSubmit={async ({ folderId, id }) => {
					await updateUploadMutation.mutateAsync({ folderId, id });
				}}
				upload={uploadToMove}
			/>

			<DeleteConfirmationDialog
				cancelLabel={t("common.cancel")}
				confirmLabel={t("dialogs.deleteFile")}
				description={t("dialogs.deleteFileDescription", {
					name: uploadToDelete ? resolveDisplayFileName(uploadToDelete) : "",
				})}
				onConfirm={async () => {
					if (uploadToDelete) {
						await deleteUploadMutation.mutateAsync(uploadToDelete.id);
					}
				}}
				onOpenChange={(open) => {
					if (!open) {
						setUploadToDelete(null);
					}
				}}
				open={Boolean(uploadToDelete)}
				processingLabel={t("common.processing")}
				title={t("dialogs.deleteFile")}
			/>

			<DeleteConfirmationDialog
				cancelLabel={t("common.cancel")}
				confirmLabel={
					folderDeleteCount > 0
						? t("dialogs.deleteFolderWithFiles", { count: folderDeleteCount })
						: t("dialogs.deleteFolder")
				}
				description={t("dialogs.deleteFolderDescription", {
					count: folderDeleteCount,
					name: folderToDelete?.name ?? "",
				})}
				onConfirm={async () => {
					if (folderToDelete) {
						await deleteFolderMutation.mutateAsync(folderToDelete.id);
					}
				}}
				onOpenChange={(open) => {
					if (!open) {
						setFolderToDelete(null);
					}
				}}
				open={Boolean(folderToDelete)}
				processingLabel={t("common.processing")}
				title={t("dialogs.deleteFolder")}
			/>
		</>
	);
}

function buildFolderMap(
	folders: readonly StorageFolderItem[]
): Map<string, StorageFolderItem> {
	const map = new Map<string, StorageFolderItem>();
	for (const folder of folders) {
		map.set(folder.id, folder);
	}
	return map;
}

function useWorkspaceFileMutations({
	activeOrgId,
	selectedFolderId,
	setSelectedFolderId,
	t,
}: {
	activeOrgId: ReturnType<typeof useCurrentOrganization>["activeOrgId"];
	selectedFolderId: string | null;
	setSelectedFolderId: React.Dispatch<React.SetStateAction<string | null>>;
	t: ReturnType<typeof useTranslations<"Files">>;
}) {
	const [newFolderName, setNewFolderName] = useState("");

	const [uploadToDelete, setUploadToDelete] =
		useState<StorageUploadItem | null>(null);
	const [uploadToRename, setUploadToRename] =
		useState<StorageUploadItem | null>(null);
	const [uploadToMove, setUploadToMove] = useState<StorageUploadItem | null>(
		null
	);
	const [folderToRename, setFolderToRename] =
		useState<StorageFolderItem | null>(null);
	const [folderToDelete, setFolderToDelete] =
		useState<StorageFolderItem | null>(null);

	const {
		createFolderMutation,
		deleteFolderMutation,
		deleteUploadMutation,
		indexKnowledgeMutation,
		invalidateStorage,
		renameFolderMutation,
		updateUploadMutation,
	} = useStorageMutations({
		activeOrgId,
		onCreatedFolder: (created) => {
			setNewFolderName("");
			setSelectedFolderId(created.id);
		},
		onDeletedFolder: (deletedId, deletedFilesCount) => {
			if (selectedFolderId === deletedId) {
				setSelectedFolderId(null);
			}
			setFolderToDelete(null);
			toast.success(t("notices.folderDeleted", { count: deletedFilesCount }));
		},
		onDeletedUpload: () => setUploadToDelete(null),
		onMovedUpload: () => setUploadToMove(null),
		onRenamedFolder: () => setFolderToRename(null),
		onRenamedUpload: () => setUploadToRename(null),
	});

	const handleCreateFolder = (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		const trimmed = newFolderName.trim();
		if (!trimmed || createFolderMutation.isPending) {
			return;
		}
		createFolderMutation.mutate(trimmed);
	};

	return {
		createFolderMutation,
		handleCreateFolder,
		indexKnowledgeMutation,
		invalidateStorage,
		newFolderName,
		setNewFolderName,
		dialogs: {
			deleteFolderMutation,
			deleteUploadMutation,
			folderDeleteCount: folderToDelete?.fileCount ?? 0,
			folderToDelete,
			folderToRename,
			renameFolderMutation,
			setFolderToDelete,
			setFolderToRename,
			setUploadToDelete,
			setUploadToMove,
			setUploadToRename,
			updateUploadMutation,
			uploadToDelete,
			uploadToMove,
			uploadToRename,
		},
	};
}

type FilesWorkspaceOrganization = Pick<
	ReturnType<typeof useCurrentOrganization>,
	"activeOrg" | "activeOrgId" | "hasPermission"
>;

function useFilesWorkspaceViewModel({
	activeOrgId,
	hasPermission,
}: FilesWorkspaceOrganization) {
	const t = useTranslations("Files");
	const tErrors = useTranslations("Files.errors");
	const tUpload = useTranslations("Files.upload");
	const [selectedFolderId, setSelectedFolderId] = useState<string | null>(null);
	const [searchQuery, setSearchQuery] = useState("");
	const [isUploading, setIsUploading] = useState(false);

	const { foldersQuery, uploadsQuery, usageQuery } = useStorageQueries({
		activeOrgId,
		searchQuery,
		selectedFolderId,
	});
	const mutations = useWorkspaceFileMutations({
		activeOrgId,
		selectedFolderId,
		setSelectedFolderId,
		t,
	});

	const canCreateStorage = hasPermission("storage:create");
	const canUpdateStorage = hasPermission("storage:update") || canCreateStorage;
	const canDeleteStorage = hasPermission("storage:delete");
	const picker = createStorageFilePicker({
		activeOrgId,
		canCreateStorage,
		invalidateStorage: mutations.invalidateStorage,
		selectedFolderId,
		setIsUploading,
		tErrors,
		tUpload,
	});

	const folders = foldersQuery.data ?? [];
	const uploads = uploadsQuery.data?.items ?? [];
	const totalMatches = uploadsQuery.data?.pagination.total ?? uploads.length;
	const folderMap = useMemo(() => buildFolderMap(folders), [folders]);
	const activeFolder = selectedFolderId
		? (folderMap.get(selectedFolderId) ?? null)
		: null;

	return {
		activeFolder,
		canCreateStorage,
		canDeleteStorage,
		canUpdateStorage,
		folderMap,
		folders,
		isUploading,
		mutations,
		picker,
		searchQuery,
		selectedFolderId,
		setSearchQuery,
		setSelectedFolderId,
		t,
		totalMatches,
		uploads,
		uploadsQuery,
		usageQuery,
	};
}

export function FilesWorkspaceClient() {
	const organization = useCurrentOrganization();
	return (
		<WorkspaceFiles
			key={organization.activeOrgId}
			organization={organization}
		/>
	);
}

function WorkspaceFiles({
	organization,
}: {
	organization: FilesWorkspaceOrganization;
}) {
	const searchInputId = useId();
	const folderInputId = useId();
	const fileInputRef = useRef<HTMLInputElement | null>(null);
	const {
		activeFolder,
		canCreateStorage,
		canDeleteStorage,
		canUpdateStorage,
		folderMap,
		folders,
		isUploading,
		mutations,
		picker,
		searchQuery,
		selectedFolderId,
		setSearchQuery,
		setSelectedFolderId,
		t,
		totalMatches,
		uploads,
		uploadsQuery,
		usageQuery,
	} = useFilesWorkspaceViewModel(organization);
	const {
		createFolderMutation,
		dialogs,
		handleCreateFolder,
		indexKnowledgeMutation,
		newFolderName,
		setNewFolderName,
	} = mutations;

	return (
		<div className="flex flex-col gap-6">
			<FilesWorkspaceHeader
				activeOrg={organization.activeOrg}
				canCreateStorage={canCreateStorage}
				fileInputRef={fileInputRef}
				handleFilesSelected={picker.handleFilesSelected}
				isUploading={isUploading}
				t={t}
			/>

			<div className="grid grid-cols-1 gap-6 lg:grid-cols-[260px_minmax(0,1fr)]">
				<div className="flex flex-col gap-4">
					<StorageQuotaCard usage={usageQuery.data} />
					<FoldersSidebarCard
						canCreateStorage={canCreateStorage}
						canDeleteStorage={canDeleteStorage}
						canUpdateStorage={canUpdateStorage}
						folderInputId={folderInputId}
						folders={folders}
						isCreatingFolder={createFolderMutation.isPending}
						newFolderName={newFolderName}
						onCreateFolder={handleCreateFolder}
						onDeleteFolder={dialogs.setFolderToDelete}
						onNewFolderNameChange={setNewFolderName}
						onRenameFolder={dialogs.setFolderToRename}
						onSelectFolder={setSelectedFolderId}
						selectedFolderId={selectedFolderId}
					/>
				</div>

				<FilesExplorerCard
					activeFolder={activeFolder}
					canCreateStorage={canCreateStorage}
					canDeleteStorage={canDeleteStorage}
					canUpdateStorage={canUpdateStorage}
					folderMap={folderMap}
					indexingUploadId={
						indexKnowledgeMutation.isPending
							? (indexKnowledgeMutation.variables ?? null)
							: null
					}
					isPending={uploadsQuery.isPending}
					isUploading={isUploading}
					onDeleteUpload={dialogs.setUploadToDelete}
					onFilesDropped={picker.processSelectedFiles}
					onIndexKnowledge={(uploadId) =>
						indexKnowledgeMutation.mutate(uploadId)
					}
					onMoveUpload={dialogs.setUploadToMove}
					onRenameUpload={dialogs.setUploadToRename}
					onSearchQueryChange={setSearchQuery}
					onSelectFolder={setSelectedFolderId}
					onTriggerUpload={() => fileInputRef.current?.click()}
					searchInputId={searchInputId}
					searchQuery={searchQuery}
					totalMatches={totalMatches}
					uploads={uploads}
				/>
			</div>

			<StorageManagementDialogs {...dialogs} folders={folders} t={t} />
		</div>
	);
}
