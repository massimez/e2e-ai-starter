import { db } from "@workspace/db";
import { member } from "@workspace/db/schema";
import { parseMemberRoles } from "@workspace/shared/permissions";
import { and, eq } from "drizzle-orm";
import type { Context } from "hono";
import { createMiddleware } from "hono/factory";
import { auth } from "../lib/auth/index";
import { type AppEnv, createErrorResponse } from "../lib/create-hono-app";

interface ParsedPermission {
	action: string;
	permission: string;
	resource: string;
}

function extractOrgActorOrErrorResponse(
	c: Context<AppEnv>
):
	| { ok: true; organizationId: string; userId: string }
	| { ok: false; response: Response } {
	const session = c.get("session");
	const user = c.get("user");
	const organizationId = session?.activeOrganizationId;
	const userId = user?.id;

	if (!organizationId) {
		return {
			ok: false,
			response: c.json(
				createErrorResponse(
					"ValidationError",
					"No active organization selected",
					[
						{
							code: "MISSING_ORG_ID",
							message: "Active organization required",
							path: ["organizationId"],
						},
					]
				),
				400
			),
		};
	}

	if (!userId) {
		return {
			ok: false,
			response: c.json(
				createErrorResponse("Unauthorized", "Authentication required"),
				401
			),
		};
	}

	return { ok: true, organizationId, userId };
}

async function checkSingleOrgPermission(
	c: Context<AppEnv>,
	organizationId: string,
	{ action, permission, resource }: ParsedPermission
): Promise<boolean> {
	let allowed = false;
	try {
		const result = await auth.api.hasPermission({
			body: {
				organizationId,
				permissions: {
					[resource]: [action],
				},
			},
			headers: c.req.raw.headers,
		});
		allowed = Boolean(result?.success);
	} catch {
		allowed = false;
	}
	if (!allowed) {
		return false;
	}
	const currentCache = c.get("permissionCache") ?? new Set<string>();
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

export function hasOrgPermission(requiredPermission: string) {
	return hasAnyOrgPermission([requiredPermission]);
}

export function hasAnyOrgPermission(requiredPermissions: readonly string[]) {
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
		const actor = extractOrgActorOrErrorResponse(c);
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

export function requireOrgOwner() {
	return createMiddleware<AppEnv>(async (c, next) => {
		const actor = extractOrgActorOrErrorResponse(c);
		if (!actor.ok) {
			return actor.response;
		}

		const [membership] = await db
			.select({ role: member.role })
			.from(member)
			.where(
				and(
					eq(member.organizationId, actor.organizationId),
					eq(member.userId, actor.userId)
				)
			)
			.limit(1);

		const isOwner = parseMemberRoles(membership?.role).includes("owner");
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
