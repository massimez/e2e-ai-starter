import { APP_CONFIG } from "@workspace/shared/config";
import { sendEmail } from "../../../lib/email-sender";
import { createEmailTranslator } from "../messages";
import { escapeHtml, renderEmailLayout } from "../templates";
import type { EmailJobData } from "../types";

type WelcomeEmail = Extract<EmailJobData, { template: "welcome" }>;

export function renderWelcomeEmail({
	locale,
	payload,
	subject: queuedSubject,
}: WelcomeEmail) {
	const t = createEmailTranslator(locale);
	const name = payload.name?.trim() || "";
	const heading = t("welcome.heading", {
		app: APP_CONFIG.name,
		name,
		nameKnown: name ? "yes" : "no",
	});
	const intro = t("welcome.intro");
	const details = t("welcome.details");
	const html = renderEmailLayout(
		`
		<h2 style="color: #111827; margin-bottom: 16px;">${escapeHtml(heading)}</h2>
		<p style="color: #4b5563; font-size: 15px; line-height: 1.5;">${escapeHtml(intro)}</p>
		<p style="color: #4b5563; font-size: 15px; line-height: 1.5;">${escapeHtml(details)}</p>
	`,
		locale
	);

	return {
		html,
		subject: locale
			? t("welcome.subject", { app: APP_CONFIG.name })
			: queuedSubject,
		text: `${heading} ${intro}`,
	};
}

export async function handleWelcome(
	data: WelcomeEmail,
	idempotencyKey?: string
): Promise<void> {
	await sendEmail({
		...renderWelcomeEmail(data),
		idempotencyKey,
		to: data.to,
	});
}
