import { SettingsPage } from "@workspace/ui/components/settings-shell";
import { getServerSession } from "@workspace/web-core/auth-server";
import { ActiveSessionsSection } from "./_components/active-sessions-section";
import { PasswordSection } from "./_components/password-section";
import { TwoFactorSection } from "./_components/two-factor-section";

export default async function AdminSecurityPage() {
	const session = await getServerSession();

	return (
		<SettingsPage
			description="Manage your operator password, two-factor authentication, and active sessions."
			title="Account Security"
		>
			<PasswordSection />
			<TwoFactorSection
				initialTwoFactorEnabled={Boolean(session?.user.twoFactorEnabled)}
			/>
			<ActiveSessionsSection initialCurrentSessionId={session?.session.id} />
		</SettingsPage>
	);
}
