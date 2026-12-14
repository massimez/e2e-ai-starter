import type { OrgPermission } from "@workspace/shared/permissions";
import type { CoreServices } from "../core-app";
import { createApp } from "../http/app";
import type { RequestProviders } from "../http/context";
import type { AuditLogWriter } from "../lib/audit";
import { createAccessAuditMiddleware } from "../middleware/audit";
import { createNotificationRoutes } from "../modules/notification/route";
import { notificationService } from "../modules/notification/service";
import { createStorageRoutes } from "../modules/storage/route";
import { storageService } from "../modules/storage/service";
import { createTestSession } from "./tenant-authorization";

export interface TestAppOptions {
	actor?: {
		userId: string;
		organizationId?: string | null;
		banned?: boolean;
		impersonatedBy?: string;
		owner?: boolean;
	};
	permissions?: readonly OrgPermission[];
	services?: { [K in keyof CoreServices]?: Partial<CoreServices[K]> };
	writeAuditLog?: AuditLogWriter;
}

// A partial stub must never fall through to a live service.
export function stubService<T extends object>(
	_service: T,
	overrides: Partial<T> = {}
): T {
	return new Proxy({ ...overrides } as T, {
		get(target, key) {
			if (!Object.hasOwn(target, key)) {
				throw new Error(`Missing service stub for ${String(key)}`);
			}
			return Reflect.get(target, key);
		},
	});
}

/** Isolated account and tenant routes. Chain project routers on the returned /api app. */
export function createTestApp({
	actor,
	permissions = [],
	services = {},
	writeAuditLog,
}: TestAppOptions = {}) {
	const grants = new Set(permissions);
	const providers: RequestProviders = {
		resolveSession() {
			if (!actor) {
				return Promise.resolve(null);
			}
			const session = createTestSession(actor.organizationId ?? null);
			session.user.id = actor.userId;
			session.session.userId = actor.userId;
			session.session.impersonatedBy = actor.impersonatedBy;
			session.user.banned = actor.banned ?? false;
			return Promise.resolve(session);
		},
		hasPermission(organizationId, permission) {
			return Promise.resolve(
				organizationId === actor?.organizationId && grants.has(permission)
			);
		},
		isOrgOwner(organizationId, userId) {
			return Promise.resolve(
				actor?.owner === true &&
					actor.organizationId === organizationId &&
					actor.userId === userId
			);
		},
		checkRateLimit(_id, _route, limit, seconds) {
			return Promise.resolve({
				success: true,
				remaining: limit - 1,
				reset: Math.ceil(Date.now() / 1000) + seconds,
			});
		},
	};
	return createApp()
		.use("*", async (c, next) => {
			c.set("providers", providers);
			await next();
		})
		.use(
			"*",
			createAccessAuditMiddleware({
				resolveSession: providers.resolveSession,
				writeAuditLog: writeAuditLog ?? (() => Promise.resolve()),
			})
		)
		.basePath("/api")
		.route(
			"/storage",
			createStorageRoutes(stubService(storageService, services.storage))
		)
		.route(
			"/notifications",
			createNotificationRoutes(
				stubService(notificationService, services.notifications)
			)
		);
}
