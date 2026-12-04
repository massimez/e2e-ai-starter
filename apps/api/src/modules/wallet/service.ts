import { type Database, db } from "@workspace/db";
import {
	organization,
	user,
	walletEntry,
	workspaceWallet,
} from "@workspace/db/schema";
import { and, desc, eq, lt, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import {
	AppError,
	ConflictError,
	isPgErrorCode,
	NotFoundError,
} from "../../lib/errors";

const WORKSPACE_BRIEF_CREDIT_COST = 3;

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
	input: WalletEntryInput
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
		return { applied: false, entryId: existing.id };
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
	return { applied: true, entryId: inserted.id };
}

async function postEntryInTx(tx: WalletTransaction, input: WalletEntryInput) {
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
	return await applyEntryInTx(tx, wallet, input);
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
	// One snapshot keeps the balance and recent entries consistent during writes.
	return await database.transaction(
		async (tx) => {
			const [wallet] = await tx
				.select({ balance: workspaceWallet.balance })
				.from(organization)
				.leftJoin(
					workspaceWallet,
					eq(workspaceWallet.organizationId, organization.id)
				)
				.where(eq(organization.id, organizationId));
			if (!wallet) {
				throw new NotFoundError("Organization");
			}
			const entries = await tx
				.select({
					createdAt: walletEntry.createdAt,
					delta: walletEntry.delta,
					id: walletEntry.id,
					kind: walletEntry.kind,
				})
				.from(walletEntry)
				.where(eq(walletEntry.organizationId, organizationId))
				.orderBy(desc(walletEntry.createdAt), desc(walletEntry.id))
				.limit(20);
			return {
				balance: wallet.balance ?? 0,
				entries,
				prices: { workspace_brief: WORKSPACE_BRIEF_CREDIT_COST },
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
		return await database.transaction((tx) =>
			postEntryInTx(tx, {
				actorId: params.actorId,
				delta: params.credits,
				kind: "grant",
				operationKey: `grant:${params.operationId}`,
				organizationId: params.organizationId,
				reason: params.reason,
			})
		);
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
	}
) {
	const entry = await database.transaction((tx) =>
		postEntryInTx(tx, {
			actorId: params.actorId,
			delta: -WORKSPACE_BRIEF_CREDIT_COST,
			kind: "workspace_brief",
			operationKey: SPEND_OPERATION_PREFIX + params.operationId,
			organizationId: params.organizationId,
			requestId: params.operationId,
		})
	);
	if (!entry.applied) {
		throw new ConflictError("This AI request was already charged or reversed", {
			code: "AI_REQUEST_ALREADY_CHARGED",
		});
	}
	return entry.entryId;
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
		return { ...entry, credits: -charge.delta };
	});
}

export function createWalletService(database: Database = db) {
	return {
		getAiChargeStatus: getAiChargeStatus.bind(null, database),
		findChargesByRequestId: findChargesByRequestId.bind(null, database),
		getWallet: getWallet.bind(null, database),
		grantCredits: grantCredits.bind(null, database),
		chargeWorkspaceBrief: chargeWorkspaceBrief.bind(null, database),
		reverseCharge: reverseCharge.bind(null, database),
	};
}

export type WalletService = ReturnType<typeof createWalletService>;

export const walletService = createWalletService();
