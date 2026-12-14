import { Hono } from "hono";
import type { AccountActor, ActorEnv } from "../../http/context";
import {
	createErrorResponse,
	createSuccessResponse,
} from "../../http/responses";
import { createAccountRouter } from "../../http/routers";
import {
	jsonValidator,
	paramValidator,
	queryValidator,
} from "../../http/validators";
import { rateLimiter } from "../../middleware/rate-limiter";
import {
	listNotificationsQuerySchema,
	notificationIdParamSchema,
	pushSubscriptionEndpointSchema,
	pushSubscriptionSchema,
	updatePreferenceSchema,
} from "./schema";
import { notificationService } from "./service";

function createInboxRoutes(service: typeof notificationService) {
	return (
		new Hono<ActorEnv<AccountActor>>()
			// List user notifications with pagination & unread count
			.get("/", queryValidator(listNotificationsQuerySchema), async (c) => {
				const { userId } = c.var.actor;
				const query = c.req.valid("query");
				const data = await service.getUserNotifications(userId, query);
				return c.json(createSuccessResponse(data));
			})
			// Get unread notification count badge
			.get("/unread-count", async (c) => {
				const { userId } = c.var.actor;
				const unreadCount = await service.getUnreadCount(userId);
				return c.json(createSuccessResponse({ unreadCount }));
			})
			// Mark single notification as read
			.patch(
				"/:id/read",
				paramValidator(notificationIdParamSchema),
				async (c) => {
					const { userId } = c.var.actor;
					const { id } = c.req.valid("param");
					const updated = await service.markAsRead(userId, id);
					if (!updated) {
						return c.json(
							createErrorResponse("NotFound", "Notification not found"),
							404
						);
					}

					return c.json(createSuccessResponse(updated, "Marked as read"));
				}
			)
			// Mark all user notifications as read
			.patch("/read-all", async (c) => {
				const { userId } = c.var.actor;
				const result = await service.markAllAsRead(userId);
				return c.json(
					createSuccessResponse(result, "All notifications marked as read")
				);
			})
	);
}

function createPreferenceRoutes(service: typeof notificationService) {
	return (
		new Hono<ActorEnv<AccountActor>>()
			// Get user notification preferences
			.get("/", async (c) => {
				const { userId } = c.var.actor;
				const preferences = await service.getPreferences(userId);
				return c.json(createSuccessResponse(preferences));
			})
			// Update notification category/channel preference
			.patch("/", jsonValidator(updatePreferenceSchema), async (c) => {
				const { userId } = c.var.actor;
				const input = c.req.valid("json");
				const updated = await service.updatePreference(userId, input);
				return c.json(createSuccessResponse(updated, "Preference updated"));
			})
	);
}

function createPushRoutes(service: typeof notificationService) {
	return (
		new Hono<ActorEnv<AccountActor>>()
			// Subscribe device for Web Push notifications
			.post("/subscribe", jsonValidator(pushSubscriptionSchema), async (c) => {
				const { userId } = c.var.actor;
				const input = c.req.valid("json");
				const sub = await service.savePushSubscription(userId, input);
				return c.json(
					createSuccessResponse(sub, "Push subscription registered"),
					201
				);
			})
			.post(
				"/status",
				jsonValidator(pushSubscriptionEndpointSchema),
				async (c) => {
					const { userId } = c.var.actor;
					const { endpoint } = c.req.valid("json");
					const subscribed = await service.hasPushSubscription(
						userId,
						endpoint
					);
					return c.json(createSuccessResponse({ subscribed }));
				}
			)
			// Unsubscribe device from Web Push (DELETE and POST supported for client ergonomics)
			.on(
				["DELETE", "POST"],
				"/unsubscribe",
				jsonValidator(pushSubscriptionEndpointSchema),
				async (c) => {
					const { endpoint } = c.req.valid("json");
					const result = await service.deletePushSubscription(
						c.var.actor.userId,
						endpoint
					);
					return c.json(
						createSuccessResponse(result, "Push subscription removed")
					);
				}
			)
	);
}

export function createNotificationRoutes(service = notificationService) {
	return createAccountRouter()
		.use("*", rateLimiter(60_000, 120, { identity: "actor" }))
		.route("/", createInboxRoutes(service))
		.route("/preferences", createPreferenceRoutes(service))
		.route("/push", createPushRoutes(service));
}

export const notificationRoutes = createNotificationRoutes();
