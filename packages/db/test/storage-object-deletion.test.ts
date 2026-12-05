import { expect, test } from "bun:test";
import { eq, inArray, sql } from "drizzle-orm";
import { createDbConnection } from "../src";
import { organization, storageObjectDeletions, uploads } from "../src/schema";

const databaseUrl = process.env.DB_MIGRATION_TEST_DATABASE_URL;

test.skipIf(!databaseUrl)(
	"workspace deletion and object cleanup roll back together",
	async () => {
		if (!databaseUrl) {
			throw new Error("DB_MIGRATION_TEST_DATABASE_URL is required");
		}

		const { close, db } = createDbConnection(databaseUrl);
		const organizationId = crypto.randomUUID();
		const pendingId = crypto.randomUUID();
		const committedId = crypto.randomUUID();
		const expiresAt = new Date(Date.now() + 10 * 60_000);
		const rollback = new Error("Rollback storage test transaction");

		try {
			await expect(
				db.transaction(async (tx) => {
					await tx
						.insert(organization)
						.values({ id: organizationId, name: "Storage cleanup test" });
					await tx.insert(uploads).values([
						{
							bucket: "test-bucket",
							expiresAt,
							fileKey: `${organizationId}/pending`,
							id: pendingId,
							organizationId,
							status: "pending",
						},
						{
							bucket: "test-bucket",
							fileKey: `${organizationId}/committed`,
							id: committedId,
							organizationId,
							status: "committed",
						},
					]);

					const deletionJobs = () =>
						tx
							.select({
								dueAt: storageObjectDeletions.dueAt,
								dueNow: sql<boolean>`${storageObjectDeletions.dueAt} = now()`,
								uploadId: storageObjectDeletions.uploadId,
							})
							.from(storageObjectDeletions)
							.where(
								inArray(storageObjectDeletions.uploadId, [
									pendingId,
									committedId,
								])
							);

					await expect(
						tx.transaction(async (savepoint) => {
							await savepoint
								.delete(organization)
								.where(eq(organization.id, organizationId));
							throw rollback;
						})
					).rejects.toBe(rollback);

					const remainingUploads = await tx
						.select({ id: uploads.id })
						.from(uploads)
						.where(eq(uploads.organizationId, organizationId));
					expect(remainingUploads).toHaveLength(2);
					expect(await deletionJobs()).toEqual([]);

					await tx
						.delete(organization)
						.where(eq(organization.id, organizationId));
					expect(await deletionJobs()).toEqual(
						expect.arrayContaining([
							{ dueAt: expiresAt, dueNow: false, uploadId: pendingId },
							expect.objectContaining({ dueNow: true, uploadId: committedId }),
						])
					);

					throw rollback;
				})
			).rejects.toBe(rollback);
		} finally {
			await close();
		}
	}
);
