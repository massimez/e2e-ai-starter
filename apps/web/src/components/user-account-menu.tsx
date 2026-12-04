"use client";

import { useQueryClient } from "@tanstack/react-query";
import { isPlatformAdminRole } from "@workspace/shared/permissions";
import {
	Avatar,
	AvatarFallback,
	AvatarImage,
} from "@workspace/ui/components/avatar";
import { Badge } from "@workspace/ui/components/badge";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@workspace/ui/components/dropdown-menu";
import {
	FolderOpen,
	LayoutDashboard,
	LogOut,
	Settings,
	ShieldAlert,
	Sparkles,
	User,
	UserRoundCog,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { getLocaleDirection } from "@/i18n/locales";
import { signOut } from "@/lib/auth-client";

export interface AccountMenuUser {
	email?: string | null;
	image?: string | null;
	name?: string | null;
	role?: string | null;
}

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
	const queryClient = useQueryClient();
	const router = useRouter();
	const locale = useLocale();
	const t = useTranslations("Shell");
	const isPlatformAdmin = isPlatformAdminRole(user?.role);

	let roleLabel: string | null = null;
	if (role) {
		roleLabel = isBuiltInRole(role) ? t(BUILT_IN_ROLE_KEYS[role]) : role;
	}

	const handleSignOut = async () => {
		try {
			const res = await signOut();
			if (res.error) {
				toast.error(res.error.message || t("accountMenu.signOutError"));
				return;
			}
			queryClient.clear();
			if (redirectAfterSignOut) {
				router.push(redirectAfterSignOut);
			}
			router.refresh();
		} catch (error) {
			toast.error(
				error instanceof Error ? error.message : t("accountMenu.signOutError")
			);
		}
	};

	return (
		<DropdownMenu dir={getLocaleDirection(locale)}>
			<DropdownMenuTrigger asChild>
				<button
					aria-label={t("accountMenu.triggerLabel")}
					className="group border-border/60 bg-muted/40 hover:border-primary/40 focus-visible:ring-ring relative flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border p-0 shadow-xs transition-transform duration-200 hover:scale-105 focus-visible:ring-2 focus-visible:outline-hidden"
					type="button"
				>
					<Avatar className="h-full w-full">
						{user?.image ? (
							<AvatarImage
								alt={user.name || t("accountMenu.avatarAlt")}
								src={user.image}
							/>
						) : null}
						<AvatarFallback className="from-primary/15 to-primary/5 text-primary bg-linear-to-br text-xs font-bold">
							{user?.name ? (
								user.name.charAt(0).toUpperCase()
							) : (
								<User className="h-4 w-4" />
							)}
						</AvatarFallback>
					</Avatar>
					<span className="border-background absolute inset-e-0 bottom-0 h-2.5 w-2.5 rounded-full border-2 bg-emerald-500 ring-1 ring-emerald-500/20" />
				</button>
			</DropdownMenuTrigger>
			<DropdownMenuContent
				align="end"
				className="w-60 rounded-xl p-1.5 shadow-lg backdrop-blur-md"
			>
				<DropdownMenuLabel className="p-2">
					<div className="flex items-center justify-between gap-2">
						<div className="truncate text-sm font-semibold">
							{user?.name || t("accountMenu.defaultUserName")}
						</div>
						{roleLabel ? (
							<Badge
								className="bg-primary/10 text-primary shrink-0 text-[10px] capitalize"
								variant="outline"
							>
								{roleLabel}
							</Badge>
						) : null}
					</div>
					{user?.email ? (
						<div className="text-muted-foreground truncate text-xs font-normal">
							<bdi dir="ltr">{user.email}</bdi>
						</div>
					) : null}
				</DropdownMenuLabel>
				<DropdownMenuSeparator />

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

				{isPlatformAdmin ? (
					<>
						<DropdownMenuSeparator />
						<DropdownMenuItem asChild>
							<Link
								className="flex cursor-pointer items-center gap-2.5 rounded-lg p-2 text-sm font-medium"
								href="/admin"
							>
								<ShieldAlert className="text-primary h-4 w-4" />
								{t("accountMenu.platformBackoffice")}
							</Link>
						</DropdownMenuItem>
					</>
				) : null}

				<DropdownMenuSeparator />
				<DropdownMenuItem
					className="text-destructive focus:bg-destructive/10 focus:text-destructive flex cursor-pointer items-center gap-2.5 rounded-lg p-2 text-sm"
					onClick={() => void handleSignOut()}
				>
					<LogOut className="h-4 w-4 rtl:rotate-180" />
					{t("accountMenu.signOut")}
				</DropdownMenuItem>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
