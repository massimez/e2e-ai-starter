"use client";

import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@workspace/ui/components/button";
import { ConfirmationDialog } from "@workspace/ui/components/confirmation-dialog";
import {
	SettingsSection,
	SettingsSectionContent,
	SettingsSectionHeader,
} from "@workspace/ui/components/settings-shell";
import {
	ApiError,
	client,
	parseApiResponse,
} from "@workspace/web-core/api-client";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import type { AppLocale } from "@/i18n/locales";
import { buildLocalizedPath } from "@/i18n/routing";
import { authClient } from "@/lib/auth-client";

export function DeleteAccountSection() {
	const t = useTranslations("AccountSettings.profile.deleteAccount");
	const tCommon = useTranslations("AccountSettings.common");
	const locale = useLocale() as AppLocale;
	const router = useRouter();
	const queryClient = useQueryClient();

	const handleDelete = async () => {
		try {
			await parseApiResponse(
				await client.api.account.$delete({
					json: { confirmation: "DELETE" },
				})
			);
			await authClient.signOut().catch(() => undefined);
			queryClient.clear();
			toast.success(t("deleted"));
			router.replace(buildLocalizedPath(locale));
			router.refresh();
		} catch (error) {
			toast.error(error instanceof ApiError ? error.message : t("deleteError"));
			throw error;
		}
	};

	return (
		<SettingsSection className="border-destructive/30">
			<SettingsSectionHeader
				description={t("description")}
				title={t("title")}
			/>
			<SettingsSectionContent className="flex flex-wrap items-center justify-between gap-4">
				<p className="text-muted-foreground max-w-xl text-sm">{t("warning")}</p>
				<ConfirmationDialog
					cancelLabel={tCommon("cancel")}
					confirmationKeyword="DELETE"
					confirmationPrompt={t("confirmLabel")}
					confirmLabel={t("confirmButton")}
					description={t("dialogDescription")}
					onConfirm={handleDelete}
					processingLabel={t("deleting")}
					title={t("dialogTitle")}
				>
					<Button size="sm" type="button" variant="destructive">
						{t("button")}
					</Button>
				</ConfirmationDialog>
			</SettingsSectionContent>
		</SettingsSection>
	);
}
