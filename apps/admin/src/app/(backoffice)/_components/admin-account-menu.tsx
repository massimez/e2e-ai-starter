"use client";

import { DropdownMenuItem } from "@workspace/ui/components/dropdown-menu";
import {
	AccountMenu,
	type AccountMenuUser,
} from "@workspace/web-core/components/account-menu";
import { ShieldCheck } from "lucide-react";
import Link from "next/link";
import { toast } from "sonner";
import { signOut } from "@/lib/auth-client";

interface AdminAccountMenuProps {
	user: AccountMenuUser;
}

export function AdminAccountMenu({ user }: AdminAccountMenuProps) {
	return (
		<AccountMenu
			dir="ltr"
			labels={{
				avatarAlt: "Operator avatar",
				defaultUserName: "Platform Admin",
				signOut: "Sign Out",
				signOutError: "Failed to sign out",
				triggerLabel: "Operator account menu",
			}}
			onSignOut={() => signOut()}
			onSignOutError={(message) => toast.error(message)}
			redirectAfterSignOut="/sign-in"
			roleLabel="Platform Admin"
			user={user}
		>
			<DropdownMenuItem asChild>
				<Link
					className="flex cursor-pointer items-center gap-2.5 rounded-lg p-2 text-sm"
					href="/security"
				>
					<ShieldCheck
						aria-hidden="true"
						className="text-muted-foreground h-4 w-4"
					/>
					Account Security
				</Link>
			</DropdownMenuItem>
		</AccountMenu>
	);
}
