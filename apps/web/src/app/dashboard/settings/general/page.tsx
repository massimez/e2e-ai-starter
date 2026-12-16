"use client";

import {
	Avatar,
	AvatarFallback,
	AvatarImage,
} from "@workspace/ui/components/avatar";
import { Badge } from "@workspace/ui/components/badge";
import { Button } from "@workspace/ui/components/button";
import { ContentLoader } from "@workspace/ui/components/content-loader";
import { Input } from "@workspace/ui/components/input";
import { Label } from "@workspace/ui/components/label";
import { sanitizeSlug } from "@workspace/ui/lib/utils";
import { Camera, Loader2, Lock, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useId, useRef, useState } from "react";
import { toast } from "sonner";
import {
	useCurrentOrganization,
	useUpdateOrgMutation,
} from "@/lib/organization-hooks";
import {
	uploadFileToStorage,
	validateImageUploadFile,
} from "@/lib/storage-upload";
import { WorkspaceImagePicker } from "./workspace-image-picker";

interface OrgProfileFields {
	email: string;
	name: string;
	slug: string;
	website: string;
}

interface OrgSource {
	id: string;
	logo?: string | null;
	metadata?: unknown;
	name: string;
	slug: string;
}

function parseOrgMetadata(
	raw: unknown
): { email?: string; website?: string } | null {
	if (!raw) {
		return null;
	}
	if (typeof raw === "string") {
		try {
			const parsed: unknown = JSON.parse(raw);
			return typeof parsed === "object" && parsed !== null
				? (parsed as { email?: string; website?: string })
				: null;
		} catch {
			return null;
		}
	}
	return typeof raw === "object"
		? (raw as { email?: string; website?: string })
		: null;
}

function extractProfileFields(source: Partial<OrgSource> | null | undefined): {
	fields: OrgProfileFields;
	logoUrl: string | null;
} {
	const metadata = parseOrgMetadata(source?.metadata);
	return {
		fields: {
			email: metadata?.email ?? "",
			name: source?.name || "",
			slug: source?.slug || "",
			website: metadata?.website ?? "",
		},
		logoUrl: source?.logo ?? null,
	};
}

function WorkspaceLogoSection({
	canManageSettings,
	fileInputRef,
	isSubmitting,
	isUploadingLogo,
	logoUrl,
	mediaPicker,
	name,
	onLogoUpload,
	onRemoveLogo,
}: {
	canManageSettings: boolean;
	fileInputRef: React.RefObject<HTMLInputElement | null>;
	isSubmitting: boolean;
	isUploadingLogo: boolean;
	logoUrl: string | null;
	mediaPicker?: React.ReactNode;
	name: string;
	onLogoUpload: (e: React.ChangeEvent<HTMLInputElement>) => Promise<void>;
	onRemoveLogo: () => Promise<void>;
}) {
	const t = useTranslations("WorkspaceSettings.general.logo");
	const initials = name
		.trim()
		.split(" ")
		.filter(Boolean)
		.slice(0, 2)
		.map((word) => Array.from(word)[0])
		.join("")
		.toUpperCase();
	const busy = isSubmitting || isUploadingLogo;
	const hintId = useId();
	return (
		<div className="flex flex-col items-center border-y py-5 text-center">
			<div className="group/logo relative">
				<button
					aria-describedby={canManageSettings ? hintId : undefined}
					aria-label={canManageSettings ? t("uploadAriaLabel") : t("title")}
					className="group ring-border relative block size-24 overflow-hidden rounded-2xl ring-1 transition-shadow focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-violet-500 enabled:cursor-pointer enabled:hover:ring-2 enabled:hover:ring-violet-400"
					disabled={!canManageSettings || busy}
					onClick={() => fileInputRef.current?.click()}
					title={canManageSettings ? t("uploadAriaLabel") : undefined}
					type="button"
				>
					<Avatar className="bg-card size-full rounded-none">
						{logoUrl ? (
							<AvatarImage alt="" className="object-contain" src={logoUrl} />
						) : null}
						<AvatarFallback className="rounded-none bg-violet-100 text-3xl font-semibold tracking-tight text-violet-900 dark:bg-violet-950 dark:text-violet-200">
							{initials || "W"}
						</AvatarFallback>
					</Avatar>
					{canManageSettings ? (
						<span className="absolute inset-0 grid place-items-center bg-black/50 text-white opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
							<Camera aria-hidden="true" className="size-4" />
						</span>
					) : null}
				</button>
				{canManageSettings && logoUrl ? (
					<button
						aria-label={t("remove")}
						className="bg-card text-muted-foreground hover:text-destructive focus-visible:outline-ring absolute -end-2 -top-2 grid size-8 place-items-center rounded-full border shadow-xs transition-opacity group-focus-within/logo:opacity-100 group-hover/logo:opacity-100 focus-visible:outline-2 focus-visible:outline-offset-2 enabled:cursor-pointer disabled:opacity-50 [@media(hover:hover)_and_(pointer:fine)]:size-6 [@media(hover:hover)_and_(pointer:fine)]:opacity-0"
						disabled={busy}
						onClick={onRemoveLogo}
						title={t("remove")}
						type="button"
					>
						<X aria-hidden="true" className="size-3.5" />
					</button>
				) : null}
			</div>
			{canManageSettings ? (
				<div className="mt-2">
					<input
						accept="image/png,image/jpeg,image/webp,image/gif"
						aria-label={t("fileInputAriaLabel")}
						className="hidden"
						disabled={busy}
						onChange={onLogoUpload}
						ref={fileInputRef}
						type="file"
					/>
					{mediaPicker}
					<p
						className="text-muted-foreground text-xs"
						id={hintId}
						role="status"
					>
						{isUploadingLogo ? t("uploading") : t("hint")}
					</p>
				</div>
			) : null}
		</div>
	);
}

