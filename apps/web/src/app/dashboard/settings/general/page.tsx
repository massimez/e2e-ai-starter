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
	useOrganizationMutations,
} from "@/lib/organization-hooks";
import {
	uploadFileToStorage,
	validateImageUploadFile,
} from "@/lib/storage-upload";
import { WorkspaceImagePicker } from "./workspace-image-picker";

function getOrgFormValues(
	source: {
		logo?: string | null;
		metadata?: unknown;
		name?: string | null;
		slug?: string | null;
	},
	includeMetadata: boolean
) {
	const metadata = includeMetadata
		? (source.metadata as { email?: string; website?: string } | null)
		: null;
	return {
		...(includeMetadata
			? {
					email: metadata?.email ?? "",
					website: metadata?.website ?? "",
				}
			: {}),
		logoUrl: source.logo ?? null,
		name: source.name || "",
		slug: source.slug || "",
	};
}

function useOrgProfileForm(params: {
	activeOrg:
		| { id: string; logo?: string | null; name: string; slug: string }
		| null
		| undefined;
	activeOrgId: string | undefined;
	fullOrg:
		| {
				id: string;
				logo?: string | null;
				metadata?: unknown;
				name: string;
				slug: string;
		  }
		| null
		| undefined;
}) {
	const { activeOrg, activeOrgId, fullOrg } = params;
	const [name, setName] = useState("");
	const [slug, setSlug] = useState("");
	const [email, setEmail] = useState("");
	const [website, setWebsite] = useState("");
	const [logoUrl, setLogoUrl] = useState<string | null>(null);
	const [isDirty, setIsDirty] = useState(false);
	const lastSyncedOrgIdRef = useRef<string | undefined>(undefined);
	const hasFullOrgSyncedRef = useRef(false);

	useEffect(() => {
		const orgChanged = lastSyncedOrgIdRef.current !== activeOrgId;
		if (orgChanged) {
			lastSyncedOrgIdRef.current = activeOrgId;
			hasFullOrgSyncedRef.current = false;
			setIsDirty(false);
			const initial = getOrgFormValues(activeOrg ?? {}, true);
			setName(initial.name);
			setSlug(initial.slug);
			setLogoUrl(initial.logoUrl);
			setEmail("");
			setWebsite("");
		}

		if (fullOrg && fullOrg.id === activeOrgId) {
			const shouldSyncFull =
				!(isDirty && hasFullOrgSyncedRef.current) || orgChanged;
			if (shouldSyncFull) {
				hasFullOrgSyncedRef.current = true;
				const next = getOrgFormValues(fullOrg, true);
				setName(next.name);
				setSlug(next.slug);
				setLogoUrl(next.logoUrl);
				setEmail(next.email ?? "");
				setWebsite(next.website ?? "");
			}
			return;
		}

		if (activeOrg && activeOrg.id === activeOrgId && !isDirty) {
			const next = getOrgFormValues(activeOrg, false);
			setName(next.name);
			setSlug(next.slug);
			setLogoUrl(next.logoUrl);
		}
	}, [activeOrgId, activeOrg, fullOrg, isDirty]);

	return {
		email,
		logoUrl,
		name,
		onEmailChange: (value: string) => {
			setIsDirty(true);
			setEmail(value);
		},
		onNameChange: (value: string) => {
			setIsDirty(true);
			setName(value);
		},
		onSlugChange: (value: string) => {
			setIsDirty(true);
			setSlug(value);
		},
		onWebsiteChange: (value: string) => {
			setIsDirty(true);
			setWebsite(value);
		},
		resetDirty: () => setIsDirty(false),
		setLogoUrl: (value: string | null, organizationId: string) => {
			if (lastSyncedOrgIdRef.current === organizationId) {
				setLogoUrl(value);
			}
		},
		setSlug,
		slug,
		website,
	};
}

