"use client";

import {
	NOTIFICATION_CATEGORIES,
	NOTIFICATION_CHANNELS,
	type NotificationCategory,
	type NotificationChannel,
} from "@workspace/shared/queues";
import { Switch } from "@workspace/ui/components/switch";
import {
	AlertCircle,
	type Bell,
	Loader2,
	Mail,
	Monitor,
	Smartphone,
} from "lucide-react";
import { useTranslations } from "next-intl";
import type { NotificationPreferenceRecord } from "@/lib/notification-hooks";

const CHANNEL_ICONS: Record<NotificationChannel, typeof Bell> = {
	email: Mail,
	in_app: Monitor,
	push: Smartphone,
};

function getPreferenceEnabled(
	preferences: NotificationPreferenceRecord[],
	category: NotificationCategory,
	channel: NotificationChannel
): boolean {
	const match = preferences.find(
		(pref) => pref.category === category && pref.channel === channel
	);
	return match?.enabled ?? false;
}

export function PreferenceMatrixContent({
	error,
	isError,
	isLoading,
	onToggle,
	pendingKeys,
	preferences,
}: {
	error: unknown;
	isError: boolean;
	isLoading: boolean;
	onToggle: (
		category: NotificationCategory,
		channel: NotificationChannel,
		nextEnabled: boolean
	) => void;
	pendingKeys: ReadonlySet<string>;
	preferences: NotificationPreferenceRecord[];
}) {
	const t = useTranslations("WorkspaceSettings.notifications");

	if (isLoading) {
		return (
			<div className="flex h-40 items-center justify-center">
				<Loader2 className="text-primary h-6 w-6 animate-spin" />
			</div>
		);
	}

	if (isError) {
		return (
			<div className="border-destructive/30 bg-destructive/5 text-destructive flex items-center gap-2.5 rounded-xl border p-4 text-xs">
				<AlertCircle className="h-4 w-4 shrink-0" />
				<span>
					{error instanceof Error ? error.message : t("preferences.loadError")}
				</span>
			</div>
		);
	}

	return (
		<div className="border-border/60 overflow-x-auto rounded-2xl border">
			<table className="w-full text-start text-sm">
				<thead>
					<tr className="border-border/60 bg-muted/20 border-b">
						<th className="px-6 py-3.5 text-xs font-semibold">
							{t("preferences.categoryHeader")}
						</th>
						{NOTIFICATION_CHANNELS.map((channel) => {
							const Icon = CHANNEL_ICONS[channel];
							return (
								<th
									className="px-4 py-3.5 text-center text-xs font-semibold"
									key={channel}
								>
									<span className="inline-flex items-center gap-1.5">
										<Icon className="text-muted-foreground h-3.5 w-3.5" />
										{t(`channels.${channel}`)}
									</span>
								</th>
							);
						})}
					</tr>
				</thead>
				<tbody className="divide-border/50 divide-y">
					{NOTIFICATION_CATEGORIES.map((category) => {
						const categoryLabel = t(`categories.${category}.label`);
						const categoryDescription = t(`categories.${category}.description`);
						return (
							<tr
								className="hover:bg-muted/10 transition-colors"
								key={category}
							>
								<td className="px-6 py-4">
									<p className="text-foreground font-medium">{categoryLabel}</p>
									<p className="text-muted-foreground text-xs">
										{categoryDescription}
									</p>
								</td>
								{NOTIFICATION_CHANNELS.map((channel) => {
									const enabled = getPreferenceEnabled(
										preferences,
										category,
										channel
									);
									const cellKey = `${category}:${channel}`;
									const isCellPending = pendingKeys.has(cellKey);
									const channelLabel = t(`channels.${channel}`);
									return (
										<td className="px-4 py-4 text-center" key={channel}>
											<div className="flex justify-center">
												<Switch
													aria-label={t("preferences.toggleAriaLabel", {
														category: categoryLabel,
														channel: channelLabel,
													})}
													checked={enabled}
													disabled={isCellPending}
													onCheckedChange={(checked) =>
														onToggle(category, channel, checked)
													}
												/>
											</div>
										</td>
									);
								})}
							</tr>
						);
					})}
				</tbody>
			</table>
		</div>
	);
}
