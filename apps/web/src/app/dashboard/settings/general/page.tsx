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
import {
	SettingsPage,
	SettingsSection,
	SettingsSectionContent,
	SettingsSectionHeader,
} from "@workspace/ui/components/settings-shell";
import { sanitizeSlug } from "@workspace/ui/lib/utils";
import {
	Building2,
	Camera,
	CheckCircle2,
	Globe,
	ImagePlus,
	Loader2,
	Lock,
	Mail,
	Trash2,
} from "lucide-react";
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
	const fallbackInitials = name ? name.charAt(0).toUpperCase() : "W";

	return (
		<SettingsSection>
			<SettingsSectionHeader
				description={t("description")}
				title={t("title")}
			/>
			<SettingsSectionContent>
				<div className="flex flex-col items-center gap-6 sm:flex-row sm:items-center">
					<button
						aria-label={t("uploadAriaLabel")}
						className="group border-border/70 focus-visible:ring-ring relative h-24 w-24 cursor-pointer overflow-hidden rounded-2xl border-2 p-0 shadow-xs transition-transform hover:scale-105 focus-visible:ring-2 focus-visible:outline-hidden"
						disabled={!canManageSettings || isUploadingLogo}
						onClick={() => fileInputRef.current?.click()}
						type="button"
					>
						<Avatar className="h-full w-full rounded-2xl">
							{logoUrl ? <AvatarImage alt={name} src={logoUrl} /> : null}
							<AvatarFallback className="from-primary/20 via-primary/10 to-primary/5 text-primary rounded-2xl bg-linear-to-br text-3xl font-bold">
								{fallbackInitials}
							</AvatarFallback>
						</Avatar>

						{canManageSettings ? (
							<div className="absolute inset-0 flex flex-col items-center justify-center bg-black/50 text-white opacity-0 transition-opacity group-hover:opacity-100">
								<Camera className="h-5 w-5" />
								<span className="mt-1 text-[10px] font-medium">
									{t("change")}
								</span>
							</div>
						) : null}
					</button>

					<div className="space-y-3 text-center sm:text-start">
						<div className="flex flex-wrap items-center justify-center gap-2.5 sm:justify-start">
							<input
								accept="image/png,image/jpeg,image/webp,image/gif"
								aria-label={t("fileInputAriaLabel")}
								className="hidden"
								disabled={!canManageSettings || isUploadingLogo || isSubmitting}
								onChange={onLogoUpload}
								ref={fileInputRef}
								type="file"
							/>
							<Button
								disabled={!canManageSettings || isUploadingLogo || isSubmitting}
								onClick={() => fileInputRef.current?.click()}
								size="sm"
								type="button"
								variant="outline"
							>
								{isUploadingLogo ? (
									<>
										<Loader2 className="me-2 h-4 w-4 animate-spin" />
										{t("uploading")}
									</>
								) : (
									<>
										<ImagePlus className="me-2 h-4 w-4" />
										{t("uploadNew")}
									</>
								)}
							</Button>

							{mediaPicker}
							{logoUrl ? (
								<Button
									disabled={
										!canManageSettings || isSubmitting || isUploadingLogo
									}
									onClick={onRemoveLogo}
									size="sm"
									type="button"
									variant="ghost"
								>
									<Trash2 className="text-destructive me-2 h-4 w-4" />
									{t("remove")}
								</Button>
							) : null}
						</div>
						<p className="text-muted-foreground text-xs">{t("hint")}</p>
					</div>
				</div>
			</SettingsSectionContent>
		</SettingsSection>
	);
}

