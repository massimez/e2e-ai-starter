import { APP_CONFIG } from "@workspace/shared/config";
import { sendEmail } from "../../../lib/email-sender";
import { createEmailTranslator } from "../messages";
import {
	escapeHtml,
	renderEmailLayout,
	renderPrimaryButton,
	sanitizeHttpUrl,
} from "../templates";
import type { EmailJobData } from "../types";

type InvitationEmail = Extract<EmailJobData, { template: "invitation" }>;

export function renderInvitationEmail({
	locale,
	payload,
	subject: queuedSubject,
}: InvitationEmail) {
	const t = createEmailTranslator(locale);
	const organization =
		payload.organizationName?.trim() || t("invitation.organization");
	const inviter = payload.inviterName?.trim() || "";
	const description = t("invitation.description", {
		app: APP_CONFIG.name,
		inviter,
		inviterKnown: inviter ? "yes" : "no",
		organization,
	});
	const role = payload.role?.trim();
	const roleLabel = role ? t("invitation.role", { role }) : "";
	const accept = t("invitation.accept");
	const inviteUrl = sanitizeHttpUrl(payload.url ?? payload.link);
	const html = renderEmailLayout(
		`
		<h2 style="color: #111827; margin-bottom: 16px;">${escapeHtml(t("invitation.title"))}</h2>
		<p style="color: #4b5563; font-size: 15px; line-height: 1.5;">${escapeHtml(description)}</p>
		${roleLabel ? `<p>${escapeHtml(roleLabel)}</p>` : ""}
		${renderPrimaryButton(inviteUrl.href, escapeHtml(accept))}
	`,
		locale
	);

	return {
		html,
		subject: locale ? t("invitation.subject", { organization }) : queuedSubject,
		text: [description, roleLabel, accept, inviteUrl.rawText]
			.filter(Boolean)
			.join("\n"),
	};
}

export async function handleInvitation(
	data: InvitationEmail,
	idempotencyKey?: string
): Promise<void> {
	await sendEmail({
		...renderInvitationEmail(data),
		idempotencyKey,
		redactBodyInLogs: true,
		to: data.to,
	});
}
