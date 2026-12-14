"use client";

import { useQueryClient } from "@tanstack/react-query";
import { APP_CONFIG } from "@workspace/shared/config";
import { BrandMark } from "@workspace/ui/components/brand-mark";
import { Button } from "@workspace/ui/components/button";
import { Input } from "@workspace/ui/components/input";
import { Label } from "@workspace/ui/components/label";
import { sanitizeSlug } from "@workspace/ui/lib/utils";
import { AlertCircle, Building2, Loader2, LogOut } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { type FormEvent, useId, useState } from "react";
import { toast } from "sonner";
import { LanguageSwitcher } from "@/components/language-switcher";
import { ThemeToggle } from "@/components/theme-toggle";
import { signOut } from "@/lib/auth-client";
import { useCreateOrgMutation } from "@/lib/organization-hooks";

interface OnboardingWorkspaceFormProps {
	nextPath: string;
	userEmail: string;
	userName: string;
}

function WorkspaceSetupFields({
	errorId,
	errorMessage,
	handleNameChange,
	handleSlugChange,
	handleSubmit,
	isBusy,
	isCreatingOrganization,
	name,
	nameId,
	normalizedPreviewSlug,
	slug,
	slugId,
	t,
}: {
	errorId: string;
	errorMessage: string | null;
	handleNameChange: (value: string) => void;
	handleSlugChange: (value: string) => void;
	handleSubmit: (event: FormEvent<HTMLFormElement>) => Promise<void>;
	isBusy: boolean;
	isCreatingOrganization: boolean;
	name: string;
	nameId: string;
	normalizedPreviewSlug: string;
	slug: string;
	slugId: string;
	t: ReturnType<typeof useTranslations<"Onboarding">>;
}) {
	return (
		<form
			aria-describedby={errorMessage ? errorId : undefined}
			className="space-y-5"
			onSubmit={(event) => void handleSubmit(event)}
		>
			<div className="space-y-1.5">
				<Label className="text-sm font-medium" htmlFor={nameId}>
					{t("form.nameLabel")}
				</Label>
				<Input
					autoComplete="organization"
					autoFocus
					disabled={isBusy}
					id={nameId}
					maxLength={80}
					name="name"
					onChange={(event) => handleNameChange(event.target.value)}
					placeholder={t("form.namePlaceholder")}
					required
					value={name}
				/>
			</div>

			<div className="space-y-1.5">
				<Label className="text-sm font-medium" htmlFor={slugId}>
					{t("form.slugLabel")}
				</Label>
				<div
					className="flex items-center overflow-hidden rounded-md border"
					dir="ltr"
				>
					<span className="bg-muted/40 text-muted-foreground border-e px-3 py-2 font-mono text-xs select-none">
						workspace /
					</span>
					<Input
						aria-label={t("form.slugLabel")}
						autoCapitalize="none"
						autoCorrect="off"
						className="border-0 font-mono text-sm shadow-none focus-visible:ring-0"
						disabled={isBusy}
						id={slugId}
						maxLength={80}
						name="slug"
						onChange={(event) => handleSlugChange(event.target.value)}
						placeholder={t("form.slugPlaceholder")}
						spellCheck={false}
						value={slug}
					/>
				</div>
				<p className="text-muted-foreground text-xs">
					{normalizedPreviewSlug
						? t.rich("form.slugHintWithPreview", {
								code: (chunks) => (
									<code className="text-foreground font-mono" dir="ltr">
										{chunks}
									</code>
								),
								slug: normalizedPreviewSlug,
							})
						: t("form.slugHint")}
				</p>
			</div>

			{errorMessage ? (
				<div
					className="border-destructive/30 bg-destructive/10 text-destructive flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-sm"
					id={errorId}
					role="alert"
				>
					<AlertCircle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
					<span>{errorMessage}</span>
				</div>
			) : null}

			<Button
				className="w-full"
				disabled={isBusy || name.trim().length === 0}
				type="submit"
				variant="primary"
			>
				{isCreatingOrganization ? (
					<>
						<Loader2 aria-hidden="true" className="me-2 h-4 w-4 animate-spin" />
						{t("form.submitting")}
					</>
				) : (
					t("form.submit")
				)}
			</Button>
		</form>
	);
}

function OnboardingHeader({
	handleSignOut,
	isBusy,
	t,
	userEmail,
}: {
	handleSignOut: () => Promise<void>;
	isBusy: boolean;
	t: ReturnType<typeof useTranslations<"Onboarding">>;
	userEmail: string;
}) {
	return (
		<header className="border-border/70 bg-background/95 sticky top-0 z-40 w-full border-b backdrop-blur-xs">
			<div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
				<div className="text-foreground flex min-w-0 items-center gap-2.5 text-base font-semibold tracking-tight">
					<BrandMark className="h-7 w-7" />
					<span className="truncate">{APP_CONFIG.name}</span>
				</div>

				<div className="flex shrink-0 items-center gap-2">
					<span className="text-muted-foreground hidden max-w-52 truncate text-xs sm:inline">
						<bdi dir="ltr">{userEmail}</bdi>
					</span>
					<LanguageSwitcher />
					<ThemeToggle />
					<Button
						className="gap-1.5"
						disabled={isBusy}
						onClick={() => void handleSignOut()}
						size="sm"
						type="button"
						variant="ghost"
					>
						<LogOut aria-hidden="true" className="h-4 w-4 rtl:rotate-180" />
						<span>{t("header.signOut")}</span>
					</Button>
				</div>
			</div>
		</header>
	);
}

