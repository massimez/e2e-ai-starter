"use client";

import { parseMemberRoles } from "@workspace/shared/permissions";
import { Button } from "@workspace/ui/components/button";
import { DeleteConfirmationDialog } from "@workspace/ui/components/delete-confirmation-dialog";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@workspace/ui/components/dialog";
import { Label } from "@workspace/ui/components/label";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@workspace/ui/components/select";
import {
	SettingsPage,
	SettingsSection,
	SettingsSectionContent,
} from "@workspace/ui/components/settings-shell";
import { AlertCircle, Crown, KeyRound, Loader2, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useId, useState } from "react";
import { getLocaleDirection } from "@/i18n/locales";
import {
	useCurrentOrganization,
	useDeleteOrganizationMutation,
	useTransferOwnershipMutation,
} from "@/lib/organization-hooks";

function OwnershipTransferDialog({
	eligibleTransferMembers,
	handleTransferOwnership,
	isTransferOpen,
	isTransferringOwnership,
	locale,
	orgName,
	selectNewOwnerId,
	selectedTransferUserId,
	setIsTransferOpen,
	setSelectedTransferUserId,
	t,
	tCommon,
}: {
	eligibleTransferMembers: NonNullable<
		ReturnType<typeof useCurrentOrganization>["fullOrg"]
	>["members"];
	handleTransferOwnership: (e: React.FormEvent) => Promise<void>;
	isTransferOpen: boolean;
	isTransferringOwnership: boolean;
	locale: "en" | "fr" | "ar";
	orgName: string;
	selectNewOwnerId: string;
	selectedTransferUserId: string;
	setIsTransferOpen: React.Dispatch<React.SetStateAction<boolean>>;
	setSelectedTransferUserId: React.Dispatch<React.SetStateAction<string>>;
	t: ReturnType<typeof useTranslations<"WorkspaceSettings.advanced">>;
	tCommon: ReturnType<typeof useTranslations<"WorkspaceSettings.common">>;
}) {
	return (
		<Dialog
			onOpenChange={(open) => {
				setIsTransferOpen(open);
				if (!open) {
					setSelectedTransferUserId("");
				}
			}}
			open={isTransferOpen}
		>
			<DialogContent className="sm:max-w-md" closeLabel={tCommon("close")}>
				<DialogHeader>
					<DialogTitle className="flex items-center gap-2 text-lg font-bold">
						<KeyRound className="h-5 w-5 text-amber-500" />
						{t("transferDialog.title")}
					</DialogTitle>
					<DialogDescription className="text-xs leading-relaxed">
						{t.rich("transferDialog.description", {
							name: orgName,
							workspace: (chunks) => (
								<bdi className="text-foreground font-semibold">{chunks}</bdi>
							),
						})}
					</DialogDescription>
				</DialogHeader>

				<form className="space-y-4 py-2" onSubmit={handleTransferOwnership}>
					<div className="space-y-1.5">
						<Label className="text-xs font-medium" htmlFor={selectNewOwnerId}>
							{t("transferDialog.selectLabel")}
						</Label>
						<Select
							dir={getLocaleDirection(locale)}
							onValueChange={setSelectedTransferUserId}
							value={selectedTransferUserId}
						>
							<SelectTrigger id={selectNewOwnerId}>
								<SelectValue
									placeholder={t("transferDialog.selectPlaceholder")}
								/>
							</SelectTrigger>
							<SelectContent>
								{eligibleTransferMembers.map((m) => (
									<SelectItem key={m.id} value={m.userId}>
										{m.user.name} ({m.user.email})
									</SelectItem>
								))}
							</SelectContent>
						</Select>
					</div>

					<div className="rounded-xl border border-amber-500/20 bg-amber-500/5 p-3.5 text-xs text-amber-700 dark:text-amber-400">
						{t.rich("transferDialog.warning", {
							strong: (chunks) => <strong>{chunks}</strong>,
						})}
					</div>

					<DialogFooter className="pt-2">
						<Button
							disabled={isTransferringOwnership}
							onClick={() => {
								setIsTransferOpen(false);
								setSelectedTransferUserId("");
							}}
							size="sm"
							type="button"
							variant="ghost"
						>
							{tCommon("cancel")}
						</Button>
						<Button
							disabled={!selectedTransferUserId || isTransferringOwnership}
							size="sm"
							type="submit"
							variant="primary"
						>
							{isTransferringOwnership ? (
								<>
									<Loader2 className="me-2 h-4 w-4 animate-spin" />
									{t("transferDialog.transferring")}
								</>
							) : (
								t("transferDialog.confirm")
							)}
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}

export default function AdvancedSettingsPage() {
	const t = useTranslations("WorkspaceSettings.advanced");
	const tCommon = useTranslations("WorkspaceSettings.common");
	const locale = useLocale();
	const router = useRouter();
	const selectNewOwnerId = useId();
	const { fullOrg, activeOrgId, isOwner, canDeleteWorkspace, session } =
		useCurrentOrganization();
	const tOrgToasts = useTranslations(
		"WorkspaceSettings.hookToasts.organization"
	);
	const mutationOptions = {
		messages: {
			deleteOrgError: tOrgToasts("deleteOrgError"),
			deleteOrgSuccess: tOrgToasts("deleteOrgSuccess"),
			transferOwnershipError: tOrgToasts("transferOwnershipError"),
			transferOwnershipSuccess: tOrgToasts("transferOwnershipSuccess"),
		},
		onSuccessNavigate: (path: string) => router.push(path),
	};
	const deleteOrgMutation = useDeleteOrganizationMutation(mutationOptions);
	const transferOwnershipMutation =
		useTransferOwnershipMutation(mutationOptions);
	const deleteOrganization = deleteOrgMutation.mutateAsync;
	const transferOwnership = transferOwnershipMutation.mutateAsync;
	const isTransferringOwnership = transferOwnershipMutation.isPending;
	const isSubmitting = deleteOrgMutation.isPending || isTransferringOwnership;

	const [isTransferOpen, setIsTransferOpen] = useState(false);
	const [selectedTransferUserId, setSelectedTransferUserId] = useState("");

	const orgName = fullOrg?.name || t("fallbackWorkspaceName");
	const orgSlug = fullOrg?.slug ?? "";
	const members = fullOrg?.members ?? [];

	// Eligible members for transfer: active administrators other than the current owner
	const eligibleTransferMembers = members.filter(
		(m) =>
			m.userId !== session?.user.id &&
			parseMemberRoles(m.role).includes("admin")
	);

	const handleTransferOwnership = async (e: React.FormEvent) => {
		e.preventDefault();
		if (!(activeOrgId && selectedTransferUserId)) {
			return;
		}

		try {
			await transferOwnership({
				newOwnerUserId: selectedTransferUserId,
				organizationId: activeOrgId,
			});
			setIsTransferOpen(false);
			setSelectedTransferUserId("");
		} catch {
			// Error toast handled by useOrganizationMutations
		}
	};

	const handleDeleteConfirm = async () => {
		if (!activeOrgId) {
			return;
		}
		await deleteOrganization({ organizationId: activeOrgId });
	};

	return (
		<SettingsPage description={t("description")} title={t("title")}>
			{/* Ownership Transfer Section */}
			<SettingsSection>
				<SettingsSectionContent className="space-y-4">
					<div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
						<div className="space-y-1">
							<p className="text-foreground text-sm font-semibold">
								{t("transfer.title")}
							</p>
							<p className="text-muted-foreground max-w-xl text-xs leading-relaxed">
								{t("transfer.description")}
							</p>
						</div>

						<Button
							className="shrink-0 gap-2 shadow-xs"
							disabled={!isOwner || eligibleTransferMembers.length === 0}
							onClick={() => setIsTransferOpen(true)}
							variant="outline"
						>
							<Crown className="h-4 w-4 text-amber-500" />
							{t("transfer.button")}
						</Button>
					</div>

					{isOwner && eligibleTransferMembers.length === 0 ? (
						<div className="border-muted bg-muted/20 text-muted-foreground flex items-center gap-2 rounded-xl border p-3 text-xs">
							<AlertCircle className="text-muted-foreground h-4 w-4 shrink-0" />
							<span>{t("transfer.noEligibleAdmins")}</span>
						</div>
					) : null}
				</SettingsSectionContent>
			</SettingsSection>

			{/* Delete Workspace Section */}
			<SettingsSection className="border-destructive/30 bg-destructive/5">
				<SettingsSectionContent className="space-y-4">
					<div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
						<div className="space-y-1">
							<p className="text-destructive text-sm font-bold">
								{t("delete.title")}
							</p>
							<p className="text-muted-foreground max-w-xl text-xs leading-relaxed">
								{t("delete.description")}
							</p>
						</div>

						<DeleteConfirmationDialog
							cancelLabel={tCommon("cancel")}
							confirmationKeyword={orgSlug}
							confirmationPrompt={t.rich("delete.confirmPrompt", {
								keyword: (chunks) => (
									<bdi className="text-foreground font-semibold" dir="ltr">
										{chunks}
									</bdi>
								),
								slug: orgSlug,
							})}
							confirmLabel={t("delete.button")}
							description={t("delete.dialogDescription", {
								name: orgName,
								slug: orgSlug,
							})}
							disabled={!(canDeleteWorkspace && orgSlug) || isSubmitting}
							onConfirm={handleDeleteConfirm}
							processingLabel={tCommon("processing")}
							title={t("delete.dialogTitle")}
						>
							<Button
								className="bg-destructive text-destructive-foreground hover:bg-destructive/90 shrink-0 gap-2 shadow-xs"
								disabled={!(canDeleteWorkspace && orgSlug) || isSubmitting}
								variant="destructive"
							>
								<Trash2 className="h-4 w-4" />
								{t("delete.button")}
							</Button>
						</DeleteConfirmationDialog>
					</div>
				</SettingsSectionContent>
			</SettingsSection>

			{/* Transfer Ownership Modal Dialog */}
			<OwnershipTransferDialog
				eligibleTransferMembers={eligibleTransferMembers}
				handleTransferOwnership={handleTransferOwnership}
				isTransferOpen={isTransferOpen}
				isTransferringOwnership={isTransferringOwnership}
				locale={locale}
				orgName={orgName}
				selectedTransferUserId={selectedTransferUserId}
				selectNewOwnerId={selectNewOwnerId}
				setIsTransferOpen={setIsTransferOpen}
				setSelectedTransferUserId={setSelectedTransferUserId}
				t={t}
				tCommon={tCommon}
			/>
		</SettingsPage>
	);
}
