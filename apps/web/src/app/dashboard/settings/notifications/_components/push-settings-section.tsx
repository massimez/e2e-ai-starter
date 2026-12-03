"use client";

import { Badge } from "@workspace/ui/components/badge";
import { Button } from "@workspace/ui/components/button";
import {
	SettingsSection,
	SettingsSectionContent,
	SettingsSectionHeader,
} from "@workspace/ui/components/settings-shell";
import {
	AlertCircle,
	Bell,
	BellOff,
	CheckCircle2,
	Loader2,
} from "lucide-react";
import { useTranslations } from "next-intl";
import {
	type PushSupportState,
	usePushNotifications,
} from "@/lib/notification-hooks";

function PushStatusBadge({
	activeEndpoint,
	pushSupport,
}: {
	activeEndpoint: string | null;
	pushSupport: PushSupportState;
}) {
	const t = useTranslations("WorkspaceSettings.notifications.push.status");

	if (pushSupport !== "ready") {
		return null;
	}
	if (activeEndpoint) {
		return (
			<Badge
				className="gap-1 border-emerald-500/20 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
				variant="outline"
			>
				<CheckCircle2 className="h-3 w-3" /> {t("active")}
			</Badge>
		);
	}
	return (
		<Badge className="gap-1" variant="secondary">
			<BellOff className="h-3 w-3" /> {t("notSubscribed")}
		</Badge>
	);
}

function StatusBanner({ message }: { message: string }) {
	return (
		<div className="border-border/60 bg-muted/20 text-muted-foreground flex items-center gap-2.5 rounded-xl border p-4 text-xs">
			<AlertCircle className="h-4 w-4 shrink-0" />
			<span>{message}</span>
		</div>
	);
}

export function PushSettingsSection() {
	const t = useTranslations("WorkspaceSettings.notifications.push");
	const tHookToasts = useTranslations(
		"WorkspaceSettings.hookToasts.notifications"
	);
	const {
		activeEndpoint,
		disablePush,
		enablePush,
		isPushBusy,
		permission,
		pushSupport,
	} = usePushNotifications({
		messages: {
			disabled: tHookToasts("disabled"),
			disableFailed: tHookToasts("disableFailed"),
			enabled: tHookToasts("enabled"),
			enableFailed: tHookToasts("enableFailed"),
			incompleteSubscription: tHookToasts("incompleteSubscription"),
			permissionRequired: tHookToasts("permissionRequired"),
			vapidNotConfigured: tHookToasts("vapidNotConfigured"),
		},
	});

	return (
		<SettingsSection>
			<SettingsSectionHeader
				action={
					<PushStatusBadge
						activeEndpoint={activeEndpoint}
						pushSupport={pushSupport}
					/>
				}
				description={t("description")}
				title={t("title")}
			/>
			<SettingsSectionContent className="space-y-4">
				{pushSupport === "checking" ? (
					<div className="text-muted-foreground flex items-center gap-2 text-sm">
						<Loader2 className="h-4 w-4 animate-spin" />
						{t("checking")}
					</div>
				) : null}

				{pushSupport === "unsupported" ? (
					<StatusBanner message={t("unsupported")} />
				) : null}

				{pushSupport === "unconfigured" ? (
					<StatusBanner message={t("unconfigured")} />
				) : null}

				{pushSupport === "ready" ? (
					<div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
						<div className="space-y-1">
							<p className="text-foreground text-sm font-semibold">
								{activeEndpoint
									? t("ready.activeTitle")
									: t("ready.inactiveTitle")}
							</p>
							<p className="text-muted-foreground max-w-xl text-xs leading-relaxed">
								{permission === "denied"
									? t("ready.permissionDenied")
									: t("ready.deliveryNote")}
							</p>
						</div>

						{activeEndpoint ? (
							<Button
								disabled={isPushBusy}
								onClick={disablePush}
								size="sm"
								type="button"
								variant="outline"
							>
								{isPushBusy ? (
									<Loader2 className="me-2 h-4 w-4 animate-spin" />
								) : (
									<BellOff className="me-2 h-4 w-4" />
								)}
								{t("actions.disable")}
							</Button>
						) : (
							<Button
								disabled={isPushBusy || permission === "denied"}
								onClick={enablePush}
								size="sm"
								type="button"
								variant="primary"
							>
								{isPushBusy ? (
									<Loader2 className="me-2 h-4 w-4 animate-spin" />
								) : (
									<Bell className="me-2 h-4 w-4" />
								)}
								{t("actions.enable")}
							</Button>
						)}
					</div>
				) : null}
			</SettingsSectionContent>
		</SettingsSection>
	);
}
