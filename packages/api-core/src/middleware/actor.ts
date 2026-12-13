import type { Context } from "hono";
import { createMiddleware } from "hono/factory";
import {
	type AppEnv,
	createErrorResponse,
	requireUser,
} from "../lib/create-hono-app";
import type { ActiveTenantContext } from "../lib/tenant";

export interface AccountActor {
	readonly userId: string;
}

export type TenantActor = Readonly<ActiveTenantContext>;

type ActorEnv<T> = AppEnv & { Variables: { actor: T } };

export const accountActorMiddleware = createMiddleware<ActorEnv<AccountActor>>(
	async (c, next) => {
		c.set("actor", { userId: requireUser(c).id });
		await next();
	}
);

export function resolveTenantActor(
	c: Pick<Context<AppEnv>, "get" | "json">
):
	| { ok: true; organizationId: string; userId: string }
	| { ok: false; response: Response } {
	const session = c.get("session");
	const user = c.get("user");
	const organizationId = session?.activeOrganizationId?.trim();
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

export const tenantActorMiddleware = createMiddleware<ActorEnv<TenantActor>>(
	async (c, next) => {
		const actor = resolveTenantActor(c);
		if (!actor.ok) {
			return actor.response;
		}
		c.set("actor", {
			organizationId: actor.organizationId,
			userId: actor.userId,
		});
		await next();
	}
);
