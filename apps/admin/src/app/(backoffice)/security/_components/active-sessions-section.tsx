"use client";

import { ActiveSessionsSettingsSection } from "@workspace/web-core/components/active-sessions-settings";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { authClient, useSession } from "@/lib/auth-client";

const ADMIN_SESSION_LABELS = {
	description: "Devices currently signed in to your operator account.",
} as const;

export function ActiveSessionsSection({
	initialCurrentSessionId,
}: {
	initialCurrentSessionId?: string;
}) {
	const router = useRouter();

	return (
		<ActiveSessionsSettingsSection
			authClient={authClient}
			initialCurrentSessionId={initialCurrentSessionId}
			labels={ADMIN_SESSION_LABELS}
			locale="en"
			onReauthRequired={() => {
				router.replace("/sign-in?reauth=1&callbackUrl=%2Fsecurity");
			}}
			toast={toast}
			useSession={useSession}
		/>
	);
}
