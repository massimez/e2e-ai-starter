import type { PermissionMatrixEntry } from "./permissions";

/**
 * Project-owned RBAC extensions.
 *
 * Add custom Better Auth `statements`, role grants, and `PERMISSION_MATRIX`
 * entries here so `packages/shared/src/security/permissions.ts` stays clean for
 * upstream starter-kit merges.
 *
 * Example:
 *   export const customStatements = {
 *     report: ["create", "read", "delete"],
 *   } as const;
 */
export const customStatements = {} as const;

export const customRoleStatements = {
	admin: {},
	member: {},
	viewer: {},
} as const;

export const customPermissionMatrix: readonly PermissionMatrixEntry[] = [];
