import type { OrgPermission } from "@workspace/shared/permissions";
import type { Context } from "hono";
import type { Session, User } from "../lib/auth/index";
import { AuthError } from "../lib/errors";
import type { checkRateLimit } from "../lib/redis/rate-limit";
import type { ActiveTenantContext } from "../lib/tenant";

export interface AccountActor {
	readonly userId: string;
}

export type TenantActor = Readonly<ActiveTenantContext>;

/** Server-provided adapters. Never populated from request data. */
export interface RequestProviders {
	checkRateLimit: typeof checkRateLimit;
	hasPermission: (
		organizationId: string,
		permission: OrgPermission,
		headers: Headers
	) => Promise<boolean>;
	isOrgOwner: (organizationId: string, userId: string) => Promise<boolean>;
	resolveSession: (headers: Headers) => Promise<Session | null>;
}

export interface AuditMetaOverride {
	action?: string;
	details?: Record<string, unknown>;
	entityId?: string | null;
	entityType?: string | null;
	organizationId?: string | null;
	userId?: string | null;
}

export interface AppEnv {
	Bindings: {
		remoteAddress?: string | null;
	};
	Variables: {
		actor?: AccountActor | TenantActor;
		auditMeta?: AuditMetaOverride;
		permissionCache?: Set<OrgPermission>;
		providers?: RequestProviders;
		requestId?: string;
		securityEvent?: unknown;
		session?: Session["session"] | null;
		tenantId?: string | null;
		user?: User | null;
	};
}

/** Context inherited by private route groups mounted under an authenticated router. */
export type ActorEnv<T extends AccountActor> = AppEnv & {
	Variables: { actor: T };
};

export function requireUser(c: Pick<Context<AppEnv>, "get">): User {
	const user = c.get("user");
	if (!user) {
		throw new AuthError("User not found");
	}
	return user;
}
