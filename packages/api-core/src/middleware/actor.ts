import type { Context } from "hono";
import { createMiddleware } from "hono/factory";
import {
	type AccountActor,
	type ActorEnv,
	type AppEnv,
	requireUser,
	type TenantActor,
} from "../http/context";
import { createErrorResponse } from "../http/responses";
import { AuthError, ValidationError } from "../lib/errors";
import { getActiveOrgContext } from "../lib/tenant";

export const accountActorMiddleware = createMiddleware<ActorEnv<AccountActor>>(
	async (c, next) => {
		c.set("actor", { userId: requireUser(c).id });
		await next();
	}
);

/** An upstream actor must agree with the verified session, including for standalone guards. */
export function resolveTenantActor(
	c: Pick<Context<AppEnv>, "get" | "json">
): TenantActor | Response {
	try {
		const verified = getActiveOrgContext(c);
		const actor = c.get("actor");
		if (
			actor &&
			(actor.userId !== verified.userId ||
				("organizationId" in actor &&
					actor.organizationId !== verified.organizationId))
		) {
			throw new AuthError();
		}
		return actor && "organizationId" in actor ? actor : verified;
	} catch (error) {
		if (error instanceof AuthError) {
			return c.json(
				createErrorResponse("Unauthorized", "Authentication required"),
				401
			);
		}
		if (error instanceof ValidationError) {
			return c.json(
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
			);
		}
		throw error;
	}
}

export const tenantActorMiddleware = createMiddleware<ActorEnv<TenantActor>>(
	async (c, next) => {
		const actor = resolveTenantActor(c);
		if (actor instanceof Response) {
			return actor;
		}
		c.set("actor", actor);
		await next();
	}
);
