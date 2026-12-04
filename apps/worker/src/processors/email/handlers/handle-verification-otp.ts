import { sendEmail } from "../../../lib/email-sender";
import { createEmailTranslator } from "../messages";
import { escapeHtml, renderEmailLayout } from "../templates";
import type { EmailJobData } from "../types";

type VerificationEmail = Extract<
	EmailJobData,
	{ template: "verification-otp" }
>;

function getPurpose(type: string) {
	switch (type) {
		case "sign-in":
			return "signIn";
		case "forget-password":
			return "reset";
		case "change-email":
			return "change";
		default:
			return "verify";
	}
}

export function renderVerificationOtpEmail({
	locale,
	payload,
	subject: queuedSubject,
}: VerificationEmail) {
	const t = createEmailTranslator(locale);
	const heading = t("otp.subject", { purpose: getPurpose(payload.type) });
	const note = t("otp.note");
	const html = renderEmailLayout(
		`
		<h2 style="color: #111827; margin-bottom: 16px;">${escapeHtml(heading)}</h2>
		<p style="color: #4b5563; font-size: 15px; line-height: 1.5;">${escapeHtml(t("otp.intro"))}</p>
		<div dir="ltr" style="direction: ltr; unicode-bidi: isolate; margin: 24px 0; padding: 16px; background-color: #f3f4f6; border-radius: 6px; text-align: center; letter-spacing: 6px; font-size: 28px; font-weight: bold; color: #1f2937;">
			${escapeHtml(payload.code)}
		</div>
		<p style="color: #9ca3af; font-size: 13px;">${escapeHtml(note)}</p>
	`,
		locale
	);

	return {
		html,
		subject: locale ? heading : queuedSubject,
		text: `${t("otp.text", { code: payload.code })} ${note}`,
	};
}

export async function handleVerificationOtp(
	data: VerificationEmail,
	idempotencyKey?: string
): Promise<void> {
	await sendEmail({
		...renderVerificationOtpEmail(data),
		idempotencyKey,
		redactBodyInLogs: true,
		to: data.to,
	});
}
