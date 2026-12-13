import { db } from "@workspace/db";
import { member } from "@workspace/db/schema";
import { logError } from "@workspace/shared/logger";
import {
	type OrgPermission,
	parseMemberRoles,
} from "@workspace/shared/permissions";
import { and, eq } from "drizzle-orm";
import type { Context } from "hono";
import { createMiddleware } from "hono/factory";
import { auth } from "../lib/auth/index";
import { type AppEnv, createErrorResponse } from "../lib/create-hono-app";
import { resolveTenantActor } from "./actor";
import { checkTenantRouteParams } from "./tenant-boundary";

function resolveGuardActor(c: Context<AppEnv>) {
	const actor = resolveTenantActor(c);
	if (!actor.ok) {
		return actor;
	}
	const response = checkTenantRouteParams(c, actor.organizationId);
	return response ? { ok: false as const, response } : actor;
}

interface ParsedPermission {
	action: string;
	permission: OrgPermission;
	resource: string;
}

async function checkSingleOrgPermission(
	c: Context<AppEnv>,
	organizationId: string,
	{ action, permission, resource }: ParsedPermission
): Promise<boolean> {
	const providers = c.get("providers");
	let allowed: boolean;
	try {
		allowed = providers
			? await providers.hasPermission(
					organizationId,
					permission,
					c.req.raw.headers
				)
			: (
					await auth.api.hasPermission({
						body: { organizationId, permissions: { [resource]: [action] } },
						headers: c.req.raw.headers,
					})
				).success;
	} catch (error) {
		logError("OrgPermission", error, {
			permission,
			requestId: c.get("requestId"),
		});
		return false;
	}
	if (!allowed) {
		return false;
	}
	const currentCache = c.get("permissionCache") ?? new Set<OrgPermission>();
	currentCache.add(permission);
	c.set("permissionCache", currentCache);
	return true;
}

function checkAnySequentially(
	c: Context<AppEnv>,
	organizationId: string,
	permissions: readonly ParsedPermission[],
	index = 0
): Promise<boolean> {
	const item = permissions[index];
	if (!item) {
		return Promise.resolve(false);
	}
	return checkSingleOrgPermission(c, organizationId, item).then((allowed) =>
		allowed
			? true
			: checkAnySequentially(c, organizationId, permissions, index + 1)
	);
}

export function hasOrgPermission(requiredPermission: OrgPermission) {
	return hasAnyOrgPermission([requiredPermission]);
}

export function hasAnyOrgPermission(
	requiredPermissions: readonly OrgPermission[]
) {
	const parsed: ParsedPermission[] = [];
	let hasInvalidFormat = false;
	for (const permission of requiredPermissions) {
		const [resource, action] = permission.split(":");
		if (!(resource && action)) {
			hasInvalidFormat = true;
			break;
		}
		parsed.push({ action, permission, resource });
	}

	const [first] = parsed;
	const deniedMessage =
		parsed.length === 1 && first
			? `You do not have permission to ${first.action} ${first.resource}`
			: `You do not have permission (${requiredPermissions.join(" or ")})`;

	return createMiddleware<AppEnv>(async (c, next) => {
		const actor = resolveGuardActor(c);
		if (!actor.ok) {
			return actor.response;
		}
		if (hasInvalidFormat) {
			return c.json(
				createErrorResponse(
					"ValidationError",
					"Invalid permission format (expected resource:action)",
					[
						{
							code: "INVALID_PERMISSION",
							message: "Must be in format resource:action",
							path: ["permission"],
						},
					]
				),
				400
			);
		}

		const existingCache = c.get("permissionCache");
		if (parsed.some(({ permission }) => existingCache?.has(permission))) {
			await next();
			return;
		}

		if (await checkAnySequentially(c, actor.organizationId, parsed)) {
			await next();
			return;
		}

		return c.json(createErrorResponse("Forbidden", deniedMessage), 403);
	});
}

async function isOrgOwner(organizationId: string, userId: string) {
	const [membership] = await db
		.select({ role: member.role })
		.from(member)
		.where(
			and(eq(member.organizationId, organizationId), eq(member.userId, userId))
		)
		.limit(1);

	return parseMemberRoles(membership?.role).includes("owner");
}

export function requireOrgOwner() {
	return createMiddleware<AppEnv>(async (c, next) => {
		const actor = resolveGuardActor(c);
		if (!actor.ok) {
			return actor.response;
		}

		const checkOwner = c.get("providers")?.isOrgOwner ?? isOrgOwner;
		const isOwner = await checkOwner(actor.organizationId, actor.userId);
		if (!isOwner) {
			return c.json(
				createErrorResponse(
					"Forbidden",
					"Only the organization owner can perform this action"
				),
				403
			);
		}

		await next();
	});
}