const profileFields = [
	{ key: "name", type: "text" },
	{ key: "slug", type: "text" },
	{ key: "email", type: "email" },
	{ key: "website", type: "url" },
] as const;

function WorkspaceProfileForm({
	canManageSettings,
	fields,
	isDirty,
	onDiscard,
	isSubmitting,
	isUploadingLogo,
	onFieldChange,
	onSubmit,
}: {
	canManageSettings: boolean;
	fields: OrgProfileFields;
	isDirty: boolean;
	onDiscard: () => void;
	isSubmitting: boolean;
	isUploadingLogo: boolean;
	onFieldChange: <K extends keyof OrgProfileFields>(
		key: K,
		value: OrgProfileFields[K]
	) => void;
	onSubmit: (e: React.FormEvent) => Promise<void>;
}) {
	const t = useTranslations("WorkspaceSettings.general");
	const tCommon = useTranslations("WorkspaceSettings.common");
	const prefix = useId();

	return (
		<form onSubmit={onSubmit}>
			<div className="space-y-4 py-4">
				{profileFields.map(({ key, type }) => {
					const id = `${prefix}-${key}`;
					return (
						<div
							className="grid items-start gap-1.5 @xl:grid-cols-[minmax(9rem,25%)_1fr] @xl:gap-4"
							key={key}
						>
							<Label className="text-sm font-medium @xl:pt-3.5" htmlFor={id}>
								{t(`fields.${key}.label`)}
							</Label>
							<div className="min-w-0 space-y-1.5">
								<Input
									aria-describedby={key === "slug" ? `${id}-hint` : undefined}
									className="bg-card border-foreground/20 h-12 rounded-lg px-4 shadow-none focus-visible:border-violet-600 focus-visible:ring-violet-500/20 md:text-base"
									dir={key === "name" ? undefined : "ltr"}
									disabled={!canManageSettings || isSubmitting}
									id={id}
									onChange={(e) => onFieldChange(key, e.target.value)}
									placeholder={t(`fields.${key}.placeholder`)}
									required={key === "name" || key === "slug"}
									type={type}
									value={fields[key]}
								/>
								{key === "slug" ? (
									<p
										className="text-muted-foreground text-xs"
										id={`${id}-hint`}
									>
										{t("fields.slug.hint")}
									</p>
								) : null}
							</div>
						</div>
					);
				})}
			</div>
			{canManageSettings ? (
				<div className="flex flex-wrap justify-end gap-2 border-t pt-4">
					{isDirty ? (
						<Button
							className="@max-lg:flex-1"
							disabled={isSubmitting}
							onClick={onDiscard}
							size="lg"
							type="button"
							variant="ghost"
						>
							{tCommon("discard")}
						</Button>
					) : null}
					<Button
						className="bg-violet-600 text-white hover:bg-violet-700 focus-visible:ring-violet-500 @max-lg:flex-1"
						disabled={!isDirty || isSubmitting || isUploadingLogo}
						size="lg"
						type="submit"
						variant="primary"
					>
						{isSubmitting ? (
							<>
								<Loader2 aria-hidden="true" className="size-5 animate-spin" />
								{tCommon("saving")}
							</>
						) : (
							tCommon("saveChanges")
						)}
					</Button>
				</div>
			) : null}
		</form>
	);
}

