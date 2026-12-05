import { describe, expect, test } from "bun:test";
import {
	ac,
	PERMISSION_MATRIX,
	roleAllows,
	roles,
} from "@workspace/shared/permissions";

describe("shared RBAC permissions contract", () => {
	test("defines owner, admin, member, and viewer roles consistently", () => {
		expect(Object.keys(roles)).toEqual(["owner", "admin", "member", "viewer"]);
		expect(ac.statements.organization).toContain("delete");

		expect(roleAllows("owner", "organization", "delete")).toBe(true);
		expect(roleAllows("admin", "organization", "delete")).toBe(false);
		expect(roleAllows("admin", "member", "create")).toBe(true);
		expect(roleAllows("member", "storage", "create")).toBe(true);
		expect(roleAllows("member", "member", "delete")).toBe(false);
		expect(roleAllows("viewer", "ai", "read")).toBe(true);
		expect(roleAllows("viewer", "ai", "execute")).toBe(false);
	});

	test("PERMISSION_MATRIX entries cover documented role capabilities", () => {
		expect(PERMISSION_MATRIX.length).toBeGreaterThan(0);
		for (const row of PERMISSION_MATRIX) {
			expect(row.category.length).toBeGreaterThan(0);
			expect(row.resource.length).toBeGreaterThan(0);
			expect(row.description.length).toBeGreaterThan(0);
			expect(typeof row.owner).toBe("boolean");
			expect(typeof row.admin).toBe("boolean");
			expect(typeof row.member).toBe("boolean");
			expect(typeof row.viewer).toBe("boolean");
		}

		const transferRow = PERMISSION_MATRIX.find(
			(row) => row.resource === "Transfer Ownership"
		);
		expect(transferRow).toMatchObject({
			admin: false,
			member: false,
			owner: true,
			viewer: false,
		});
	});
});
