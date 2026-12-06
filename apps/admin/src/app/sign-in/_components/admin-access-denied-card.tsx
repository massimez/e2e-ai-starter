"use client";

import { useQueryClient } from "@tanstack/react-query";
import { Badge } from "@workspace/ui/components/badge";
import { Button } from "@workspace/ui/components/button";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
} from "@workspace/ui/components/card";
import { LogOut, ShieldAlert } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { signOut } from "@/lib/auth-client";

export function AdminAccessDeniedCard({
	email,
	isBanned,
}: {
	email: string;
	isBanned: boolean;
}) {
	const router = useRouter();
	const queryClient = useQueryClient();
	const [isSigningOut, setIsSigningOut] = useState(false);

	const handleSignOut = async () => {
		setIsSigningOut(true);
		try {
			const result = await signOut();
			if (result.error) {
				toast.error(result.error.message || "Failed to sign out");
				return;
			}
			queryClient.clear();
			router.replace("/sign-in");
			router.refresh();
		} catch (error) {
			toast.error(
				error instanceof Error ? error.message : "Failed to sign out"
			);
		} finally {
			setIsSigningOut(false);
		}
	};

	return (
		<Card>
			<CardHeader className="space-y-2">
				<Badge
					className="w-fit gap-1 font-mono text-[11px]"
					variant="destructive"
				>
					<ShieldAlert aria-hidden="true" className="size-3" />
					Access Denied
				</Badge>
				<h1 className="leading-none font-semibold">
					Platform administrator access required
				</h1>
				<CardDescription>
					{isBanned
						? `The account ${email} is currently suspended and cannot access the platform backoffice.`
						: `You are signed in as ${email}, which does not have platform administrator permissions.`}
				</CardDescription>
			</CardHeader>
			<CardContent>
				<Button
					className="w-full"
					disabled={isSigningOut}
					onClick={() => void handleSignOut()}
					type="button"
					variant="outline"
				>
					<LogOut aria-hidden="true" className="mr-2 size-4" />
					{isSigningOut ? "Signing out..." : "Sign out and switch account"}
				</Button>
			</CardContent>
		</Card>
	);
}
