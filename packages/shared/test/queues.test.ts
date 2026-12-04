import { expect, test } from "bun:test";
import {
	EMAIL_QUEUE_NAME,
	emailJobDataSchema,
	NOTIFICATION_CATEGORIES,
	NOTIFICATION_CHANNELS,
	NOTIFICATION_QUEUE_NAME,
	notificationJobDataSchema,
} from "@workspace/shared/queues";

test("validates queue job schemas and canonical categories/channels", () => {
	expect(EMAIL_QUEUE_NAME).toBe("email-queue");
	expect(NOTIFICATION_QUEUE_NAME).toBe("notification-queue");
	expect(NOTIFICATION_CATEGORIES).toEqual([
		"system",
		"security",
		"team",
		"project",
		"billing",
	]);
	expect(NOTIFICATION_CHANNELS).toEqual(["in_app", "email", "push"]);

	expect(
		emailJobDataSchema.safeParse({
			payload: { code: "123456", type: "sign-in" },
			subject: "Your verification code",
			template: "verification-otp",
			to: "user@example.com",
		}).success
	).toBe(true);

	expect(
		notificationJobDataSchema.safeParse({
			category: "team",
			content: "You were invited",
			title: "Invitation",
			type: "invite",
			userId: "user_1",
		}).success
	).toBe(true);
});
