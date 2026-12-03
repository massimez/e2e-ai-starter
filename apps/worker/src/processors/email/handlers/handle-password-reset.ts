import { sendEmail } from "../../../lib/email-sender";
import { createEmailTranslator } from "../messages";
import {
	escapeHtml,
	renderEmailLayout,
	renderPrimaryButton,
	sanitizeHttpUrl,
} from "../templates";
import type { EmailJobData } from "../types";

type PasswordResetEmail = Extract<EmailJobData, { template: "reset-password" }>;

export function renderPasswordResetEmail({
	locale,
	payload,
	subject: queuedSubject,
}: PasswordResetEmail) {
	const t = createEmailTranslator(locale);
	const name = payload.name?.trim() || "";
	const heading = t("passwordReset.heading");
	const intro = t("passwordReset.intro", {
		name,
		nameKnown: name ? "yes" : "no",
	});
	const action = t("passwordReset.action");
	const note = t("passwordReset.note");
	const resetUrl = sanitizeHttpUrl(payload.url ?? payload.link);

	const html = renderEmailLayout(
		`
		<h2 style="color: #111827; margin-bottom: 16px;">${escapeHtml(heading)}</h2>
		<p style="color: #4b5563; font-size: 15px; line-height: 1.5;">${escapeHtml(intro)}</p>
		${renderPrimaryButton(resetUrl.href, escapeHtml(action))}
		<p style="color: #9ca3af; font-size: 13px;">${escapeHtml(note)}</p>
	`,
		locale
	);

	return {
		html,
		subject: locale ? t("passwordReset.subject") : queuedSubject,
		text: t("passwordReset.text", { url: resetUrl.rawText }),
	};
}

export async function handlePasswordReset(
	data: PasswordResetEmail,
	idempotencyKey?: string
): Promise<void> {
	await sendEmail({
		...renderPasswordResetEmail(data),
		idempotencyKey,
		redactBodyInLogs: true,
		to: data.to,
	});
}
