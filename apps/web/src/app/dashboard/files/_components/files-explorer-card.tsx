"use client";

import {
	formatBytes,
	isRagIndexableContentType,
	type KnowledgeIndexStatus,
	STORAGE_CONFIG,
} from "@workspace/shared/storage";
import { Badge } from "@workspace/ui/components/badge";
import { Button } from "@workspace/ui/components/button";
import {
	Card,
	CardContent,
	CardHeader,
	CardTitle,
} from "@workspace/ui/components/card";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@workspace/ui/components/dropdown-menu";
import { Input } from "@workspace/ui/components/input";
import { Label } from "@workspace/ui/components/label";
import {
	Download,
	FileText,
	Folder,
	FolderInput,
	FolderOpen,
	Layers,
	Loader2,
	MoreHorizontal,
	Pencil,
	Search,
	Sparkles,
	Trash2,
	X,
} from "lucide-react";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { type DragEvent, useState } from "react";
import { getLocaleDirection } from "@/i18n/locales";
import { resolveDisplayFileName } from "@/lib/storage-upload";
import {
	getFileTypePresentation,
	type StorageFolderItem,
	type StorageUploadItem,
} from "./files-workspace-dialogs";

const INDEX_STATUS_DISPLAY = {
	extracting: {
		description: "extractingDetail",
		variant: "secondary",
	},
	failed: {
		description: "failedDetail",
		variant: "destructive",
	},
	no_text: {
		description: "noTextDetail",
		variant: "warning",
	},
	partial: {
		description: "partialDetail",
		variant: "warning",
	},
	processing: {
		description: "processingDetail",
		variant: "secondary",
	},
	queued: {
		description: "queuedDetail",
		variant: "secondary",
	},
	ready: { variant: "primary" },
	unavailable: {
		description: "unavailableDetail",
		variant: "secondary",
	},
} as const satisfies Record<
	KnowledgeIndexStatus,
	{ description?: string; variant: string }
>;

interface FilesExplorerCardProps {
	activeFolder: StorageFolderItem | null;
	canCreateStorage: boolean;
	canDeleteStorage: boolean;
	canUpdateStorage: boolean;
	folderMap: ReadonlyMap<string, StorageFolderItem>;
	indexingUploadId: string | null;
	isPending: boolean;
	isUploading: boolean;
	onDeleteUpload: (item: StorageUploadItem) => void;
	onFilesDropped: (files: File[]) => Promise<void>;
	onIndexKnowledge: (uploadId: string) => void;
	onMoveUpload: (item: StorageUploadItem) => void;
	onRenameUpload: (item: StorageUploadItem) => void;
	onSearchQueryChange: (value: string) => void;
	onSelectFolder: (folderId: string | null) => void;
	onTriggerUpload: () => void;
	searchInputId: string;
	searchQuery: string;
	totalMatches: number;
	uploads: StorageUploadItem[];
}

