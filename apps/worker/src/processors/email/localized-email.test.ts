import { expect, test } from "bun:test";
import { APP_CONFIG } from "@workspace/shared/config";
import {
	emailJobDataSchema,
	invitationEmailSchema,
	resetPasswordEmailSchema,
	verificationOtpEmailSchema,
	welcomeEmailSchema,
} from "@workspace/shared/queues";
import { renderInvitationEmail } from "./handlers/handle-invitation";
import { renderPasswordResetEmail } from "./handlers/handle-password-reset";
import { renderVerificationOtpEmail } from "./handlers/handle-verification-otp";
import { renderWelcomeEmail } from "./handlers/handle-welcome";

test("localizes OTP email, sets RTL/LTR inline styles, and still renders legacy queued jobs", () => {
	const legacy = verificationOtpEmailSchema.parse({
		payload: { code: "123456", type: "sign-in" },
		subject: "Existing subject",
		template: "verification-otp",
		to: "recipient@example.test",
	});
	expect(renderVerificationOtpEmail(legacy).subject).toBe(legacy.subject);
	const french = renderVerificationOtpEmail({ ...legacy, locale: "fr" });
	expect(french.subject).toBe("Votre code de connexion");
	expect(french.html).toContain('style="direction: ltr; text-align: left;');
	expect(french.text).toContain("123456");
	const arabic = renderVerificationOtpEmail({ ...legacy, locale: "ar" });
	expect(arabic.html).toContain(
		'lang="ar" dir="rtl" style="direction: rtl; text-align: right;'
	);
	expect(arabic.html).toContain(
		'dir="ltr" style="direction: ltr; unicode-bidi: isolate;'
	);
	expect(arabic.text).toContain("123456");
});

test("localizes invitation email, uses Observateur for FR viewer, and escapes names in the HTML", () => {
	const invitation = invitationEmailSchema.parse({
		locale: "ar",
		payload: {
			inviterName: "A & B",
			organizationName: "<Workspace>",
			role: "member",
			url: "https://example.test/accept-invitation?invitationId=123",
		},
		subject: "Invitation",
		template: "invitation",
		to: "recipient@example.test",
	});
	const rendered = renderInvitationEmail(invitation);
	expect(rendered.subject).toBe("دعوة للانضمام إلى <Workspace>");
	expect(rendered.html).toContain("&lt;Workspace&gt;");
	expect(rendered.html).toContain("A &amp; B");
	expect(rendered.html).toContain("قبول الدعوة");
	expect(rendered.html).toContain("direction: rtl; text-align: right;");
	expect(rendered.text).toContain(invitation.payload.url ?? "");

	const frenchViewer = renderInvitationEmail({
		...invitation,
		locale: "fr",
		payload: { ...invitation.payload, role: "viewer" },
	});
	expect(frenchViewer.html).toContain("Observateur");
	expect(frenchViewer.html).not.toContain("Lecteur");
});

test("localizes welcome email and preserves legacy subject fallback", () => {
	const legacy = welcomeEmailSchema.parse({
		payload: { name: "Nadia <Admin>" },
		subject: "Legacy Welcome Subject",
		template: "welcome",
		to: "recipient@example.test",
	});
	expect(renderWelcomeEmail(legacy).subject).toBe("Legacy Welcome Subject");

	const french = renderWelcomeEmail({ ...legacy, locale: "fr" });
	expect(french.subject).toBe(`Bienvenue sur ${APP_CONFIG.name} !`);
	expect(french.html).toContain("Nadia &lt;Admin&gt;");
	expect(french.html).toContain('lang="fr" dir="ltr"');

	const arabic = renderWelcomeEmail({ ...legacy, locale: "ar" });
	expect(arabic.subject).toBe(`مرحبًا بك في ${APP_CONFIG.name}!`);
	expect(arabic.html).toContain(
		'lang="ar" dir="rtl" style="direction: rtl; text-align: right;'
	);
	expect(arabic.text).toContain("Nadia <Admin>");
});

test("localizes password reset email and preserves legacy subject fallback", () => {
	const legacy = resetPasswordEmailSchema.parse({
		payload: {
			name: "Sam & Co",
			url: "https://example.test/reset?token=abc",
		},
		subject: "Legacy Reset Subject",
		template: "reset-password",
		to: "recipient@example.test",
	});
	expect(renderPasswordResetEmail(legacy).subject).toBe("Legacy Reset Subject");

	const french = renderPasswordResetEmail({ ...legacy, locale: "fr" });
	expect(french.subject).toBe("Réinitialisez votre mot de passe");
	expect(french.html).toContain("Bonjour Sam &amp; Co");
	expect(french.html).toContain("Réinitialiser le mot de passe");
	expect(french.text).toContain("https://example.test/reset?token=abc");

	const arabic = renderPasswordResetEmail({ ...legacy, locale: "ar" });
	expect(arabic.subject).toBe("إعادة تعيين كلمة المرور");
	expect(arabic.html).toContain(
		'lang="ar" dir="rtl" style="direction: rtl; text-align: right;'
	);
	expect(arabic.text).toContain("https://example.test/reset?token=abc");
});

test("falls back to undefined locale for null or unknown values during rolling deploys", () => {
	const withNullLocale = emailJobDataSchema.parse({
		locale: null,
		payload: { name: "Ada" },
		subject: "Welcome",
		template: "welcome",
		to: "recipient@example.test",
	});
	expect(withNullLocale.locale).toBeUndefined();

	const withUnknownLocale = emailJobDataSchema.parse({
		locale: "de",
		payload: { url: "https://example.test/reset?token=xyz" },
		subject: "Reset your password",
		template: "reset-password",
		to: "recipient@example.test",
	});
	expect(withUnknownLocale.locale).toBeUndefined();
});
