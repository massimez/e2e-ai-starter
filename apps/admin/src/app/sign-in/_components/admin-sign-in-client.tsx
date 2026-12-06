"use client";

import { useQueryClient } from "@tanstack/react-query";
import { AuthFlow } from "@workspace/ui/components/auth/auth-flow";
import { Badge } from "@workspace/ui/components/badge";
import { Card, CardContent } from "@workspace/ui/components/card";
import { ShieldAlert } from "lucide-react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { authClient } from "@/lib/auth-client";
import { publicAdminEnv } from "@/public-env";

const ADMIN_AUTH_TRANSLATIONS = {
	notifications: {
		signed_in: "Signed in. Verifying administrator access...",
	},
	signIn: {
		email_or:
			"Restricted to platform administrators. Use your operator email and password.",
		title: "Administrator Sign In",
	},
} as const;

export function AdminSignInClient({
	callbackUrl,
	nonce,
}: {
	callbackUrl: string;
	nonce?: string;
}) {
	const router = useRouter();
	const queryClient = useQueryClient();

	const finishSignIn = () => {
		queryClient.clear();
		router.replace(callbackUrl);
		router.refresh();
	};

	return (
		<Card>
			<CardContent className="space-y-5 p-6 sm:p-8">
				<div className="flex flex-col items-center gap-1.5 text-center">
					<Badge
						className="w-fit gap-1 font-mono text-[11px]"
						variant="warning"
					>
						<ShieldAlert aria-hidden="true" className="size-3" />
						Platform Backoffice
					</Badge>
					<p className="text-muted-foreground text-xs">
						Restricted to platform administrators.
					</p>
				</div>

				<AuthFlow
					allowSignUp={false}
					authClient={authClient}
					cspNonce={nonce}
					googleAuthEnabled={false}
					locale="en"
					onSignInSuccess={finishSignIn}
					toast={toast}
					translations={ADMIN_AUTH_TRANSLATIONS}
					turnstileSiteKey={publicAdminEnv.turnstileSiteKey || undefined}
				/>
			</CardContent>
		</Card>
	);
}