export function FilesExplorerCard({
	activeFolder,
	canCreateStorage,
	canDeleteStorage,
	canUpdateStorage,
	folderMap,
	indexingUploadId,
	isPending,
	isUploading,
	onDeleteUpload,
	onFilesDropped,
	onIndexKnowledge,
	onMoveUpload,
	onRenameUpload,
	onSearchQueryChange,
	onSelectFolder,
	onTriggerUpload,
	searchInputId,
	searchQuery,
	totalMatches,
	uploads,
}: FilesExplorerCardProps) {
	const t = useTranslations("Files");
	const format = useFormatter();
	const [isDragOver, setIsDragOver] = useState(false);

	const handleDrop = async (event: DragEvent<HTMLDivElement>) => {
		event.preventDefault();
		setIsDragOver(false);
		if (!canCreateStorage || isUploading) {
			return;
		}
		const droppedFiles = Array.from(event.dataTransfer.files ?? []);
		await onFilesDropped(droppedFiles);
	};

	return (
		<Card
			className={`border-border/60 bg-card/80 flex min-h-112 flex-col gap-0 py-0 shadow-xs transition-colors ${
				isDragOver ? "border-primary bg-primary/5 ring-primary/20 ring-2" : ""
			}`}
			onDragLeave={() => setIsDragOver(false)}
			onDragOver={(event) => {
				if (!canCreateStorage) {
					return;
				}
				event.preventDefault();
				setIsDragOver(true);
			}}
			onDrop={handleDrop}
		>
			<CardHeader className="border-border/60 flex flex-col gap-3 border-b px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between">
				<div className="flex min-w-0 items-center gap-2">
					<CardTitle className="flex min-w-0 items-center gap-2 text-sm font-semibold">
						{activeFolder ? (
							<FolderOpen
								aria-hidden="true"
								className="text-primary h-4 w-4 shrink-0"
							/>
						) : (
							<Layers
								aria-hidden="true"
								className="text-primary h-4 w-4 shrink-0"
							/>
						)}
						<bdi className="truncate">
							{activeFolder?.name ?? t("common.allFiles")}
						</bdi>
					</CardTitle>
					<Badge appearance="light" size="sm" variant="secondary">
						{format.number(totalMatches)}
					</Badge>
				</div>

				<div className="relative w-full sm:w-64">
					<Label className="sr-only" htmlFor={searchInputId}>
						{t("explorer.search")}
					</Label>
					<Search className="text-muted-foreground pointer-events-none absolute inset-s-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2" />
					<Input
						className="h-8 ps-8 pe-7 text-xs"
						id={searchInputId}
						onChange={(event) => onSearchQueryChange(event.target.value)}
						placeholder={t("explorer.searchPlaceholder")}
						value={searchQuery}
					/>
					{searchQuery ? (
						<button
							aria-label={t("explorer.clearSearch")}
							className="text-muted-foreground hover:text-foreground absolute inset-e-2 top-1/2 -translate-y-1/2 rounded p-0.5 transition-colors"
							onClick={() => onSearchQueryChange("")}
							type="button"
						>
							<X aria-hidden="true" className="h-3.5 w-3.5" />
						</button>
					) : null}
				</div>
			</CardHeader>

			<CardContent className="flex-1 p-0">
				<CommittedFilesSection
					activeFolder={activeFolder}
					canCreateStorage={canCreateStorage}
					canDeleteStorage={canDeleteStorage}
					canUpdateStorage={canUpdateStorage}
					folderMap={folderMap}
					hasSearchQuery={Boolean(searchQuery.trim())}
					indexingUploadId={indexingUploadId}
					isPending={isPending}
					onDeleteUpload={onDeleteUpload}
					onIndexKnowledge={onIndexKnowledge}
					onMoveUpload={onMoveUpload}
					onRenameUpload={onRenameUpload}
					onSelectFolder={onSelectFolder}
					onTriggerUpload={onTriggerUpload}
					showFolderBadge={activeFolder === null}
					uploads={uploads}
				/>
			</CardContent>
		</Card>
	);
}

interface CommittedFilesSectionProps {
	activeFolder: StorageFolderItem | null;
	canCreateStorage: boolean;
	canDeleteStorage: boolean;
	canUpdateStorage: boolean;
	folderMap: ReadonlyMap<string, StorageFolderItem>;
	hasSearchQuery: boolean;
	indexingUploadId: string | null;
	isPending: boolean;
	onDeleteUpload: (item: StorageUploadItem) => void;
	onIndexKnowledge: (uploadId: string) => void;
	onMoveUpload: (item: StorageUploadItem) => void;
	onRenameUpload: (item: StorageUploadItem) => void;
	onSelectFolder: (folderId: string | null) => void;
	onTriggerUpload: () => void;
	showFolderBadge: boolean;
	uploads: StorageUploadItem[];
}

function resolveEmptyStateTitle(
	t: ReturnType<typeof useTranslations<"Files.explorer">>,
	hasSearchQuery: boolean,
	activeFolder: StorageFolderItem | null
): string {
	if (hasSearchQuery) {
		return t("noResults");
	}
	if (activeFolder) {
		return t("emptyFolder", { name: activeFolder.name });
	}
	return t("noUploads");
}