function validateProfileInput(
	name: string,
	slug: string,
	t: ReturnType<typeof useTranslations<"WorkspaceSettings.general">>
) {
	const trimmedName = name.trim();
	if (!trimmedName) {
		toast.error(t("errors.nameRequired"));
		return null;
	}

	const formattedSlug = sanitizeSlug(slug);
	if (!formattedSlug) {
		toast.error(t("errors.slugRequired"));
		return null;
	}

	return { formattedSlug, trimmedName };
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
	email,
	handleSaveProfile,
	isSubmitting,
	isUploadingLogo,
	name,
	onEmailChange,
	onNameChange,
	onSlugChange,
	onWebsiteChange,
	orgEmailId,
	orgNameId,
	orgSlugId,
	orgWebsiteId,
	slug,
	t,
	tCommon,
	website,
}: {
	canManageSettings: boolean;
	email: string;
	handleSaveProfile: (e: React.FormEvent) => Promise<void>;
	isSubmitting: boolean;
	isUploadingLogo: boolean;
	name: string;
	onEmailChange: (value: string) => void;
	onNameChange: (value: string) => void;
	onSlugChange: (value: string) => void;
	onWebsiteChange: (value: string) => void;
	orgEmailId: string;
	orgNameId: string;
	orgSlugId: string;
	orgWebsiteId: string;
	slug: string;
	t: ReturnType<typeof useTranslations<"WorkspaceSettings.general">>;
	tCommon: ReturnType<typeof useTranslations<"WorkspaceSettings.common">>;
	website: string;
}) {
	return (
		<SettingsSection>
			<SettingsSectionHeader
				description={t("attributes.description")}
				title={t("attributes.title")}
			/>
			<SettingsSectionContent>
				<form className="space-y-6" onSubmit={handleSaveProfile}>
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
								onChange={(e) => onNameChange(e.target.value)}
								placeholder={t("fields.name.placeholder")}
								required
								value={name}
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
									onChange={(e) => onSlugChange(e.target.value)}
									placeholder={t("fields.slug.placeholder")}
									required
									value={slug}
								/>
							</div>
							<p className="text-muted-foreground font-mono text-[11px]">
								{t.rich("fields.slug.identifier", {
									slug: slug || t("fields.slug.fallback"),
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
								onChange={(e) => onEmailChange(e.target.value)}
								placeholder={t("fields.email.placeholder")}
								type="email"
								value={email}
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
								onChange={(e) => onWebsiteChange(e.target.value)}
								placeholder={t("fields.website.placeholder")}
								type="url"
								value={website}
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

function useWorkspaceLogoActions({
	activeOrgId,
	fileInputRef,
	isUploadingLogo,
	logoUrl,
	setIsUploadingLogo,
	setLogoUrl,
	t,
	updateOrganization,
}: {
	activeOrgId: string | undefined;
	fileInputRef: React.RefObject<HTMLInputElement | null>;
	isUploadingLogo: boolean;
	logoUrl: string | null;
	setIsUploadingLogo: React.Dispatch<React.SetStateAction<boolean>>;
	setLogoUrl: (value: string | null, organizationId: string) => void;
	t: ReturnType<typeof useTranslations<"WorkspaceSettings.general">>;
	updateOrganization: ReturnType<
		typeof useOrganizationMutations
	>["updateOrganization"];
}) {
	const tUploadToasts = useTranslations(
		"WorkspaceSettings.hookToasts.storageUpload"
	);
	const saveLogo = async (url: string, organizationId: string) => {
		await updateOrganization({ logo: url, organizationId });
		setLogoUrl(url, organizationId);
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

			await saveLogo(newLogo, activeOrgId);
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
			setLogoUrl(null, activeOrgId);
			await updateOrganization({
				logo: null,
				organizationId: activeOrgId,
			});
			toast.success(t("toasts.logoRemoved"));
		} catch (error) {
			setLogoUrl(previousLogo, activeOrgId);
			toast.error(
				error instanceof Error ? error.message : t("toasts.logoRemoveFailed")
			);
		}
	};
	return { handleLogoUpload, handleRemoveLogo, saveLogo };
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
	const { updateOrganization, isSubmitting } = useOrganizationMutations({
		showToasts: false,
	});

	const orgNameId = useId();
	const orgSlugId = useId();
	const orgEmailId = useId();
	const orgWebsiteId = useId();

	const {
		email,
		logoUrl,
		name,
		onEmailChange,
		onNameChange,
		onSlugChange,
		onWebsiteChange,
		resetDirty,
		setLogoUrl,
		setSlug,
		slug,
		website,
	} = useOrgProfileForm({ activeOrg, activeOrgId, fullOrg });
	const [isUploadingLogo, setIsUploadingLogo] = useState(false);
	const fileInputRef = useRef<HTMLInputElement>(null);

	const handleSaveProfile = async (e: React.FormEvent) => {
		e.preventDefault();
		if (!activeOrgId || isUploadingLogo) {
			return;
		}

		const validated = validateProfileInput(name, slug, t);
		if (!validated) {
			return;
		}

		try {
			await updateOrganization({
				logo: logoUrl,
				metadata: {
					email: email.trim(),
					website: website.trim(),
				},
				name: validated.trimmedName,
				organizationId: activeOrgId,
				slug: validated.formattedSlug,
			});
			resetDirty();
			setSlug(validated.formattedSlug);
			toast.success(t("toasts.profileUpdated"));
		} catch (error) {
			toast.error(
				error instanceof Error ? error.message : t("toasts.profileUpdateFailed")
			);
		}
	};

	const { handleLogoUpload, handleRemoveLogo, saveLogo } =
		useWorkspaceLogoActions({
			activeOrgId,
			fileInputRef,
			isUploadingLogo,
			logoUrl,
			setIsUploadingLogo,
			setLogoUrl,
			t,
			updateOrganization,
		});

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
			<WorkspaceLogoSection
				canManageSettings={canManageSettings}
				fileInputRef={fileInputRef}
				isSubmitting={isSubmitting}
				isUploadingLogo={isUploadingLogo}
				logoUrl={logoUrl}
				mediaPicker={
					activeOrgId && canManageSettings && hasPermission("storage:read") ? (
						<WorkspaceImagePicker
							disabled={isSubmitting || isUploadingLogo}
							key={activeOrgId}
							onSelect={(url) => saveLogo(url, activeOrgId)}
							organizationId={activeOrgId}
						/>
					) : null
				}
				name={name}
				onLogoUpload={handleLogoUpload}
				onRemoveLogo={handleRemoveLogo}
			/>

			<WorkspaceProfileForm
				canManageSettings={canManageSettings}
				email={email}
				handleSaveProfile={handleSaveProfile}
				isSubmitting={isSubmitting}
				isUploadingLogo={isUploadingLogo}
				name={name}
				onEmailChange={onEmailChange}
				onNameChange={onNameChange}
				onSlugChange={onSlugChange}
				onWebsiteChange={onWebsiteChange}
				orgEmailId={orgEmailId}
				orgNameId={orgNameId}
				orgSlugId={orgSlugId}
				orgWebsiteId={orgWebsiteId}
				slug={slug}
				t={t}
				tCommon={tCommon}
				website={website}
			/>
		</SettingsPage>
	);
}