function useLogoManager({
	activeOrgId,
	logoUrl,
	setLogoUrl,
	updateOrganization,
}: {
	activeOrgId: string | undefined;
	logoUrl: string | null;
	setLogoUrl: React.Dispatch<React.SetStateAction<string | null>>;
	updateOrganization: ReturnType<typeof useUpdateOrgMutation>["mutateAsync"];
}) {
	const t = useTranslations("WorkspaceSettings.general");
	const tUploadToasts = useTranslations(
		"WorkspaceSettings.hookToasts.storageUpload"
	);
	const [isUploadingLogo, setIsUploadingLogo] = useState(false);
	const fileInputRef = useRef<HTMLInputElement>(null);

	const saveLogo = async (url: string) => {
		if (!activeOrgId) {
			return;
		}
		await updateOrganization({ logo: url, organizationId: activeOrgId });
		setLogoUrl(url);
		toast.success(t("toasts.logoUpdated"));
	};

	const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
		const file = e.target.files?.[0];
		if (!(file && activeOrgId)) {
			return;
		}

		const validationError = validateImageUploadFile(file, undefined, {
			invalidType: tUploadToasts("invalidType"),
			maxSize: (max) => tUploadToasts("maxSize", { max }),
		});
		if (validationError) {
			toast.error(validationError);
			if (fileInputRef.current) {
				fileInputRef.current.value = "";
			}
			return;
		}

		try {
			setIsUploadingLogo(true);
			const newLogo = await uploadFileToStorage(
				file,
				{
					missingFileUrl: tUploadToasts("missingFileUrl"),
					uploadFailed: tUploadToasts("uploadFailed"),
				},
				activeOrgId
			);
			await saveLogo(newLogo);
		} catch (error) {
			toast.error(
				error instanceof Error ? error.message : t("toasts.logoUploadFailed")
			);
		} finally {
			setIsUploadingLogo(false);
			if (fileInputRef.current) {
				fileInputRef.current.value = "";
			}
		}
	};

	const handleRemoveLogo = async () => {
		if (!activeOrgId || isUploadingLogo) {
			return;
		}
		const previousLogo = logoUrl;
		try {
			setLogoUrl(null);
			await updateOrganization({ logo: null, organizationId: activeOrgId });
			toast.success(t("toasts.logoRemoved"));
		} catch (error) {
			setLogoUrl(previousLogo);
			toast.error(
				error instanceof Error ? error.message : t("toasts.logoRemoveFailed")
			);
		}
	};

	return {
		fileInputRef,
		handleLogoUpload,
		handleRemoveLogo,
		isUploadingLogo,
		saveLogo,
	};
}

