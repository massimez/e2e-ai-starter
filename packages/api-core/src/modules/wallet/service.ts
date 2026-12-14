import { type Database, db } from "@workspace/db";
import {
	organization,
	user,
	walletEntry,
	workspaceWallet,
} from "@workspace/db/schema";
import { logWarning } from "@workspace/shared/logger";
import { and, desc, eq, lt, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import {
	AppError,
	ConflictError,
	isPgErrorCode,
	NotFoundError,
} from "../../lib/errors";
import type { PlatformSettings } from "../admin/settings/schema";
import { getPlatformSettingsWithFallback } from "../admin/settings/service";
import { notificationService } from "../notification/service";
import type { UpdateWalletLimitsInput } from "./schema";
import { getAiUsageSummary, getMonthlyAiSpent, recordAiUsage } from "./usage";

export type { RecordAiUsageInput } from "./usage";

export const WORKSPACE_BRIEF_CREDIT_COST = 3;
const MS_PER_HOUR = 60 * 60 * 1000;

type WalletEntryInput = Pick<
	typeof walletEntry.$inferInsert,
	| "actorId"
	| "delta"
	| "kind"
	| "operationKey"
	| "organizationId"
	| "reason"
	| "requestId"
>;

type WalletTransaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

export type WalletTx = WalletTransaction;

export const MAX_WALLET_BALANCE = 2_147_483_647;
const SPEND_OPERATION_PREFIX = "spend:";
const REVERSAL_OPERATION_PREFIX = "reversal:";
const PURCHASE_OPERATION_PREFIX = "purchase:";
const reversalEntry = alias(walletEntry, "reversal_entry");

function reversalJoinCondition() {
	return and(
		eq(reversalEntry.organizationId, walletEntry.organizationId),
		eq(
			reversalEntry.operationKey,
			sql`${REVERSAL_OPERATION_PREFIX}::text || ${walletEntry.id}::text`
		)
	);
}

function insufficientCredits() {
	return new AppError(
		"This workspace has insufficient AI credits. Contact your platform administrator.",
		402,
		"INSUFFICIENT_CREDITS"
	);
}

function monthlySpendLimitReached() {
	return new AppError(
		"This workspace has reached its monthly AI spend limit.",
		{
			code: "MONTHLY_SPEND_LIMIT_REACHED",
			exposeMessage: true,
			statusCode: 402,
		}
	);
}

function notifyLowBalanceIfNeeded(
	organizationId: string,
	balance: number,
	lowBalanceThreshold: number | null,
	cooldownHours: number
): void {
	if (lowBalanceThreshold === null || balance > lowBalanceThreshold) {
		return;
	}
	const unit = balance === 1 ? "credit" : "credits";
	void notificationService
		.sendToOrganizationAdmins(
			organizationId,
			{
				category: "billing",
				content: `Your workspace has ${balance} AI ${unit} remaining (alert threshold: ${lowBalanceThreshold}).`,
				data: { balance, lowBalanceThreshold },
				organizationId,
				title: "Workspace AI credits are running low",
				type: "low_balance",
			},
			{
				dedupeKey: `low-balance:${organizationId}`,
				dedupeTtlMs: cooldownHours * MS_PER_HOUR,
			}
		)
		.catch((error) => {
			logWarning("WalletService", "Failed to enqueue low-balance alert", {
				balance,
				error: error instanceof Error ? error.message : String(error),
				organizationId,
			});
		});
}

async function lockWalletForUpdate(
	tx: WalletTransaction,
	organizationId: string,
	createIfMissing: boolean
) {
	const [existingWallet] = await tx
		.select()
		.from(workspaceWallet)
		.where(eq(workspaceWallet.organizationId, organizationId))
		.for("update");
	if (existingWallet || !createIfMissing) {
		return existingWallet ?? null;
	}

	await tx
		.insert(workspaceWallet)
		.values({ organizationId })
		.onConflictDoNothing({ target: workspaceWallet.organizationId });

	const [createdWallet] = await tx
		.select()
		.from(workspaceWallet)
		.where(eq(workspaceWallet.organizationId, organizationId))
		.for("update");
	return createdWallet ?? null;
}

async function applyEntryInTx(
	tx: WalletTransaction,
	wallet: typeof workspaceWallet.$inferSelect,
	input: WalletEntryInput,
	defaultMonthlySpendLimit: number | null = null
) {
	const entryId = crypto.randomUUID();
	const [inserted] = await tx
		.insert(walletEntry)
		.values({ ...input, id: entryId })
		.onConflictDoNothing({
			target: [walletEntry.organizationId, walletEntry.operationKey],
		})
		.returning({ id: walletEntry.id });

	if (!inserted) {
		const [existing] = await tx
			.select({
				delta: walletEntry.delta,
				id: walletEntry.id,
				reason: walletEntry.reason,
			})
			.from(walletEntry)
			.where(
				and(
					eq(walletEntry.organizationId, input.organizationId),
					eq(walletEntry.operationKey, input.operationKey)
				)
			);
		if (!existing) {
			throw new AppError("Failed to record wallet ledger entry", 500);
		}
		if (
			input.kind === "grant" &&
			(existing.delta !== input.delta || existing.reason !== input.reason)
		) {
			throw new ConflictError(
				"This idempotency key was already used for a different grant"
			);
		}
		return {
			applied: false,
			balance: wallet.balance,
			entryId: existing.id,
			lowBalanceThreshold: wallet.lowBalanceThreshold,
		};
	}

	const effectiveMonthlyLimit =
		wallet.monthlySpendLimit ?? defaultMonthlySpendLimit;
	if (input.kind === "workspace_brief" && effectiveMonthlyLimit !== null) {
		// `getMonthlyAiSpent` runs inside `tx` after inserting the new row, so it already includes `input.delta`.
		const monthlySpent = await getMonthlyAiSpent(tx, input.organizationId);
		if (monthlySpent > effectiveMonthlyLimit) {
			throw monthlySpendLimitReached();
		}
	}

	const balance = wallet.balance + input.delta;
	if (balance < 0) {
		throw insufficientCredits();
	}
	if (balance > MAX_WALLET_BALANCE) {
		throw new ConflictError(
			"The workspace wallet has reached its credit limit"
		);
	}

	await tx
		.update(workspaceWallet)
		.set({ balance })
		.where(eq(workspaceWallet.organizationId, input.organizationId));
	return {
		applied: true,
		balance,
		entryId: inserted.id,
		lowBalanceThreshold: wallet.lowBalanceThreshold,
	};
}

async function postEntryInTx(
	tx: WalletTransaction,
	input: WalletEntryInput,
	defaultMonthlySpendLimit: number | null = null
) {
	const createIfMissing = input.kind === "grant" || input.kind === "purchase";
	const wallet = await lockWalletForUpdate(
		tx,
		input.organizationId,
		createIfMissing
	);
	if (!wallet) {
		throw input.delta < 0
			? insufficientCredits()
			: new NotFoundError("Workspace wallet");
	}
	return await applyEntryInTx(tx, wallet, input, defaultMonthlySpendLimit);
}

export async function creditPurchaseInTx(
	tx: WalletTransaction,
	params: {
		actorId?: string | null;
		credits: number;
		orderId: string;
		organizationId: string;
		reason: string;
	}
) {
	return await postEntryInTx(tx, {
		actorId: params.actorId ?? null,
		delta: params.credits,
		kind: "purchase",
		operationKey: PURCHASE_OPERATION_PREFIX + params.orderId.toLowerCase(),
		organizationId: params.organizationId,
		reason: params.reason,
	});
}

export async function clawbackCreditsInTx(
	tx: WalletTransaction,
	params: {
		credits: number;
		operationKey: string;
		organizationId: string;
		reason: string;
	}
): Promise<{
	applied: boolean;
	clawedBack: number;
	entryId: string | null;
	shortfall: number;
}> {
	const wallet = await lockWalletForUpdate(tx, params.organizationId, false);
	if (!wallet) {
		return {
			applied: true,
			clawedBack: 0,
			entryId: null,
			shortfall: params.credits,
		};
	}

	const clawedBack = Math.min(wallet.balance, params.credits);
	const shortfall = params.credits - clawedBack;
	if (clawedBack <= 0) {
		const [existing] = await tx
			.select({ delta: walletEntry.delta, id: walletEntry.id })
			.from(walletEntry)
			.where(
				and(
					eq(walletEntry.organizationId, params.organizationId),
					eq(walletEntry.operationKey, params.operationKey)
				)
			);
		if (existing) {
			const alreadyClawedBack = Math.abs(existing.delta);
			return {
				applied: false,
				clawedBack: alreadyClawedBack,
				entryId: existing.id,
				shortfall: Math.max(0, params.credits - alreadyClawedBack),
			};
		}
		return { applied: true, clawedBack: 0, entryId: null, shortfall };
	}

	const [inserted] = await tx
		.insert(walletEntry)
		.values({
			actorId: null,
			delta: -clawedBack,
			id: crypto.randomUUID(),
			kind: "refund_clawback",
			operationKey: params.operationKey,
			organizationId: params.organizationId,
			reason: params.reason,
		})
		.onConflictDoNothing({
			target: [walletEntry.organizationId, walletEntry.operationKey],
		})
		.returning({ id: walletEntry.id });

	if (!inserted) {
		const [existing] = await tx
			.select({ delta: walletEntry.delta, id: walletEntry.id })
			.from(walletEntry)
			.where(
				and(
					eq(walletEntry.organizationId, params.organizationId),
					eq(walletEntry.operationKey, params.operationKey)
				)
			);
		if (!existing) {
			throw new AppError("Failed to record wallet clawback entry", 500);
		}
		const alreadyClawedBack = Math.abs(existing.delta);
		return {
			applied: false,
			clawedBack: alreadyClawedBack,
			entryId: existing.id,
			shortfall: Math.max(0, params.credits - alreadyClawedBack),
		};
	}

	await tx
		.update(workspaceWallet)
		.set({ balance: wallet.balance - clawedBack })
		.where(eq(workspaceWallet.organizationId, params.organizationId));

	return { applied: true, clawedBack, entryId: inserted.id, shortfall };
}

async function getAiChargeStatus(
	database: Database,
	params: {
		actorId: string;
		operationId: string;
		organizationId: string;
	}
) {
	const [charge] = await database
		.select({
			requestId: walletEntry.requestId,
			reversalEntryId: reversalEntry.id,
		})
		.from(walletEntry)
		.leftJoin(reversalEntry, reversalJoinCondition())
		.where(
			and(
				eq(walletEntry.organizationId, params.organizationId),
				eq(walletEntry.kind, "workspace_brief"),
				lt(walletEntry.delta, 0),
				eq(
					walletEntry.operationKey,
					SPEND_OPERATION_PREFIX + params.operationId
				),
				eq(walletEntry.actorId, params.actorId)
			)
		)
		.limit(1);
	if (!charge) {
		return { requestId: null, status: "not_recorded" } as const;
	}
	return {
		requestId: charge.requestId,
		status: charge.reversalEntryId ? "reversed" : "charged",
	} as const;
}

async function findChargesByRequestId(
	database: Database,
	organizationId: string,
	requestId: string
) {
	return await database
		.select({
			actorEmail: user.email,
			actorId: walletEntry.actorId,
			createdAt: walletEntry.createdAt,
			delta: walletEntry.delta,
			entryId: walletEntry.id,
			requestId: walletEntry.requestId,
			reversalEntryId: reversalEntry.id,
		})
		.from(walletEntry)
		.leftJoin(user, eq(user.id, walletEntry.actorId))
		.leftJoin(reversalEntry, reversalJoinCondition())
		.where(
			and(
				eq(walletEntry.organizationId, organizationId),
				eq(walletEntry.kind, "workspace_brief"),
				lt(walletEntry.delta, 0),
				eq(walletEntry.requestId, requestId)
			)
		)
		.orderBy(desc(walletEntry.createdAt), desc(walletEntry.id))
		.limit(50);
}

async function getWallet(database: Database, organizationId: string) {
	const settings = await getPlatformSettingsWithFallback(database);
	// One snapshot keeps the balance and recent entries consistent during writes.
	return await database.transaction(
		async (tx) => {
			const [wallet] = await tx
				.select({
					balance: workspaceWallet.balance,
					lowBalanceThreshold: workspaceWallet.lowBalanceThreshold,
					monthlySpendLimit: workspaceWallet.monthlySpendLimit,
				})
				.from(organization)
				.leftJoin(
					workspaceWallet,
					eq(workspaceWallet.organizationId, organization.id)
				)
				.where(eq(organization.id, organizationId));
			if (!wallet) {
				throw new NotFoundError("Organization");
			}
			const [entries, monthlySpent] = await Promise.all([
				tx
					.select({
						createdAt: walletEntry.createdAt,
						delta: walletEntry.delta,
						id: walletEntry.id,
						kind: walletEntry.kind,
					})
					.from(walletEntry)
					.where(eq(walletEntry.organizationId, organizationId))
					.orderBy(desc(walletEntry.createdAt), desc(walletEntry.id))
					.limit(20),
				getMonthlyAiSpent(tx, organizationId),
			]);
			return {
				balance: wallet.balance ?? 0,
				entries,
				limits: {
					lowBalanceThreshold: wallet.lowBalanceThreshold ?? null,
					monthlySpendLimit: wallet.monthlySpendLimit ?? null,
					monthlySpent,
				},
				prices: { workspace_brief: settings.workspaceBriefCreditCost },
			};
		},
		{ accessMode: "read only", isolationLevel: "repeatable read" }
	);
}

async function grantCredits(
	database: Database,
	params: {
		actorId: string;
		credits: number;
		operationId: string;
		organizationId: string;
		reason: string;
	}
) {
	try {
		const entry = await database.transaction((tx) =>
			postEntryInTx(tx, {
				actorId: params.actorId,
				delta: params.credits,
				kind: "grant",
				operationKey: `grant:${params.operationId}`,
				organizationId: params.organizationId,
				reason: params.reason,
			})
		);
		return { applied: entry.applied, entryId: entry.entryId };
	} catch (error) {
		if (isPgErrorCode(error, "23503")) {
			throw new NotFoundError("Organization or grant actor", {
				cause: error,
			});
		}
		throw error;
	}
}

async function chargeWorkspaceBrief(
	database: Database,
	params: {
		actorId: string;
		operationId: string;
		organizationId: string;
	},
	settingsOverride?: PlatformSettings
) {
	const settings =
		settingsOverride ?? (await getPlatformSettingsWithFallback(database));
	const entry = await database.transaction((tx) =>
		postEntryInTx(
			tx,
			{
				actorId: params.actorId,
				delta: -settings.workspaceBriefCreditCost,
				kind: "workspace_brief",
				operationKey: SPEND_OPERATION_PREFIX + params.operationId,
				organizationId: params.organizationId,
				requestId: params.operationId,
			},
			settings.defaultMonthlySpendLimit
		)
	);
	if (!entry.applied) {
		throw new ConflictError("This AI request was already charged or reversed", {
			code: "AI_REQUEST_ALREADY_CHARGED",
		});
	}
	notifyLowBalanceIfNeeded(
		params.organizationId,
		entry.balance,
		entry.lowBalanceThreshold ?? settings.defaultLowBalanceThreshold,
		settings.lowBalanceCooldownHours
	);
	return entry.entryId;
}

async function assertWithinAiBudget(
	database: Database,
	organizationId: string,
	plannedCredits = 0
): Promise<void> {
	const [wallet, settings] = await Promise.all([
		database
			.select({ monthlySpendLimit: workspaceWallet.monthlySpendLimit })
			.from(workspaceWallet)
			.where(eq(workspaceWallet.organizationId, organizationId))
			.limit(1)
			.then((rows) => rows[0]),
		getPlatformSettingsWithFallback(database),
	]);
	const effectiveLimit =
		wallet?.monthlySpendLimit ?? settings.defaultMonthlySpendLimit;
	if (effectiveLimit === null) {
		return;
	}
	const monthlySpent = await getMonthlyAiSpent(database, organizationId);
	const exceeds =
		plannedCredits > 0
			? monthlySpent + plannedCredits > effectiveLimit
			: monthlySpent >= effectiveLimit;
	if (exceeds) {
		throw monthlySpendLimitReached();
	}
}

async function updateWalletLimits(
	database: Database,
	organizationId: string,
	input: UpdateWalletLimitsInput
) {
	try {
		return await database.transaction(async (tx) => {
			const wallet = await lockWalletForUpdate(tx, organizationId, true);
			if (!wallet) {
				throw new NotFoundError("Organization");
			}
			const lowBalanceThreshold =
				input.lowBalanceThreshold === undefined
					? wallet.lowBalanceThreshold
					: input.lowBalanceThreshold;
			const monthlySpendLimit =
				input.monthlySpendLimit === undefined
					? wallet.monthlySpendLimit
					: input.monthlySpendLimit;

			await tx
				.update(workspaceWallet)
				.set({ lowBalanceThreshold, monthlySpendLimit })
				.where(eq(workspaceWallet.organizationId, organizationId));

			const monthlySpent = await getMonthlyAiSpent(tx, organizationId);
			return {
				lowBalanceThreshold,
				monthlySpendLimit,
				monthlySpent,
			};
		});
	} catch (error) {
		if (isPgErrorCode(error, "23503")) {
			throw new NotFoundError("Organization", { cause: error });
		}
		throw error;
	}
}

async function reverseCharge(
	database: Database,
	params: {
		actorId?: string;
		entryId: string;
		organizationId: string;
		reason: string;
	}
) {
	return await database.transaction(async (tx) => {
		const wallet = await lockWalletForUpdate(tx, params.organizationId, false);
		if (!wallet) {
			throw new NotFoundError("Wallet charge");
		}

		const [charge] = await tx
			.select({ delta: walletEntry.delta })
			.from(walletEntry)
			.where(
				and(
					eq(walletEntry.organizationId, params.organizationId),
					eq(walletEntry.id, params.entryId),
					eq(walletEntry.kind, "workspace_brief"),
					lt(walletEntry.delta, 0)
				)
			);
		if (!charge) {
			throw new NotFoundError("Wallet charge");
		}

		const entry = await applyEntryInTx(tx, wallet, {
			actorId: params.actorId,
			delta: -charge.delta,
			kind: "reversal",
			operationKey: REVERSAL_OPERATION_PREFIX + params.entryId.toLowerCase(),
			organizationId: params.organizationId,
			reason: params.reason,
		});
		return {
			applied: entry.applied,
			credits: -charge.delta,
			entryId: entry.entryId,
		};
	});
}

export function createWalletService(database: Database = db) {
	return {
		assertWithinAiBudget: assertWithinAiBudget.bind(null, database),
		chargeWorkspaceBrief: chargeWorkspaceBrief.bind(null, database),
		findChargesByRequestId: findChargesByRequestId.bind(null, database),
		getAiChargeStatus: getAiChargeStatus.bind(null, database),
		getAiUsageSummary: getAiUsageSummary.bind(null, database),
		getWallet: getWallet.bind(null, database),
		getWorkspaceBriefCost: async () =>
			(await getPlatformSettingsWithFallback(database))
				.workspaceBriefCreditCost,
		grantCredits: grantCredits.bind(null, database),
		recordAiUsage: recordAiUsage.bind(null, database),
		reverseCharge: reverseCharge.bind(null, database),
		updateWalletLimits: updateWalletLimits.bind(null, database),
	};
}

export type WalletService = ReturnType<typeof createWalletService>;

export const walletService = createWalletService();
