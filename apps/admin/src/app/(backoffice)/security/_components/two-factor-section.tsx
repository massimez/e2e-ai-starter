"use client";

import { TwoFactorSettingsSection } from "@workspace/web-core/components/two-factor-settings";
import { toast } from "sonner";
import { authClient, useSession } from "@/lib/auth-client";

const ADMIN_TWO_FACTOR_LABELS = {
	description:
		"Protect your platform administrator account with an authenticator app code (TOTP).",
} as const;

export function TwoFactorSection({
	initialTwoFactorEnabled,
}: {
	initialTwoFactorEnabled?: boolean;
}) {
	return (
		<TwoFactorSettingsSection
			authClient={authClient}
			initialTwoFactorEnabled={initialTwoFactorEnabled}
			labels={ADMIN_TWO_FACTOR_LABELS}
			toast={toast}
			useSession={useSession}
		/>
	);
}
