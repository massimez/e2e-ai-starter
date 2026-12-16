"use client";

import { useQuery } from "@tanstack/react-query";
import {
	getPrivateFileProxyUrl,
	IMAGE_UPLOAD_CONTENT_TYPES,
	normalizeStorageContentType,
} from "@workspace/shared/storage";
import { Button } from "@workspace/ui/components/button";
import { ContentLoader } from "@workspace/ui/components/content-loader";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
	DialogTrigger,
} from "@workspace/ui/components/dialog";
import { ErrorState } from "@workspace/ui/components/error-state";
import { Input } from "@workspace/ui/components/input";
import {
	client,
	orgHeadersInit,
	parseApiData,
} from "@workspace/web-core/api-client";
import Image from "next/image";
import { useTranslations } from "next-intl";
import { useState } from "react";
import {
	resolveDisplayFileName,
	WORKSPACE_LOGO_MAX_BYTES,
} from "@/lib/storage-upload";

function ImageOptions({
	disabled,
	images,
	onChoose,
	selectedId,
}: {
	disabled: boolean;
	images: readonly (Parameters<typeof resolveDisplayFileName>[0] & {
		id: string;
	})[];
	onChoose: (id: string) => void;
	selectedId: string | null;
}) {
	return (
		<ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
			{images.map((image) => {
				const name = resolveDisplayFileName(image);
				const isSelected = image.id === selectedId;
				return (
					<li className="min-w-0" key={image.id}>
						<Button
							aria-pressed={isSelected}
							className="w-full min-w-0 justify-start"
							disabled={disabled}
							onClick={() => onChoose(image.id)}
							type="button"
							variant={isSelected ? "secondary" : "outline"}
						>
							<span className="truncate" title={name}>
								{name}
							</span>
						</Button>
					</li>
				);
			})}
		</ul>
	);
}

function useWorkspaceImages({
	enabled,
	organizationId,
	page,
	search,
}: {
	enabled: boolean;
	organizationId: string;
	page: number;
	search: string;
}) {
	return useQuery({
		enabled,
		queryFn: async ({ signal }) =>
			parseApiData(
				await client.api.storage.$get(
					{
						query: {
							kind: "image",
							limit: "12",
							maxBytes: String(WORKSPACE_LOGO_MAX_BYTES),
							page: String(page),
							...(search ? { search } : {}),
							status: "committed",
						},
					},
					{ ...orgHeadersInit(organizationId), init: { signal } }
				)
			),
		select: (data) => ({
			...data,
			items: data.items.filter(
				({ contentType, size }) =>
					size !== null &&
					size > 0 &&
					size <= WORKSPACE_LOGO_MAX_BYTES &&
					IMAGE_UPLOAD_CONTENT_TYPES.some(
						(type) => type === normalizeStorageContentType(contentType)
					)
			),
		}),
		queryKey: ["storage", "image-picker", organizationId, search, page],
	});
}

export function WorkspaceImagePicker({
	disabled,
	onSelect,
	organizationId,
}: {
	disabled: boolean;
	onSelect: (url: string) => Promise<void>;
	organizationId: string;
}) {
	const t = useTranslations("WorkspaceSettings.general.logo.library");
	const tCommon = useTranslations("WorkspaceSettings.common");
	const [open, setOpen] = useState(false);
	const [search, setSearch] = useState("");
	const [page, setPage] = useState(1);
	const [selectedId, setSelectedId] = useState<string | null>(null);
	const [selectionError, setSelectionError] = useState<string | null>(null);
	const imagesQuery = useWorkspaceImages({
		enabled: open,
		organizationId,
		page,
		search,
	});

	async function selectImage(url: string) {
		setSelectionError(null);
		try {
			await onSelect(url);
			setOpen(false);
		} catch (error) {
			setSelectionError(
				error instanceof Error ? error.message : t("saveError")
			);
		}
	}

	const { data, isError, isFetching, isPending, refetch } = imagesQuery;
	const hasNextPage = Boolean(data?.pagination.hasMore) && page < 1000;
	const images = data?.items;
	const selected = images?.find((item) => item.id === selectedId);

	function changePage(nextPage: number) {
		setPage(nextPage);
		setSelectedId(null);
		setSelectionError(null);
	}

	return (
		<Dialog
			onOpenChange={(nextOpen) => {
				setSelectedId(null);
				setSelectionError(null);
				setOpen(nextOpen);
			}}
			open={open}
		>
			<DialogTrigger asChild>
				<Button
					className="h-9 px-2 text-sm text-violet-700 underline-offset-4 hover:underline dark:text-violet-300"
					disabled={disabled}
					type="button"
					variant="link"
				>
					{t("trigger")}
				</Button>
			</DialogTrigger>
			<DialogContent
				className="max-h-[85dvh] overflow-y-auto sm:max-w-xl"
				closeLabel={tCommon("close")}
			>
				<DialogHeader className="pe-10">
					<DialogTitle>{t("title")}</DialogTitle>
					<DialogDescription>{t("description")}</DialogDescription>
				</DialogHeader>
				<form
					className="flex items-center gap-2"
					onSubmit={(event) => {
						event.preventDefault();
						const value = new FormData(event.currentTarget).get("search");
						setSearch(typeof value === "string" ? value.trim() : "");
						changePage(1);
					}}
				>
					<Input
						aria-label={t("searchLabel")}
						defaultValue={search}
						maxLength={255}
						name="search"
						placeholder={t("searchLabel")}
						type="search"
					/>
					<Button type="submit" variant="outline">
						{t("search")}
					</Button>
				</form>
				{isPending ? <ContentLoader label={tCommon("loading")} /> : null}
				{isError ? (
					<ErrorState
						action={
							<Button
								disabled={isFetching}
								onClick={() => void refetch()}
								type="button"
								variant="outline"
							>
								{tCommon("retry")}
							</Button>
						}
						message={t("loadError")}
					/>
				) : null}
				{images?.length === 0 ? (
					<p className="text-muted-foreground text-sm" role="status">
						{t("empty")}
					</p>
				) : null}
				{images?.length ? (
					<ImageOptions
						disabled={disabled || isError}
						images={images}
						onChoose={(id) => {
							setSelectedId(id);
							setSelectionError(null);
						}}
						selectedId={selectedId}
					/>
				) : null}
				{selectionError ? <ErrorState message={selectionError} /> : null}
				{page > 1 || hasNextPage ? (
					<div className="flex justify-between gap-2">
						<Button
							disabled={page === 1 || isFetching}
							onClick={() => changePage(page - 1)}
							size="sm"
							type="button"
							variant="outline"
						>
							{tCommon("previous")}
						</Button>
						<Button
							disabled={!hasNextPage || isFetching}
							onClick={() => changePage(page + 1)}
							size="sm"
							type="button"
							variant="outline"
						>
							{tCommon("next")}
						</Button>
					</div>
				) : null}
				{selected ? (
					<div className="flex items-center justify-between gap-3">
						<Image
							alt=""
							className="bg-muted size-24 rounded-md object-contain"
							height={96}
							src={getPrivateFileProxyUrl(selected.id, organizationId)}
							unoptimized
							width={96}
						/>
						<Button
							disabled={disabled || isError}
							onClick={() => void selectImage(selected.fileUrl)}
							type="button"
						>
							{disabled ? tCommon("saving") : t("useAsLogo")}
						</Button>
					</div>
				) : null}
			</DialogContent>
		</Dialog>
	);
}
