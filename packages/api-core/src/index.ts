import { runShutdownSteps } from "@workspace/shared/lifecycle";
import { closeRedis } from "./lib/redis/client";
import { closeQueues } from "./lib/redis/queue";
import { drainAuditLogs } from "./middleware/audit";

export {
	type CoreApiAppType,
	type CoreServices,
	createCoreApiApp,
} from "./core-app";
export {
	type CoreApiEnv,
	createCoreApiEnvSchema,
	env as coreEnv,
	optionalTrimmedStringSchema,
	parseCoreApiEnv,
	parseCsvList,
} from "./env";
export {
	type AuditLogRecord,
	type AuditLogWriter,
	persistAuditLog,
} from "./lib/audit";
export {
	auth,
	type Organization,
	type Session,
	type User,
} from "./lib/auth/index";
export {
	type AppEnv,
	type AuditMetaOverride,
	createApp,
	createErrorResponse,
	createRouter,
	createSuccessResponse,
	type ErrorResponse,
	jsonValidator,
	paramValidator,
	queryValidator,
	type RequestProviders,
	requireUser,
	type SuccessResponse,
	zodErrorToResponse,
} from "./lib/create-hono-app";
export {
	AppError,
	AuthError,
	ConflictError,
	ForbiddenError,
	NotFoundError,
	ValidationError,
} from "./lib/errors";
export {
	deleteUploadKnowledge,
	indexUploadKnowledge,
	isKnowledgeIndexingEnabled,
	type KnowledgeIndexer,
	registerKnowledgeIndexer,
	registerTenantCleanupHook,
	runTenantCleanupHooks,
	type TenantCleanupHook,
	type TenantCleanupHookParams,
	type UploadKnowledgeDeleteParams,
	type UploadKnowledgeIndexParams,
	unregisterTenantCleanupHook,
} from "./lib/hooks";
export { extractClientIp, isTrustedProxyIp } from "./lib/ip";
export { closeRedis, redis } from "./lib/redis/client";
export { closeQueues, createQueue } from "./lib/redis/queue";
export {
	createAccountRouter,
	createAdminRouter,
	createPublicRouter,
	createTenantRouter,
} from "./lib/scoped-routers";
export {
	formatBytes,
	generateStorageKey,
	isAllowedContentType,
	isValidFileSize,
	sanitizeFileName,
} from "./lib/storage";
export {
	type ActiveTenantContext,
	getActiveOrgContext,
	requireActiveOrgId,
	scopedWhere,
	validateOrgId,
	withActiveOrg,
	withOrg,
} from "./lib/tenant";
export type { AccountActor, TenantActor } from "./middleware/actor";
export { drainAuditLogs } from "./middleware/audit";
export { adminRoutes } from "./modules/admin/route";
export { authRoutes } from "./modules/auth/route";
export { billingRoutes } from "./modules/billing/route";
export { healthRoutes } from "./modules/health/route";
export { notificationRoutes } from "./modules/notification/route";
export { organizationRoutes } from "./modules/organization/route";
export { storageRoutes } from "./modules/storage/route";

/**
 * Drains pending audit logs and closes shared queue and Redis connections.
 */
export async function closeCoreApiResources(
	auditDrainTimeoutMs = 3000
): Promise<void> {
	await runShutdownSteps(
		{ audit: () => drainAuditLogs(auditDrainTimeoutMs) },
		{ queues: closeQueues, redis: closeRedis }
	);
}