function resolveEmptyStateDescription(
	t: ReturnType<typeof useTranslations<"Files.explorer">>,
	hasSearchQuery: boolean,
	canCreateStorage: boolean
): string {
	if (hasSearchQuery) {
		return t("searchHint");
	}
	if (canCreateStorage) {
		return t("uploadHint", {
			limit: formatBytes(STORAGE_CONFIG.MAX_FILE_SIZE),
		});
	}
	return t("emptyView");
}

function CommittedFilesSection({
	activeFolder,
	canCreateStorage,
	canDeleteStorage,
	canUpdateStorage,
	folderMap,
	hasSearchQuery,
	indexingUploadId,
	isPending,
	onDeleteUpload,
	onIndexKnowledge,
	onMoveUpload,
	onRenameUpload,
	onSelectFolder,
	onTriggerUpload,
	showFolderBadge,
	uploads,
}: CommittedFilesSectionProps) {
	const t = useTranslations("Files.explorer");

	if (isPending) {
		return (
			<div className="text-muted-foreground flex h-64 items-center justify-center gap-2 text-sm">
				<Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
				<span>{t("loading")}</span>
			</div>
		);
	}

	if (uploads.length === 0) {
		return (
			<div className="flex h-80 flex-col items-center justify-center p-6 text-center">
				<button
					className={`border-border/70 flex w-full max-w-md flex-col items-center justify-center gap-2.5 rounded-2xl border border-dashed p-8 transition-colors ${
						canCreateStorage && !hasSearchQuery
							? "hover:border-primary/50 hover:bg-muted/30 cursor-pointer"
							: "cursor-default"
					}`}
					disabled={!canCreateStorage || hasSearchQuery}
					onClick={onTriggerUpload}
					type="button"
				>
					<div className="bg-primary/10 text-primary flex h-10 w-10 items-center justify-center rounded-xl">
						{activeFolder ? (
							<FolderOpen aria-hidden="true" className="h-5 w-5" />
						) : (
							<FileText aria-hidden="true" className="h-5 w-5" />
						)}
					</div>
					<div className="space-y-1">
						<p className="text-foreground text-sm font-semibold">
							{resolveEmptyStateTitle(t, hasSearchQuery, activeFolder)}
						</p>
						<p className="text-muted-foreground text-xs leading-relaxed">
							{resolveEmptyStateDescription(
								t,
								hasSearchQuery,
								canCreateStorage
							)}
						</p>
					</div>
				</button>
			</div>
		);
	}

	return (
		<ul className="divide-border/60 divide-y">
			{uploads.map((item) => (
				<CommittedFileRow
					assignedFolder={
						item.folderId ? (folderMap.get(item.folderId) ?? null) : null
					}
					canCreateStorage={canCreateStorage}
					canDeleteStorage={canDeleteStorage}
					canUpdateStorage={canUpdateStorage}
					isIndexingThis={indexingUploadId === item.id}
					item={item}
					key={item.id}
					onDeleteUpload={onDeleteUpload}
					onIndexKnowledge={onIndexKnowledge}
					onMoveUpload={onMoveUpload}
					onRenameUpload={onRenameUpload}
					onSelectFolder={onSelectFolder}
					showFolderBadge={showFolderBadge}
				/>
			))}
		</ul>
	);
}

interface CommittedFileRowProps {
	assignedFolder: StorageFolderItem | null;
	canCreateStorage: boolean;
	canDeleteStorage: boolean;
	canUpdateStorage: boolean;
	isIndexingThis: boolean;
	item: StorageUploadItem;
	onDeleteUpload: (item: StorageUploadItem) => void;
	onIndexKnowledge: (uploadId: string) => void;
	onMoveUpload: (item: StorageUploadItem) => void;
	onRenameUpload: (item: StorageUploadItem) => void;
	onSelectFolder: (folderId: string | null) => void;
	showFolderBadge: boolean;
}