function GeneralSettingsForm({
	activeOrg,
	activeOrgId,
	canManageSettings,
	canReadStorage,
	fullOrg,
}: {
	activeOrg: OrgSource | null | undefined;
	activeOrgId: string | undefined;
	canManageSettings: boolean;
	canReadStorage: boolean;
	fullOrg: OrgSource | null | undefined;
}) {
	const t = useTranslations("WorkspaceSettings.general");
	const { isPending: isSubmitting, mutateAsync: updateOrganization } =
		useUpdateOrgMutation({ showToasts: false });

	const initial = extractProfileFields(
		fullOrg?.id === activeOrgId ? fullOrg : activeOrg
	);
	const [edits, setEdits] = useState<Partial<OrgProfileFields>>({});
	const fields = { ...initial.fields, ...edits };
	const isDirty = profileFields.some(
		({ key }) => fields[key] !== initial.fields[key]
	);
	const [logoUrl, setLogoUrl] = useState(initial.logoUrl);

	useEffect(() => {
		setLogoUrl(initial.logoUrl);
	}, [initial.logoUrl]);

	const {
		fileInputRef,
		handleLogoUpload,
		handleRemoveLogo,
		isUploadingLogo,
		saveLogo,
	} = useLogoManager({ activeOrgId, logoUrl, setLogoUrl, updateOrganization });

	const handleFieldChange = <K extends keyof OrgProfileFields>(
		key: K,
		value: OrgProfileFields[K]
	) => {
		setEdits((prev) => {
			if (value !== initial.fields[key]) {
				return { ...prev, [key]: value };
			}
			const { [key]: _restored, ...remaining } = prev;
			return remaining;
		});
	};

	const handleSaveProfile = async (e: React.FormEvent) => {
		e.preventDefault();
		if (
			!(activeOrgId && canManageSettings && isDirty) ||
			isSubmitting ||
			isUploadingLogo
		) {
			return;
		}

		const trimmedName = fields.name.trim();
		if (!trimmedName) {
			toast.error(t("errors.nameRequired"));
			return;
		}
		const formattedSlug = sanitizeSlug(fields.slug);
		if (!formattedSlug) {
			toast.error(t("errors.slugRequired"));
			return;
		}

		try {
			await updateOrganization({
				metadata: {
					email: fields.email.trim(),
					website: fields.website.trim(),
				},
				name: trimmedName,
				organizationId: activeOrgId,
				slug: formattedSlug,
			});
			setEdits({});
			toast.success(t("toasts.profileUpdated"));
		} catch (error) {
			toast.error(
				error instanceof Error ? error.message : t("toasts.profileUpdateFailed")
			);
		}
	};

	return (
		<>
			<WorkspaceLogoSection
				canManageSettings={canManageSettings}
				fileInputRef={fileInputRef}
				isSubmitting={isSubmitting}
				isUploadingLogo={isUploadingLogo}
				logoUrl={logoUrl}
				mediaPicker={
					activeOrgId && canManageSettings && canReadStorage ? (
						<WorkspaceImagePicker
							disabled={isSubmitting || isUploadingLogo}
							key={activeOrgId}
							onSelect={saveLogo}
							organizationId={activeOrgId}
						/>
					) : null
				}
				name={fields.name}
				onLogoUpload={handleLogoUpload}
				onRemoveLogo={handleRemoveLogo}
			/>

			<WorkspaceProfileForm
				canManageSettings={canManageSettings}
				fields={fields}
				isDirty={isDirty}
				isSubmitting={isSubmitting}
				isUploadingLogo={isUploadingLogo}
				onDiscard={() => setEdits({})}
				onFieldChange={handleFieldChange}
				onSubmit={handleSaveProfile}
			/>
		</>
	);
}

export default function GeneralSettingsPage() {
	const t = useTranslations("WorkspaceSettings.general");
	const tCommon = useTranslations("WorkspaceSettings.common");
	const {
		fullOrg,
		activeOrg,
		activeOrgId,
		canManageSettings,
		hasPermission,
		isLoading,
	} = useCurrentOrganization();

	if (isLoading && !activeOrg) {
		return <ContentLoader label={tCommon("loading")} />;
	}

	return (
		<div className="@container">
			<header className="flex flex-wrap items-center gap-3 pb-5">
				<h1 className="text-2xl font-semibold tracking-tight">{t("title")}</h1>
				{!canManageSettings && (
					<Badge className="gap-1" variant="outline">
						<Lock aria-hidden="true" className="size-3" />{" "}
						{t("badges.readOnly")}
					</Badge>
				)}
			</header>
			<GeneralSettingsForm
				activeOrg={activeOrg}
				activeOrgId={activeOrgId}
				canManageSettings={canManageSettings}
				canReadStorage={hasPermission("storage:read")}
				fullOrg={fullOrg}
				key={activeOrgId ?? "none"}
			/>
		</div>
	);
}
