import { describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { PgDialect, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import {
	getActiveOrgContext,
	requireActiveOrgId,
	scopedWhere,
	withActiveOrg,
	withOrg,
} from "./tenant";

const TENANT_A = "org_tenant_a";

const widget = pgTable("widget", {
	id: text("id").primaryKey(),
	organizationId: text("organization_id").notNull(),
	deletedAt: timestamp("deleted_at"),
});

const dialect = new PgDialect();

function contextWith(variables: Record<string, unknown>) {
	return { get: (key: string) => variables[key] };
}

describe("tenant query helpers", () => {
	test("scopedWhere always binds organization_id to the given tenant", () => {
		const query = dialect.sqlToQuery(scopedWhere(widget, TENANT_A));

		expect(query.sql).toContain('"organization_id" = $1');
		expect(query.params).toEqual([TENANT_A]);
	});

	test("withOrg keeps the tenant predicate even when targeting another tenant's record id", () => {
		const query = dialect.sqlToQuery(
			withOrg(widget, TENANT_A, eq(widget.id, "record_owned_by_tenant_b"))
		);

		expect(query.sql).toContain('"organization_id" = $1');
		expect(query.sql).toContain('"id" = $2');
		expect(query.sql).toContain(" and ");
		expect(query.params).toEqual([TENANT_A, "record_owned_by_tenant_b"]);
	});

	test("withActiveOrg also excludes soft-deleted rows", () => {
		const query = dialect.sqlToQuery(withActiveOrg(widget, TENANT_A));

		expect(query.sql).toContain('"organization_id" = $1');
		expect(query.sql).toContain('"deleted_at" is null');
	});

	test("helpers refuse to build an unscoped predicate", () => {
		expect(() => scopedWhere(widget, undefined)).toThrow(
			"Valid organization ID is required"
		);
		expect(() => withOrg(widget, "")).toThrow(
			"Valid organization ID is required"
		);
	});
});

describe("session tenant context", () => {
	test("requireActiveOrgId reads only the verified session", () => {
		expect(
			requireActiveOrgId(
				contextWith({ session: { activeOrganizationId: TENANT_A } })
			)
		).toBe(TENANT_A);
		expect(() => requireActiveOrgId(contextWith({ session: null }))).toThrow(
			"Valid organization ID is required"
		);
	});

	test.each([
		{ user: null },
		{ user: { id: "other" } },
		{ user: { id: "   " } },
	])("rejects missing or inconsistent authenticated users (%j)", ({ user }) => {
		const session = { activeOrganizationId: TENANT_A, userId: "user_a" };
		expect(() => getActiveOrgContext(contextWith({ session, user }))).toThrow(
			"Authentication required"
		);
	});

	test("getActiveOrgContext requires an authenticated user", () => {
		expect(
			getActiveOrgContext(
				contextWith({
					session: { activeOrganizationId: TENANT_A },
					user: { id: "user_a" },
				})
			)
		).toEqual({ organizationId: TENANT_A, userId: "user_a" });

		expect(() =>
			getActiveOrgContext(
				contextWith({ session: { activeOrganizationId: TENANT_A } })
			)
		).toThrow("Authentication required");
	});
});
