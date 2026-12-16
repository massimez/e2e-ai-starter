"use client";

import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@workspace/ui/components/button";
import { ConfirmationDialog } from "@workspace/ui/components/confirmation-dialog";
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
		<section className="mt-10 flex flex-col gap-4 border-t pt-6 @2xl:flex-row @2xl:items-center @2xl:justify-between">
			<div className="max-w-xl space-y-1">
				<h2 className="font-semibold">{t("title")}</h2>
				<p className="text-sm">{t("description")}</p>
				<p className="text-muted-foreground text-sm">{t("warning")}</p>
			</div>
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
				<Button
					className="border-destructive/30 text-destructive hover:bg-destructive/5 hover:text-destructive shrink-0"
					size="lg"
					type="button"
					variant="outline"
				>
					{t("button")}
				</Button>
			</ConfirmationDialog>
		</section>
	);
}
