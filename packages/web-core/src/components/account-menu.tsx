"use client";

import { useQueryClient } from "@tanstack/react-query";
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
import { LogOut, User } from "lucide-react";
import { useRouter } from "next/navigation";
import { type ReactNode, useState } from "react";

export interface AccountMenuUser {
	email?: string | null;
	image?: string | null;
	name?: string | null;
}

export interface AccountMenuLabels {
	avatarAlt: string;
	defaultUserName: string;
	signOut: string;
	signOutError: string;
	triggerLabel: string;
}

interface AccountMenuProps {
	children: ReactNode;
	dir?: "ltr" | "rtl";
	labels: AccountMenuLabels;
	onSignOut: () => Promise<{ error?: { message?: string } | null }>;
	onSignOutError: (message: string) => void;
	redirectAfterSignOut?: string;
	roleBadgeClassName?: string;
	roleLabel?: string | null;
	user?: AccountMenuUser | null;
}

export function AccountMenu({
	children,
	dir = "ltr",
	labels,
	onSignOut,
	onSignOutError,
	redirectAfterSignOut,
	roleBadgeClassName = "bg-primary/10 text-primary shrink-0 text-[10px]",
	roleLabel,
	user,
}: AccountMenuProps) {
	const queryClient = useQueryClient();
	const router = useRouter();
	const [isSigningOut, setIsSigningOut] = useState(false);

	const handleSignOut = async () => {
		if (isSigningOut) {
			return;
		}
		setIsSigningOut(true);
		try {
			const res = await onSignOut();
			if (res.error) {
				onSignOutError(res.error.message || labels.signOutError);
				return;
			}
			queryClient.clear();
			if (redirectAfterSignOut) {
				router.push(redirectAfterSignOut);
			}
			router.refresh();
		} catch (error) {
			onSignOutError(
				error instanceof Error ? error.message : labels.signOutError
			);
		} finally {
			setIsSigningOut(false);
		}
	};

	return (
		<DropdownMenu dir={dir}>
			<DropdownMenuTrigger asChild>
				<button
					aria-label={labels.triggerLabel}
					className="group border-border/60 bg-muted/40 hover:border-primary/40 focus-visible:ring-ring relative flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border p-0 shadow-xs transition-transform duration-200 hover:scale-105 focus-visible:ring-2 focus-visible:outline-hidden"
					type="button"
				>
					<Avatar className="h-full w-full">
						{user?.image ? (
							<AvatarImage
								alt={user.name || labels.avatarAlt}
								src={user.image}
							/>
						) : null}
						<AvatarFallback className="from-primary/15 to-primary/5 text-primary bg-linear-to-br text-xs font-bold">
							{user?.name ? (
								user.name.charAt(0).toUpperCase()
							) : (
								<User aria-hidden="true" className="h-4 w-4" />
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
							{user?.name || labels.defaultUserName}
						</div>
						{roleLabel ? (
							<Badge className={roleBadgeClassName} variant="outline">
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

				{children}

				<DropdownMenuSeparator />
				<DropdownMenuItem
					className="text-destructive focus:bg-destructive/10 focus:text-destructive flex cursor-pointer items-center gap-2.5 rounded-lg p-2 text-sm"
					disabled={isSigningOut}
					onClick={() => void handleSignOut()}
				>
					<LogOut aria-hidden="true" className="h-4 w-4 rtl:rotate-180" />
					{labels.signOut}
				</DropdownMenuItem>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