function FileIndexStatus({
	chunkCount,
	isIndexed,
	status,
}: {
	chunkCount: number;
	isIndexed: boolean;
	status?: KnowledgeIndexStatus | null;
}) {
	const t = useTranslations("Files.indexStatus");

	if (!(status && Object.hasOwn(INDEX_STATUS_DISPLAY, status))) {
		return isIndexed ? (
			<Badge appearance="light" size="sm" variant="primary">
				{t("indexed", { count: chunkCount })}
			</Badge>
		) : null;
	}

	const display = INDEX_STATUS_DISPLAY[status];
	const isInFlight =
		status === "extracting" || status === "queued" || status === "processing";
	const detailText =
		"description" in display ? t(display.description) : undefined;

	return (
		<>
			<Badge
				appearance="light"
				className={isInFlight ? "gap-1" : undefined}
				size="sm"
				variant={display.variant}
			>
				{isInFlight ? (
					<Loader2 aria-hidden="true" className="h-3 w-3 animate-spin" />
				) : null}
				{t(status, { count: chunkCount })}
			</Badge>
			{detailText ? (
				<p className="text-muted-foreground basis-full text-xs">
					{status === "failed" && isIndexed ? t("previousIndex") : null}
					{status === "failed" && isIndexed ? " " : null}
					{detailText}
				</p>
			) : null}
		</>
	);
}