function WorkspaceProfileForm({
	canManageSettings,
	fields,
	isSubmitting,
	isUploadingLogo,
	onFieldChange,
	onSubmit,
}: {
	canManageSettings: boolean;
	fields: OrgProfileFields;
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
	const orgNameId = useId();
	const orgSlugId = useId();
	const orgEmailId = useId();
	const orgWebsiteId = useId();

	return (
		<SettingsSection>
			<SettingsSectionHeader
				description={t("attributes.description")}
				title={t("attributes.title")}
			/>
			<SettingsSectionContent>
				<form className="space-y-6" onSubmit={onSubmit}>
					<div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
						<div className="space-y-2">
							<Label
								className="text-foreground flex items-center gap-1.5 text-xs font-medium"
								htmlFor={orgNameId}
							>
								<Building2 className="text-muted-foreground h-3.5 w-3.5" />
								{t("fields.name.label")}
							</Label>
							<Input
								disabled={!canManageSettings || isSubmitting}
								id={orgNameId}
								onChange={(e) => onFieldChange("name", e.target.value)}
								placeholder={t("fields.name.placeholder")}
								required
								value={fields.name}
							/>
						</div>

						<div className="space-y-2">
							<Label
								className="text-foreground flex items-center gap-1.5 text-xs font-medium"
								htmlFor={orgSlugId}
							>
								{t("fields.slug.label")}
							</Label>
							<div className="relative">
								<Input
									dir="ltr"
									disabled={!canManageSettings || isSubmitting}
									id={orgSlugId}
									onChange={(e) => onFieldChange("slug", e.target.value)}
									placeholder={t("fields.slug.placeholder")}
									required
									value={fields.slug}
								/>
							</div>
							<p className="text-muted-foreground font-mono text-[11px]">
								{t.rich("fields.slug.identifier", {
									slug: fields.slug || t("fields.slug.fallback"),
									value: (chunks) => (
										<bdi className="text-foreground" dir="ltr">
											{chunks}
										</bdi>
									),
								})}
							</p>
						</div>

						<div className="space-y-2">
							<Label
								className="text-foreground flex items-center gap-1.5 text-xs font-medium"
								htmlFor={orgEmailId}
							>
								<Mail className="text-muted-foreground h-3.5 w-3.5" />
								{t("fields.email.label")}
							</Label>
							<Input
								dir="ltr"
								disabled={!canManageSettings || isSubmitting}
								id={orgEmailId}
								onChange={(e) => onFieldChange("email", e.target.value)}
								placeholder={t("fields.email.placeholder")}
								type="email"
								value={fields.email}
							/>
						</div>

						<div className="space-y-2">
							<Label
								className="text-foreground flex items-center gap-1.5 text-xs font-medium"
								htmlFor={orgWebsiteId}
							>
								<Globe className="text-muted-foreground h-3.5 w-3.5" />
								{t("fields.website.label")}
							</Label>
							<Input
								dir="ltr"
								disabled={!canManageSettings || isSubmitting}
								id={orgWebsiteId}
								onChange={(e) => onFieldChange("website", e.target.value)}
								placeholder={t("fields.website.placeholder")}
								type="url"
								value={fields.website}
							/>
						</div>
					</div>

					{canManageSettings ? (
						<div className="border-border/50 flex items-center justify-end border-t pt-5">
							<Button
								disabled={isSubmitting || isUploadingLogo}
								size="sm"
								type="submit"
								variant="primary"
							>
								{isSubmitting ? (
									<>
										<Loader2 className="me-2 h-4 w-4 animate-spin" />
										{tCommon("saving")}
									</>
								) : (
									tCommon("saveChanges")
								)}
							</Button>
						</div>
					) : null}
				</form>
			</SettingsSectionContent>
		</SettingsSection>
	);
}

function WorkspaceAccessBadge({
	canManageSettings,
}: {
	canManageSettings: boolean;
}) {
	const t = useTranslations("WorkspaceSettings.general.badges");
	return canManageSettings ? (
		<Badge
			className="gap-1 border-emerald-500/20 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
			variant="outline"
		>
			<CheckCircle2 aria-hidden="true" className="size-3" />{" "}
			{t("liveWorkspace")}
		</Badge>
	) : (
		<Badge
			className="gap-1 border-amber-500/20 bg-amber-500/10 text-amber-600 dark:text-amber-400"
			variant="outline"
		>
			<Lock aria-hidden="true" className="size-3" /> {t("readOnly")}
		</Badge>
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
	const [fields, setFields] = useState<OrgProfileFields>(initial.fields);
	const [logoUrl, setLogoUrl] = useState<string | null>(initial.logoUrl);
	const [isDirty, setIsDirty] = useState(false);
	const hasFullOrgSyncedRef = useRef(fullOrg?.id === activeOrgId);

	useEffect(() => {
		if (fullOrg && fullOrg.id === activeOrgId) {
			if (!hasFullOrgSyncedRef.current) {
				hasFullOrgSyncedRef.current = true;
				const next = extractProfileFields(fullOrg);
				if (isDirty) {
					setFields((prev) => ({
						...prev,
						email: prev.email || next.fields.email,
						website: prev.website || next.fields.website,
					}));
				} else {
					setFields(next.fields);
					setLogoUrl(next.logoUrl);
				}
			} else if (!isDirty) {
				const next = extractProfileFields(fullOrg);
				setFields(next.fields);
				setLogoUrl(next.logoUrl);
			}
			return;
		}
		if (activeOrg && activeOrg.id === activeOrgId && !isDirty) {
			setFields((prev) => ({
				...prev,
				name: activeOrg.name || "",
				slug: activeOrg.slug || "",
			}));
			setLogoUrl(activeOrg.logo ?? null);
		}
	}, [activeOrg, activeOrgId, fullOrg, isDirty]);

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
		setIsDirty(true);
		setFields((prev) => ({ ...prev, [key]: value }));
	};

	const handleSaveProfile = async (e: React.FormEvent) => {
		e.preventDefault();
		if (!activeOrgId || isUploadingLogo) {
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
				logo: logoUrl,
				metadata: {
					email: fields.email.trim(),
					website: fields.website.trim(),
				},
				name: trimmedName,
				organizationId: activeOrgId,
				slug: formattedSlug,
			});
			setIsDirty(false);
			setFields((prev) => ({ ...prev, slug: formattedSlug }));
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
				isSubmitting={isSubmitting}
				isUploadingLogo={isUploadingLogo}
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
		<SettingsPage
			description={t("description")}
			title={t("title")}
			titleAccessory={
				<WorkspaceAccessBadge canManageSettings={canManageSettings} />
			}
		>
			<GeneralSettingsForm
				activeOrg={activeOrg}
				activeOrgId={activeOrgId}
				canManageSettings={canManageSettings}
				canReadStorage={hasPermission("storage:read")}
				fullOrg={fullOrg}
				key={activeOrgId ?? "none"}
			/>
		</SettingsPage>
	);
}
