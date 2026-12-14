import { type Database, db } from "@workspace/db";
import { member, user } from "@workspace/db/schema";
import { parseMemberRoles } from "@workspace/shared/permissions";
import { eq, inArray } from "drizzle-orm";
import { ConflictError } from "../../lib/errors";
import { runTenantCleanupHooks } from "../../lib/hooks";

async function findSoleOwnedOrganizationIds(
	database: Database,
	userId: string
): Promise<{ memberOrgIds: string[]; soleOwnedOrgIds: string[] }> {
	const memberships = await database
		.select({ organizationId: member.organizationId, role: member.role })
		.from(member)
		.where(eq(member.userId, userId));

	const memberOrgIds = Array.from(
		new Set(memberships.map((row) => row.organizationId))
	);
	const ownedOrgIds = memberships
		.filter((row) =>
			parseMemberRoles(row.role)
				.map((r) => r.trim().toLowerCase())
				.includes("owner")
		)
		.map((row) => row.organizationId);

	if (ownedOrgIds.length === 0) {
		return { memberOrgIds, soleOwnedOrgIds: [] };
	}

	const allMembersInOwnedOrgs = await database
		.select({
			organizationId: member.organizationId,
			role: member.role,
			userId: member.userId,
		})
		.from(member)
		.where(inArray(member.organizationId, ownedOrgIds));

	const ownerCountByOrg = new Map<string, number>();
	for (const row of allMembersInOwnedOrgs) {
		const isOwner = parseMemberRoles(row.role)
			.map((r) => r.trim().toLowerCase())
			.includes("owner");
		if (isOwner) {
			ownerCountByOrg.set(
				row.organizationId,
				(ownerCountByOrg.get(row.organizationId) ?? 0) + 1
			);
		}
	}

	const soleOwnedOrgIds = ownedOrgIds.filter(
		(orgId) => (ownerCountByOrg.get(orgId) ?? 0) <= 1
	);

	return { memberOrgIds, soleOwnedOrgIds };
}

/**
 * Permanently deletes a user account (GDPR Art. 17). Blocks deletion if the
 * user is the sole owner of any workspace so organizations are never orphaned,
 * erases per-user AI memory across memberships, and cascades account rows.
 */
async function deleteCurrentAccount(
	database: Database,
	userId: string
): Promise<{ deleted: true; userId: string }> {
	const { memberOrgIds, soleOwnedOrgIds } = await findSoleOwnedOrganizationIds(
		database,
		userId
	);

	if (soleOwnedOrgIds.length > 0) {
		throw new ConflictError(
			"Transfer ownership or delete workspaces where you are the sole owner before deleting your account.",
			{ code: "SOLE_OWNER_ORGANIZATION_EXISTS" }
		);
	}

	for (const organizationId of memberOrgIds) {
		// biome-ignore lint/performance/noAwaitInLoops: sequential tenant cleanup avoids saturating memory store connections
		await runTenantCleanupHooks({
			deleteOrganizationKnowledge: false,
			organizationId,
			userIds: [userId],
		});
	}

	await database.delete(user).where(eq(user.id, userId));

	return { deleted: true, userId };
}

export function createAccountService(database: Database = db) {
	return {
		deleteCurrentAccount: deleteCurrentAccount.bind(null, database),
	};
}

export type AccountService = ReturnType<typeof createAccountService>;

export const accountService = createAccountService();
