"use client";

import { useQuery } from "@tanstack/react-query";
import { NotificationCenter } from "@workspace/ui/components/notification-center";
import {
	type OrganizationItem,
	OrganizationSwitcher,
} from "@workspace/ui/components/organization-switcher";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { AppHeader } from "@/components/app-header";
import { ThemeToggle } from "@/components/theme-toggle";
import {
	type AccountMenuUser,
	UserAccountMenu,
} from "@/components/user-account-menu";
import { getLocaleDirection } from "@/i18n/locales";
import { authClient } from "@/lib/auth-client";
import type { ServerOrganization } from "@/lib/auth-server";
import { useOrganizationMutations } from "@/lib/organization-hooks";

interface DashboardHeaderProps {
	initialActiveOrgId?: string | null;
	initialOrganizations?: ServerOrganization[];
	initialUser?: AccountMenuUser | null;
}

export function DashboardHeader({
	initialActiveOrgId = null,
	initialOrganizations = [],
	initialUser = null,
}: DashboardHeaderProps) {
	const router = useRouter();
	const locale = useLocale();
	const tNotifications = useTranslations("Shell.notifications");
	const tOrgSwitcher = useTranslations("Shell.organizationSwitcher");
	const dir = getLocaleDirection(locale);
	const session = authClient.useSession();
	const activeOrg = authClient.useActiveOrganization();
	const listOrgs = authClient.useListOrganizations();
	const { createOrganization, setActiveOrganization } =
		useOrganizationMutations({
			showToasts: false,
		});

	const resolvedUser = session.data?.user ?? initialUser;
	const resolvedOrganizations = listOrgs.isPending
		? initialOrganizations
		: (listOrgs.data ?? []);
	const resolvedActiveOrgId = activeOrg.data?.id ?? initialActiveOrgId;

	const activeRoleQuery = useQuery<string | null>({
		enabled: Boolean(resolvedActiveOrgId && resolvedUser),
		queryFn: async () => {
			const res = await authClient.organization.getActiveMemberRole();
			if (res.error) {
				return null;
			}
			return (res.data as { role?: string } | null)?.role ?? null;
		},
		queryKey: [
			"organizations",
			"active-member-role",
			resolvedActiveOrgId ?? "none",
		],
		staleTime: 30_000,
	});
	const currentUserRole = activeRoleQuery.data ?? null;

	const orgItems: OrganizationItem[] = resolvedOrganizations.map((org) => ({
		id: org.id,
		logo: org.logo,
		name: org.name,
		slug: org.slug,
	}));

	const handleSelectOrg = async (orgId: string) => {
		await setActiveOrganization({ organizationId: orgId });
		router.refresh();
	};

	const handleCreateOrg = async (name: string, slug: string) => {
		await createOrganization({ name, slug });
		router.refresh();
	};

	const notificationLabels = {
		allCaughtUp: tNotifications("allCaughtUp"),
		categories: {
			billing: tNotifications("categories.billing"),
			project: tNotifications("categories.project"),
			security: tNotifications("categories.security"),
			system: tNotifications("categories.system"),
			team: tNotifications("categories.team"),
		},
		empty: tNotifications("empty"),
		loadError: tNotifications("loadError"),
		loading: tNotifications("loading"),
		markAllRead: tNotifications("markAllRead"),
		markAllReadError: tNotifications("markAllReadError"),
		markAsRead: tNotifications("markAsRead"),
		markReadError: tNotifications("markReadError"),
		openNotifications: tNotifications("openNotifications"),
		retry: tNotifications("retry"),
		title: tNotifications("title"),
		viewDetails: tNotifications("viewDetails"),
		viewSettings: tNotifications("viewSettings"),
	};

	const orgSwitcherLabels = {
		cancel: tOrgSwitcher("cancel"),
		close: tOrgSwitcher("close"),
		createButton: tOrgSwitcher("createButton"),
		createError: tOrgSwitcher("createError"),
		createNewWorkspace: tOrgSwitcher("createNewWorkspace"),
		createSuccess: tOrgSwitcher("createSuccess"),
		creating: tOrgSwitcher("creating"),
		dialogDescription: tOrgSwitcher("dialogDescription"),
		dialogTitle: tOrgSwitcher("dialogTitle"),
		invalidSlug: tOrgSwitcher("invalidSlug"),
		nameLabel: tOrgSwitcher("nameLabel"),
		namePlaceholder: tOrgSwitcher("namePlaceholder"),
		nameRequired: tOrgSwitcher("nameRequired"),
		noWorkspaces: tOrgSwitcher("noWorkspaces"),
		selectOrganization: tOrgSwitcher("selectOrganization"),
		selectWorkspace: tOrgSwitcher("selectWorkspace"),
		slugLabel: tOrgSwitcher("slugLabel"),
		slugPlaceholder: tOrgSwitcher("slugPlaceholder"),
		switchError: tOrgSwitcher("switchError"),
		workspaces: tOrgSwitcher("workspaces"),
	};

	return (
		<AppHeader
			actions={
				<>
					<ThemeToggle />
					<NotificationCenter
						apiUrl=""
						dir={dir}
						enabled={Boolean(resolvedUser)}
						labels={notificationLabels}
						onNavigate={(path) => router.push(path)}
					/>
					<OrganizationSwitcher
						activeOrgId={resolvedActiveOrgId}
						dir={dir}
						labels={orgSwitcherLabels}
						onCreateOrg={handleCreateOrg}
						onSelectOrg={handleSelectOrg}
						organizations={orgItems}
					/>
					<UserAccountMenu
						redirectAfterSignOut="/"
						role={currentUserRole}
						user={resolvedUser}
					/>
				</>
			}
			brandHref="/dashboard"
		/>
	);
}
