"use client";

import { NOTIFICATION_CHANNELS } from "@workspace/shared/queues";
import {
	AlertTriangle,
	Bell,
	Building2,
	CreditCard,
	ShieldCheck,
	Users,
} from "lucide-react";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { SettingsMenu } from "@/components/settings-nav";
import { useSession } from "@/lib/auth-client";
import { useNotificationPreferences } from "@/lib/notification-hooks";
import {
	useCurrentOrganization,
	useOrganizationRoles,
	useWorkspaceWallet,
} from "@/lib/organization-hooks";

const groups = [
	{
		key: "workspace",
		rows: [
			{ key: "general", icon: Building2 },
			{ key: "members", icon: Users },
			{ key: "roles", icon: ShieldCheck },
		],
	},
	{
		key: "preferences",
		rows: [
			{ key: "notifications", icon: Bell },
			{ key: "billing", icon: CreditCard },
		],
	},
	{ key: "danger", rows: [{ key: "advanced", icon: AlertTriangle }] },
] as const;

function NotificationSummary() {
	const t = useTranslations("WorkspaceSettings");
	const { preferences, isError } = useNotificationPreferences();
	if (isError || !preferences.length) {
		return t("overview.fallback.notifications");
	}
	const channels = NOTIFICATION_CHANNELS.filter((channel) =>
		preferences.some((pref) => pref.channel === channel && pref.enabled)
	);
	return channels.length
		? channels
				.map((channel) => t(`notifications.channels.${channel}`))
				.join(" · ")
		: t("overview.muted");
}

function RoleSummary({ orgId }: { orgId?: string }) {
	const t = useTranslations("WorkspaceSettings.overview");
	const { data: roles } = useOrganizationRoles(orgId);
	if (!roles?.length) {
		return t("fallback.roles");
	}
	const system = roles.filter((role) => role.isSystem).length;
	const custom = roles.length - system;
	return [
		t("systemRoles", { count: system }),
		custom && t("customRoles", { count: custom }),
	]
		.filter(Boolean)
		.join(" · ");
}

function BalanceSummary({ orgId }: { orgId?: string }) {
	const t = useTranslations("WorkspaceSettings.overview");
	const session = useSession();
	const wallet = useWorkspaceWallet({
		activeOrgId: orgId,
		userId: session.data?.user.id,
	});
	const count = wallet.data?.balance;
	return count === undefined ? t("fallback.billing") : t("credits", { count });
}

export function WorkspaceSettingsMenu() {
	const path = usePathname();
	const label = useTranslations("Shell.settingsNav.workspace");
	const t = useTranslations("WorkspaceSettings.overview");
	const {
		activeOrgId,
		fullOrg: org,
		hasPermission,
		isLoading,
	} = useCurrentOrganization();

	if (isLoading) {
		return (
			<div
				aria-busy="true"
				className="bg-muted h-11 rounded-lg motion-safe:animate-pulse xl:h-96"
			/>
		);
	}
	const section = path.split("/")[3] || "general";
	const pending = org?.invitations.filter(
		(invite) => invite.status === "pending"
	).length;
	const summaries = {
		general: null,
		members: org
			? [
					t("members", { count: org.members.length }),
					pending && t("pending", { count: pending }),
				]
					.filter(Boolean)
					.join(" · ")
			: t("fallback.members"),
		roles: <RoleSummary orgId={activeOrgId} />,
		notifications: <NotificationSummary />,
		billing: <BalanceSummary orgId={activeOrgId} />,
		advanced: null,
	};

	const menuGroups = groups.map((group) => ({
		key: group.key,
		items: group.rows
			.filter((row) => row.key !== "billing" || hasPermission("billing:read"))
			.map(({ key, icon }) => ({
				href: `/settings/workspace/${key}`,
				icon,
				label: label(key),
				active: key === section,
				danger: key === "advanced",
				summary: summaries[key],
			})),
	}));
	return (
		<SettingsMenu groups={menuGroups} label={t("title")} scope="workspace" />
	);
}
