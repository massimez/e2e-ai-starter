import { afterEach, describe, expect, mock, spyOn, test } from "bun:test";
import { createDbConnection, type Database } from "@workspace/db";
import { organization, user } from "@workspace/db/schema";
import { eq, inArray } from "drizzle-orm";
import { notificationService } from "../notification/service";
import { aiUsageQuerySchema, updateWalletLimitsSchema } from "./schema";
import { createWalletService } from "./service";

const databaseUrl = process.env.WALLET_TEST_DATABASE_URL;
const LOW_BALANCE_DEDUPE_KEY_PATTERN = /^low-balance:org_1:\d{4}-\d{2}-\d{2}$/u;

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

describe("wallet spend limits, low-balance alerts, and usage tracking", () => {
	afterEach(() => {
		mock.restore();
	});

	test("validates wallet limit and AI usage query schemas", () => {
		expect(updateWalletLimitsSchema.safeParse({}).success).toBe(false);
		expect(
			updateWalletLimitsSchema.safeParse({ monthlySpendLimit: -1 }).success
		).toBe(false);
		expect(
			updateWalletLimitsSchema.parse({
				lowBalanceThreshold: 10,
				monthlySpendLimit: null,
			})
		).toEqual({ lowBalanceThreshold: 10, monthlySpendLimit: null });

		expect(aiUsageQuerySchema.parse({})).toEqual({ days: 30 });
		expect(aiUsageQuerySchema.safeParse({ days: 0 }).success).toBe(false);
		expect(aiUsageQuerySchema.safeParse({ days: 400 }).success).toBe(false);
	});

	test("assertWithinAiBudget blocks requests once monthlySpendLimit is reached", async () => {
		let selectCall = 0;
		const fakeDb = {
			select: () => ({
				from: () => ({
					where: () => {
						selectCall += 1;
						if (selectCall === 1) {
							return {
								limit: () => Promise.resolve([{ monthlySpendLimit: 10 }]),
							};
						}
						return Promise.resolve([{ spent: 10 }]);
					},
				}),
			}),
		} as unknown as Database;

		const wallet = createWalletService(fakeDb);
		await expect(wallet.assertWithinAiBudget("org_1")).rejects.toMatchObject({
			code: "MONTHLY_SPEND_LIMIT_REACHED",
			statusCode: 402,
		});
	});

	test("chargeWorkspaceBrief triggers deduplicated low-balance alert when balance drops to threshold", async () => {
		const notifySpy = spyOn(
			notificationService,
			"sendToOrganizationAdmins"
		).mockResolvedValue(undefined);

		const fakeTx = {
			insert: () => ({
				values: () => ({
					onConflictDoNothing: () => ({
						returning: () => Promise.resolve([{ id: "entry_1" }]),
					}),
				}),
			}),
			select: () => ({
				from: () => ({
					where: () => ({
						for: () =>
							Promise.resolve([
								{
									balance: 8,
									lowBalanceThreshold: 5,
									monthlySpendLimit: null,
									organizationId: "org_1",
								},
							]),
					}),
				}),
			}),
			update: () => ({
				set: () => ({
					where: () => Promise.resolve(),
				}),
			}),
		};
		const fakeDb = {
			transaction: (fn: (tx: unknown) => Promise<unknown>) => fn(fakeTx),
		} as unknown as Database;

		const wallet = createWalletService(fakeDb);
		const entryId = await wallet.chargeWorkspaceBrief({
			actorId: "user_1",
			operationId: "550e8400-e29b-41d4-a716-446655440000",
			organizationId: "org_1",
		});

		expect(entryId).toBe("entry_1");
		expect(notifySpy).toHaveBeenCalledTimes(1);
		const [orgId, payload, options] = notifySpy.mock.calls[0] ?? [];
		expect(orgId).toBe("org_1");
		expect(payload).toMatchObject({
			category: "billing",
			data: { balance: 5, lowBalanceThreshold: 5 },
			type: "low_balance",
		});
		expect(options?.dedupeKey).toMatch(LOW_BALANCE_DEDUPE_KEY_PATTERN);
		expect(options?.dedupeTtlMs).toBe(86_400_000);
	});

	test("chargeWorkspaceBrief allows spend equal to monthlySpendLimit and blocks when exceeded", async () => {
		let txMonthlySpent = 3;
		const fakeTx = {
			insert: () => ({
				values: () => ({
					onConflictDoNothing: () => ({
						returning: () => Promise.resolve([{ id: "entry_limit_1" }]),
					}),
				}),
			}),
			select: () => ({
				from: () => ({
					where: () => ({
						for: () =>
							Promise.resolve([
								{
									balance: 10,
									lowBalanceThreshold: null,
									monthlySpendLimit: 3,
									organizationId: "org_1",
								},
							]),
						// biome-ignore lint/suspicious/noThenProperty: simulates Drizzle select().from().where() promise
						then: (resolve: (value: Array<{ spent: number }>) => void) =>
							resolve([{ spent: txMonthlySpent }]),
					}),
				}),
			}),
			update: () => ({
				set: () => ({
					where: () => Promise.resolve(),
				}),
			}),
		};
		const fakeDb = {
			transaction: (fn: (tx: unknown) => Promise<unknown>) => fn(fakeTx),
		} as unknown as Database;

		const wallet = createWalletService(fakeDb);
		// Spending 3 when limit is 3 (tx already includes the inserted 3) must succeed
		expect(
			await wallet.chargeWorkspaceBrief({
				actorId: "user_1",
				operationId: "550e8400-e29b-41d4-a716-446655440001",
				organizationId: "org_1",
			})
		).toBe("entry_limit_1");

		// Next charge brings tx monthly total to 6 > 3 -> rejected with 402
		txMonthlySpent = 6;
		await expect(
			wallet.chargeWorkspaceBrief({
				actorId: "user_1",
				operationId: "550e8400-e29b-41d4-a716-446655440002",
				organizationId: "org_1",
			})
		).rejects.toMatchObject({
			code: "MONTHLY_SPEND_LIMIT_REACHED",
			statusCode: 402,
		});
	});

	test("recordAiUsage clamps negative and NaN token values to zero", async () => {
		const inserted: unknown[] = [];
		const fakeDb = {
			insert: () => ({
				values: (row: unknown) => {
					inserted.push(row);
					return Promise.resolve();
				},
			}),
		} as unknown as Database;

		const wallet = createWalletService(fakeDb);
		await wallet.recordAiUsage({
			creditsCharged: -2,
			inputTokens: Number.NaN,
			model: "openai/gpt-4o-mini",
			operation: "chat",
			organizationId: "org_1",
			outputTokens: 42.9,
			userId: "user_1",
		});

		expect(inserted).toEqual([
			{
				creditsCharged: 0,
				inputTokens: 0,
				model: "openai/gpt-4o-mini",
				operation: "chat",
				organizationId: "org_1",
				outputTokens: 42,
				requestId: null,
				totalTokens: 42,
				userId: "user_1",
			},
		]);
	});
});
