import type { NotificationCenterLabels } from "@workspace/ui/components/notification-center";
import type { OrganizationSwitcherLabels } from "@workspace/ui/components/organization-switcher";
import type { useTranslations } from "next-intl";

export function buildNotificationCenterLabels(
	t: ReturnType<typeof useTranslations<"Shell.notifications">>
): NotificationCenterLabels {
	return {
		categories: {
			billing: t("categories.billing"),
			project: t("categories.project"),
			security: t("categories.security"),
			system: t("categories.system"),
			team: t("categories.team"),
		},
		emptyDescription: t("empty"),
		emptyTitle: t("allCaughtUp"),
		loadError: t("loadError"),
		loading: t("loading"),
		markAllAsRead: t("markAllRead"),
		markAllAsReadError: t("markAllReadError"),
		markAsReadAriaLabel: t("markAsRead"),
		markAsReadError: t("markReadError"),
		openNotificationsAriaLabel: t("openNotifications"),
		retry: t("retry"),
		title: t("title"),
		viewDetails: t("viewDetails"),
		viewSettings: t("viewSettings"),
	};
}

export function buildOrganizationSwitcherLabels(
	t: ReturnType<typeof useTranslations<"Shell.organizationSwitcher">>
): OrganizationSwitcherLabels {
	return {
		cancel: t("cancel"),
		close: t("close"),
		createDialogDescription: t("dialogDescription"),
		createDialogTitle: t("dialogTitle"),
		createError: t("createError"),
		createNewWorkspace: t("createNewWorkspace"),
		createSubmit: t("createButton"),
		createSuccess: t("createSuccess"),
		creating: t("creating"),
		emptyWorkspaces: t("noWorkspaces"),
		nameRequired: t("nameRequired"),
		selectOrganizationAriaLabel: t("selectOrganization"),
		selectWorkspace: t("selectWorkspace"),
		slugInvalid: t("invalidSlug"),
		switchError: t("switchError"),
		workspaceNameLabel: t("nameLabel"),
		workspaceNamePlaceholder: t("namePlaceholder"),
		workspaceSlugLabel: t("slugLabel"),
		workspaceSlugPlaceholder: t("slugPlaceholder"),
		workspacesHeading: t("workspaces"),
	};
}
