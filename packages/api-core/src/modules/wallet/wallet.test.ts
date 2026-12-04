import { describe, expect, test } from "bun:test";
import { createDbConnection } from "@workspace/db";
import { organization, user } from "@workspace/db/schema";
import { eq, inArray } from "drizzle-orm";
import { createWalletService } from "./service";

const databaseUrl = process.env.WALLET_TEST_DATABASE_URL;

describe.skipIf(!databaseUrl)("wallet ledger PostgreSQL integration", () => {
	async function withTestOrganizations<T>(
		fn: (ctx: {
			actorEmail: string;
			actorId: string;
			otherOrganizationId: string;
			organizationId: string;
			wallet: ReturnType<typeof createWalletService>;
		}) => Promise<T>
	): Promise<T> {
		if (!databaseUrl) {
			throw new Error("WALLET_TEST_DATABASE_URL is required");
		}
		const { close, db: database } = createDbConnection(databaseUrl);
		const wallet = createWalletService(database);
		const organizationId = crypto.randomUUID();
		const otherOrganizationId = crypto.randomUUID();
		const actorId = crypto.randomUUID();
		const actorEmail = `${actorId}@example.com`;
		try {
			await database.insert(organization).values([
				{ id: organizationId, name: "Wallet test" },
				{ id: otherOrganizationId, name: "Another wallet" },
			]);
			await database.insert(user).values({
				email: actorEmail,
				id: actorId,
				name: "Wallet test",
			});
			return await fn({
				actorEmail,
				actorId,
				organizationId,
				otherOrganizationId,
				wallet,
			});
		} finally {
			try {
				await database
					.delete(organization)
					.where(
						inArray(organization.id, [organizationId, otherOrganizationId])
					);
				await database.delete(user).where(eq(user.id, actorId));
			} finally {
				await close();
			}
		}
	}

	test("serializes concurrent grants, rejects mismatched replays, and maps missing org FK to 404", async () => {
		await withTestOrganizations(async ({ actorId, organizationId, wallet }) => {
			expect(await wallet.getWallet(organizationId)).toMatchObject({
				balance: 0,
				entries: [],
			});

			const grant = {
				actorId,
				credits: 3,
				operationId: crypto.randomUUID(),
				organizationId,
				reason: "Test grant",
			};
			const grants = await Promise.all([
				wallet.grantCredits(grant),
				wallet.grantCredits(grant),
			]);
			expect(grants.filter(({ applied }) => applied)).toHaveLength(1);
			expect(grants[0]?.entryId).toBe(grants[1]?.entryId);

			await expect(
				wallet.grantCredits({ ...grant, credits: 4 })
			).rejects.toMatchObject({ statusCode: 409 });

			await expect(
				wallet.grantCredits({
					...grant,
					operationId: crypto.randomUUID(),
					organizationId: "org_does_not_exist",
				})
			).rejects.toMatchObject({ statusCode: 404 });
		});
	});

	test("serializes concurrent spends, reversals, and binds charge lookup to operationId", async () => {
		await withTestOrganizations(
			async ({
				actorEmail,
				actorId,
				organizationId,
				otherOrganizationId,
				wallet,
			}) => {
				await wallet.grantCredits({
					actorId,
					credits: 3,
					operationId: crypto.randomUUID(),
					organizationId,
					reason: "Initial credits",
				});

				const spend = {
					actorId,
					operationId: crypto.randomUUID(),
					organizationId,
				};
				const competingSpend = {
					...spend,
					operationId: crypto.randomUUID(),
				};
				const spends = await Promise.allSettled([
					wallet.chargeWorkspaceBrief(spend),
					wallet.chargeWorkspaceBrief(competingSpend),
				]);
				const winnerIndex = spends.findIndex(
					({ status }) => status === "fulfilled"
				);
				const winner = spends[winnerIndex];
				const loser = spends[1 - winnerIndex];
				if (winner?.status !== "fulfilled" || loser?.status !== "rejected") {
					throw new Error("Exactly one spend must win");
				}
				expect(loser.reason).toMatchObject({ statusCode: 402 });

				const charged = winnerIndex === 0 ? spend : competingSpend;
				const uncharged = winnerIndex === 0 ? competingSpend : spend;
				expect((await wallet.getWallet(organizationId)).balance).toBe(0);
				await expect(
					wallet.chargeWorkspaceBrief(charged)
				).rejects.toMatchObject({ statusCode: 409 });
				expect(await wallet.getAiChargeStatus(charged)).toEqual({
					requestId: charged.operationId,
					status: "charged",
				});
				expect(await wallet.getAiChargeStatus(uncharged)).toEqual({
					requestId: null,
					status: "not_recorded",
				});
				expect(
					await wallet.getAiChargeStatus({
						...charged,
						actorId: crypto.randomUUID(),
					})
				).toEqual({ requestId: null, status: "not_recorded" });

				const reversal = {
					entryId: winner.value,
					organizationId,
					reason: "Confirmed failure",
				};
				await expect(
					wallet.reverseCharge({
						...reversal,
						organizationId: otherOrganizationId,
					})
				).rejects.toMatchObject({ statusCode: 404 });

				const reversals = await Promise.all([
					wallet.reverseCharge(reversal),
					wallet.reverseCharge(reversal),
				]);
				expect(reversals.filter(({ applied }) => applied)).toHaveLength(1);
				expect(await wallet.getAiChargeStatus(charged)).toEqual({
					requestId: charged.operationId,
					status: "reversed",
				});

				const restored = await wallet.getWallet(organizationId);
				expect(restored.balance).toBe(3);
				expect(restored.entries.map(({ delta }) => delta).sort()).toEqual([
					-3, 3, 3,
				]);
				expect(await wallet.getWallet(otherOrganizationId)).toMatchObject({
					balance: 0,
					entries: [],
				});

				// A declined spend can succeed with its original key after funding.
				await expect(
					wallet.chargeWorkspaceBrief(uncharged)
				).resolves.toBeString();

				expect(
					await wallet.findChargesByRequestId(
						organizationId,
						charged.operationId
					)
				).toMatchObject([
					{
						actorEmail,
						actorId,
						entryId: winner.value,
						reversalEntryId: reversals[0].entryId,
					},
				]);
				expect(
					await wallet.findChargesByRequestId(
						otherOrganizationId,
						charged.operationId
					)
				).toEqual([]);
			}
		);
	});
});