function CommittedFileRow({
	assignedFolder,
	canCreateStorage,
	canDeleteStorage,
	canUpdateStorage,
	isIndexingThis,
	item,
	onDeleteUpload,
	onIndexKnowledge,
	onMoveUpload,
	onRenameUpload,
	onSelectFolder,
	showFolderBadge,
}: CommittedFileRowProps) {
	const t = useTranslations("Files.explorer");
	const format = useFormatter();
	const displayName = resolveDisplayFileName(item);
	const createdAt = new Date(item.createdAt);
	const canIndex = isRagIndexableContentType(item.contentType);
	const chunkCount = item.ragChunkCount ?? 0;
	const isIndexed = Boolean(item.ragIndexedAt && chunkCount > 0);
	const status = item.ragStatus;
	const isInFlightStatus =
		status === "extracting" || status === "queued" || status === "processing";
	const canRetryIndex = status === "failed" || status === "unavailable";
	const { badgeClassName, Icon: FileTypeIcon } = getFileTypePresentation(
		item.contentType
	);

	return (
		<li className="hover:bg-muted/25 flex items-center justify-between gap-3 px-5 py-3 transition-colors">
			<div className="flex min-w-0 items-center gap-3">
				<div
					className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border ${badgeClassName}`}
				>
					<FileTypeIcon aria-hidden="true" className="h-4 w-4" />
				</div>

				<div className="min-w-0 space-y-0.5">
					<div className="flex flex-wrap items-center gap-2">
						<bdi className="text-foreground truncate text-sm font-medium">
							{displayName}
						</bdi>

						{showFolderBadge && assignedFolder ? (
							<button
								className="border-border/70 bg-muted/40 text-muted-foreground hover:text-foreground inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] transition-colors"
								onClick={() => onSelectFolder(assignedFolder.id)}
								title={t("viewFolder", { name: assignedFolder.name })}
								type="button"
							>
								<Folder aria-hidden="true" className="h-3 w-3 shrink-0" />
								<bdi className="max-w-28 truncate">{assignedFolder.name}</bdi>
							</button>
						) : null}

						{canIndex ? (
							<FileIndexStatus
								chunkCount={chunkCount}
								isIndexed={isIndexed}
								status={status}
							/>
						) : null}
					</div>

					<div className="text-muted-foreground flex flex-wrap items-center gap-1.5 text-xs">
						<span>{formatBytes(item.size ?? 0)}</span>
						<span>·</span>
						<bdi dir="ltr">
							{item.contentType ?? "application/octet-stream"}
						</bdi>
						<span>·</span>
						<span>
							{Number.isNaN(createdAt.getTime())
								? t("unknownDate")
								: format.dateTime(createdAt, {
										dateStyle: "medium",
										timeZone: "UTC",
									})}
						</span>
					</div>
				</div>
			</div>

			<div className="flex shrink-0 items-center gap-1.5">
				{canIndex &&
				canCreateStorage &&
				!isInFlightStatus &&
				(!isIndexed || canRetryIndex) ? (
					<Button
						className="h-8 text-xs"
						disabled={isIndexingThis}
						onClick={() => onIndexKnowledge(item.id)}
						size="sm"
						type="button"
						variant="outline"
					>
						{isIndexingThis ? (
							<Loader2
								aria-hidden="true"
								className="h-3.5 w-3.5 animate-spin"
							/>
						) : (
							<Sparkles aria-hidden="true" className="h-3.5 w-3.5" />
						)}
						{canRetryIndex ? t("retryIndex") : t("index")}
					</Button>
				) : null}

				<Button asChild className="h-8 text-xs" size="sm" variant="outline">
					<a
						download={displayName}
						href={item.fileUrl}
						rel="noopener noreferrer"
						target="_blank"
					>
						<Download aria-hidden="true" className="h-3.5 w-3.5" />
						{t("download")}
					</a>
				</Button>

				<FileRowActionsMenu
					canCreateStorage={canCreateStorage}
					canDeleteStorage={canDeleteStorage}
					canIndex={canIndex}
					canUpdateStorage={canUpdateStorage}
					displayName={displayName}
					isIndexed={isIndexed}
					isIndexingThis={isIndexingThis}
					item={item}
					onDeleteUpload={onDeleteUpload}
					onIndexKnowledge={onIndexKnowledge}
					onMoveUpload={onMoveUpload}
					onRenameUpload={onRenameUpload}
				/>
			</div>
		</li>
	);
}

interface FileRowActionsMenuProps {
	canCreateStorage: boolean;
	canDeleteStorage: boolean;
	canIndex: boolean;
	canUpdateStorage: boolean;
	displayName: string;
	isIndexed: boolean;
	isIndexingThis: boolean;
	item: StorageUploadItem;
	onDeleteUpload: (item: StorageUploadItem) => void;
	onIndexKnowledge: (uploadId: string) => void;
	onMoveUpload: (item: StorageUploadItem) => void;
	onRenameUpload: (item: StorageUploadItem) => void;
}

function FileRowActionsMenu({
	canCreateStorage,
	canDeleteStorage,
	canIndex,
	canUpdateStorage,
	displayName,
	isIndexed,
	isIndexingThis,
	item,
	onDeleteUpload,
	onIndexKnowledge,
	onMoveUpload,
	onRenameUpload,
}: FileRowActionsMenuProps) {
	const t = useTranslations("Files.explorer");
	const locale = useLocale();
	const showIndexOption = canIndex && canCreateStorage;
	const hasMenuActions =
		canUpdateStorage || canDeleteStorage || showIndexOption;

	if (!hasMenuActions) {
		return null;
	}

	return (
		<DropdownMenu dir={getLocaleDirection(locale)}>
			<DropdownMenuTrigger asChild>
				<Button
					aria-label={t("moreActions", { name: displayName })}
					className="size-8"
					size="icon"
					type="button"
					variant="ghost"
				>
					<MoreHorizontal aria-hidden="true" className="h-4 w-4" />
				</Button>
			</DropdownMenuTrigger>
			<DropdownMenuContent align="end" className="w-44">
				{canUpdateStorage ? (
					<>
						<DropdownMenuItem onClick={() => onRenameUpload(item)}>
							<Pencil aria-hidden="true" className="h-3.5 w-3.5" />
							{t("renameFile")}
						</DropdownMenuItem>
						<DropdownMenuItem onClick={() => onMoveUpload(item)}>
							<FolderInput aria-hidden="true" className="h-3.5 w-3.5" />
							{t("moveToFolder")}
						</DropdownMenuItem>
					</>
				) : null}

				{showIndexOption ? (
					<DropdownMenuItem
						disabled={isIndexingThis}
						onClick={() => onIndexKnowledge(item.id)}
					>
						<Sparkles aria-hidden="true" className="h-3.5 w-3.5" />
						{isIndexed ? t("reindex") : t("index")}
					</DropdownMenuItem>
				) : null}

				{canDeleteStorage ? (
					<>
						<DropdownMenuSeparator />
						<DropdownMenuItem
							onClick={() => onDeleteUpload(item)}
							variant="destructive"
						>
							<Trash2 aria-hidden="true" className="h-3.5 w-3.5" />
							{t("deleteFile")}
						</DropdownMenuItem>
					</>
				) : null}
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
