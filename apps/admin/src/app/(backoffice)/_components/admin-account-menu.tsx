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
import { LogOut, ShieldCheck, User } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { signOut } from "@/lib/auth-client";

interface AdminAccountMenuProps {
	user: {
		email?: string | null;
		image?: string | null;
		name?: string | null;
	};
}

export function AdminAccountMenu({ user }: AdminAccountMenuProps) {
	const queryClient = useQueryClient();
	const router = useRouter();

	const handleSignOut = async () => {
		try {
			const res = await signOut();
			if (res.error) {
				toast.error(res.error.message || "Failed to sign out");
				return;
			}
			queryClient.clear();
			router.push("/sign-in");
			router.refresh();
		} catch (error) {
			toast.error(
				error instanceof Error ? error.message : "Failed to sign out"
			);
		}
	};

	return (
		<DropdownMenu dir="ltr">
			<DropdownMenuTrigger asChild>
				<button
					aria-label="Operator account menu"
					className="group border-border/60 bg-muted/40 hover:border-primary/40 focus-visible:ring-ring relative flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border p-0 shadow-xs transition-transform duration-200 hover:scale-105 focus-visible:ring-2 focus-visible:outline-hidden"
					type="button"
				>
					<Avatar className="h-full w-full">
						{user.image ? (
							<AvatarImage
								alt={user.name || "Operator avatar"}
								src={user.image}
							/>
						) : null}
						<AvatarFallback className="from-primary/15 to-primary/5 text-primary bg-linear-to-br text-xs font-bold">
							{user.name ? (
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
							{user.name || "Platform Admin"}
						</div>
						<Badge
							className="bg-primary/10 text-primary shrink-0 text-[10px]"
							variant="outline"
						>
							Platform Admin
						</Badge>
					</div>
					{user.email ? (
						<div className="text-muted-foreground truncate text-xs font-normal">
							{user.email}
						</div>
					) : null}
				</DropdownMenuLabel>
				<DropdownMenuSeparator />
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
				<DropdownMenuSeparator />
				<DropdownMenuItem
					className="text-destructive focus:bg-destructive/10 focus:text-destructive flex cursor-pointer items-center gap-2.5 rounded-lg p-2 text-sm"
					onClick={() => void handleSignOut()}
				>
					<LogOut aria-hidden="true" className="h-4 w-4" />
					Sign Out
				</DropdownMenuItem>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