export function OnboardingWorkspaceForm({
	nextPath,
	userEmail,
	userName,
}: OnboardingWorkspaceFormProps) {
	const router = useRouter();
	const t = useTranslations("Onboarding");
	const nameId = useId();
	const slugId = useId();
	const errorId = useId();

	const queryClient = useQueryClient();
	const { isPending: isCreatingOrganization, mutateAsync: createOrganization } =
		useCreateOrgMutation({ showToasts: false });

	const [name, setName] = useState("");
	const [slug, setSlug] = useState("");
	const [isSlugManuallyEdited, setIsSlugManuallyEdited] = useState(false);
	const [errorMessage, setErrorMessage] = useState<string | null>(null);
	const [isSigningOut, setIsSigningOut] = useState(false);

	const normalizedPreviewSlug = sanitizeSlug(slug.trim() || name.trim());

	const handleNameChange = (value: string) => {
		setName(value);
		if (!isSlugManuallyEdited) {
			setSlug(sanitizeSlug(value));
		}
		if (errorMessage) {
			setErrorMessage(null);
		}
	};

	const handleSlugChange = (value: string) => {
		setIsSlugManuallyEdited(true);
		setSlug(value);
		if (errorMessage) {
			setErrorMessage(null);
		}
	};

	const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		const trimmedName = name.trim();
		if (!trimmedName) {
			setErrorMessage(t("errors.nameRequired"));
			return;
		}

		const finalSlug = sanitizeSlug(slug.trim() || trimmedName);
		if (!finalSlug) {
			setErrorMessage(t("errors.slugInvalid"));
			return;
		}

		setErrorMessage(null);

		try {
			await createOrganization({ name: trimmedName, slug: finalSlug });
			toast.success(t("notices.created"));
			router.replace(nextPath);
			router.refresh();
		} catch (error) {
			setErrorMessage(
				error instanceof Error ? error.message : t("errors.createFailed")
			);
		}
	};

	const handleSignOut = async () => {
		try {
			setIsSigningOut(true);
			const res = await signOut();
			if (res.error) {
				toast.error(res.error.message || t("errors.signOutFailed"));
				return;
			}
			queryClient.clear();
			router.replace("/");
			router.refresh();
		} catch (error) {
			toast.error(
				error instanceof Error ? error.message : t("errors.signOutFailed")
			);
		} finally {
			setIsSigningOut(false);
		}
	};

	const isBusy = isCreatingOrganization || isSigningOut;

	return (
		<div className="bg-muted/20 text-foreground flex min-h-screen flex-col">
			<OnboardingHeader
				handleSignOut={handleSignOut}
				isBusy={isBusy}
				t={t}
				userEmail={userEmail}
			/>

			<main
				className="mx-auto flex w-full max-w-lg flex-1 flex-col justify-center px-4 py-12 outline-none sm:px-6"
				id="main-content"
				tabIndex={-1}
			>
				<div className="border-border/70 bg-card/85 rounded-2xl border p-6 shadow-sm backdrop-blur-xs sm:p-8">
					<div className="mb-6 flex items-start gap-3.5">
						<div className="border-border/70 bg-muted/50 text-primary flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border">
							<Building2 aria-hidden="true" className="h-5 w-5" />
						</div>
						<div className="space-y-1">
							<h1 className="text-foreground text-xl font-semibold tracking-tight">
								{t("card.title")}
							</h1>
							<p className="text-muted-foreground text-sm leading-relaxed">
								{userName
									? t("card.descriptionWithName", { name: userName })
									: t("card.description")}
							</p>
						</div>
					</div>

					<WorkspaceSetupFields
						errorId={errorId}
						errorMessage={errorMessage}
						handleNameChange={handleNameChange}
						handleSlugChange={handleSlugChange}
						handleSubmit={handleSubmit}
						isBusy={isBusy}
						isCreatingOrganization={isCreatingOrganization}
						name={name}
						nameId={nameId}
						normalizedPreviewSlug={normalizedPreviewSlug}
						slug={slug}
						slugId={slugId}
						t={t}
					/>
				</div>

				<p className="text-muted-foreground mt-5 text-center text-xs leading-relaxed">
					{t("footer.inviteHint")}
				</p>
			</main>
		</div>
	);
}
