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
import {
	buildNotificationCenterLabels,
	buildOrganizationSwitcherLabels,
} from "@/components/shell-labels";
import { ThemeToggle } from "@/components/theme-toggle";
import {
	type AccountMenuUser,
	UserAccountMenu,
} from "@/components/user-account-menu";
import { getLocaleDirection } from "@/i18n/locales";
import { authClient } from "@/lib/auth-client";
import type { ServerOrganization } from "@/lib/auth-server";
import {
	useCreateOrgMutation,
	useSetActiveOrgMutation,
} from "@/lib/organization-hooks";

interface DashboardHeaderProps {
	initialActiveOrgId?: string | null;
	initialOrganizations?: ServerOrganization[];
	initialUser?: (AccountMenuUser & { id: string }) | null;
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
	const { mutateAsync: createOrganization } = useCreateOrgMutation({
		showToasts: false,
	});
	const { mutateAsync: setActiveOrganization } = useSetActiveOrgMutation({
		showToasts: false,
	});

	const resolvedUser = session.isPending
		? initialUser
		: (session.data?.user ?? null);
	const resolvedOrganizations = listOrgs.isPending
		? initialOrganizations
		: (listOrgs.data ?? []);
	const resolvedActiveOrgId = activeOrg.isPending
		? initialActiveOrgId
		: (activeOrg.data?.id ?? null);
	const activeUserId = session.data?.user?.id;

	const activeRoleQuery = useQuery<string | null>({
		enabled: Boolean(resolvedActiveOrgId && activeUserId),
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
			activeUserId ?? "none",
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

	const notificationLabels = buildNotificationCenterLabels(tNotifications);
	const orgSwitcherLabels = buildOrganizationSwitcherLabels(tOrgSwitcher);

	return (
		<AppHeader
			actions={
				<>
					<ThemeToggle />
					<NotificationCenter
						apiUrl=""
						dir={dir}
						enabled={Boolean(resolvedUser)}
						key={resolvedUser?.id}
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
