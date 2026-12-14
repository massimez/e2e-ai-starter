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
import type { AppEnv } from "../http/context";
import { createErrorResponse } from "../http/responses";
import { auth } from "../lib/auth/index";
import { resolveTenantActor } from "./actor";
import { checkTenantRouteParams } from "./tenant-boundary";

function resolveGuardActor(c: Context<AppEnv>) {
	const actor = resolveTenantActor(c);
	if (actor instanceof Response) {
		return actor;
	}
	return checkTenantRouteParams(c, actor.organizationId) ?? actor;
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
		const { headers } = c.req.raw;
		if (providers) {
			allowed = await providers.hasPermission(
				organizationId,
				permission,
				headers
			);
		} else {
			const result = await auth.api.hasPermission({
				body: { organizationId, permissions: { [resource]: [action] } },
				headers,
			});
			allowed = result.success;
		}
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

const PERMISSION_FORMAT = /^(?<resource>[^:\s]+):(?<action>[^:\s]+)$/u;

export function hasOrgPermission(requiredPermission: OrgPermission) {
	return hasAnyOrgPermission([requiredPermission]);
}

export function hasAnyOrgPermission(
	requiredPermissions: readonly OrgPermission[]
) {
	const parsed: ParsedPermission[] = [];
	let hasInvalidFormat = false;
	for (const permission of requiredPermissions) {
		const { resource, action } =
			PERMISSION_FORMAT.exec(permission)?.groups ?? {};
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
		if (actor instanceof Response) {
			return actor;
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

		for (const permission of parsed) {
			// biome-ignore lint/performance/noAwaitInLoops: stop at the first grant to avoid unnecessary authorization calls.
			if (await checkSingleOrgPermission(c, actor.organizationId, permission)) {
				return next();
			}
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
		if (actor instanceof Response) {
			return actor;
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
