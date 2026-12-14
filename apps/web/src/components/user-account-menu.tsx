"use client";

import { DropdownMenuItem } from "@workspace/ui/components/dropdown-menu";
import {
	AccountMenu,
	type AccountMenuUser,
} from "@workspace/web-core/components/account-menu";
import {
	FolderOpen,
	LayoutDashboard,
	Settings,
	Sparkles,
	UserRoundCog,
} from "lucide-react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { getLocaleDirection } from "@/i18n/locales";
import { signOut } from "@/lib/auth-client";

export type { AccountMenuUser } from "@workspace/web-core/components/account-menu";

interface UserAccountMenuProps {
	redirectAfterSignOut?: string;
	role?: string | null;
	user?: AccountMenuUser | null;
}

const BUILT_IN_ROLE_KEYS = {
	admin: "roles.admin",
	member: "roles.member",
	owner: "roles.owner",
	viewer: "roles.viewer",
} as const;

type BuiltInRoleKey = keyof typeof BUILT_IN_ROLE_KEYS;

function isBuiltInRole(role: string): role is BuiltInRoleKey {
	return Object.hasOwn(BUILT_IN_ROLE_KEYS, role);
}

/** Shared profile dropdown rendered in both landing and dashboard headers. */
export function UserAccountMenu({
	redirectAfterSignOut,
	role,
	user,
}: UserAccountMenuProps) {
	const locale = useLocale();
	const t = useTranslations("Shell");

	let roleLabel: string | null = null;
	if (role) {
		roleLabel = isBuiltInRole(role) ? t(BUILT_IN_ROLE_KEYS[role]) : role;
	}

	return (
		<AccountMenu
			dir={getLocaleDirection(locale)}
			labels={{
				avatarAlt: t("accountMenu.avatarAlt"),
				defaultUserName: t("accountMenu.defaultUserName"),
				signOut: t("accountMenu.signOut"),
				signOutError: t("accountMenu.signOutError"),
				triggerLabel: t("accountMenu.triggerLabel"),
			}}
			onSignOut={() => signOut()}
			onSignOutError={(message) => toast.error(message)}
			redirectAfterSignOut={redirectAfterSignOut}
			roleBadgeClassName="bg-primary/10 text-primary shrink-0 text-[10px] capitalize"
			roleLabel={roleLabel}
			user={user}
		>
			<DropdownMenuItem asChild>
				<Link
					className="flex cursor-pointer items-center gap-2.5 rounded-lg p-2 text-sm"
					href="/dashboard"
				>
					<LayoutDashboard className="text-muted-foreground h-4 w-4" />
					{t("accountMenu.dashboard")}
				</Link>
			</DropdownMenuItem>
			<DropdownMenuItem asChild>
				<Link
					className="flex cursor-pointer items-center gap-2.5 rounded-lg p-2 text-sm"
					href="/dashboard/files"
				>
					<FolderOpen className="text-muted-foreground h-4 w-4" />
					{t("accountMenu.filesKnowledge")}
				</Link>
			</DropdownMenuItem>
			<DropdownMenuItem asChild>
				<Link
					className="flex cursor-pointer items-center gap-2.5 rounded-lg p-2 text-sm"
					href="/dashboard/ai"
				>
					<Sparkles className="text-muted-foreground h-4 w-4" />
					{t("accountMenu.aiAssistant")}
				</Link>
			</DropdownMenuItem>
			<DropdownMenuItem asChild>
				<Link
					className="flex cursor-pointer items-center gap-2.5 rounded-lg p-2 text-sm"
					href="/settings/workspace"
				>
					<Settings className="text-muted-foreground h-4 w-4" />
					{t("accountMenu.workspaceSettings")}
				</Link>
			</DropdownMenuItem>
			<DropdownMenuItem asChild>
				<Link
					className="flex cursor-pointer items-center gap-2.5 rounded-lg p-2 text-sm"
					href="/settings/account"
				>
					<UserRoundCog className="text-muted-foreground h-4 w-4" />
					{t("accountMenu.accountSettings")}
				</Link>
			</DropdownMenuItem>
		</AccountMenu>
	);
}
