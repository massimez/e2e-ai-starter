import { expect, test } from "bun:test";
import { sql } from "drizzle-orm";
import { createDbConnection } from "../src";

const databaseUrl = process.env.DB_MIGRATION_TEST_DATABASE_URL;

test.skipIf(!databaseUrl)(
	"audit migrations install the immutability trigger and retention function",
	async () => {
		if (!databaseUrl) {
			throw new Error("DB_MIGRATION_TEST_DATABASE_URL is required");
		}

		const { close, db } = createDbConnection(databaseUrl);
		try {
			const [objects] = await db.execute(sql`
				SELECT
					EXISTS (
						SELECT 1 FROM pg_catalog.pg_trigger
						WHERE tgrelid = 'public.audit_log'::regclass
							AND tgname = 'audit_log_immutability_trigger'
							AND tgenabled <> 'D'
					) AS "triggerEnabled",
					to_regprocedure('public.prune_expired_audit_logs(integer)') IS NOT NULL
						AS "retentionFunctionExists"
			`);

			expect(objects).toEqual({
				retentionFunctionExists: true,
				triggerEnabled: true,
			});
		} finally {
			await close();
		}
	}
);
