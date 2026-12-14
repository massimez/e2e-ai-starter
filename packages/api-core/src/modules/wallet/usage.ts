import type { Database } from "@workspace/db";
import {
	aiUsageEvent,
	organization,
	walletEntry,
	workspaceWallet,
} from "@workspace/db/schema";
import { and, desc, eq, gte, inArray, sql } from "drizzle-orm";
import { NotFoundError } from "../../lib/errors";

export const MS_PER_DAY = 24 * 60 * 60 * 1000;

export interface RecordAiUsageInput {
	readonly creditsCharged?: number;
	readonly inputTokens?: number;
	readonly model: string;
	readonly operation: "chat" | "workspace_brief";
	readonly organizationId: string;
	readonly outputTokens?: number;
	readonly requestId?: string | null;
	readonly totalTokens?: number;
	readonly userId?: string | null;
}

function getUtcMonthStart(now = new Date()): Date {
	return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

function sanitizeCount(value: number | undefined): number {
	if (value === undefined || !Number.isFinite(value)) {
		return 0;
	}
	return Math.max(0, Math.trunc(value));
}

export async function getMonthlyAiSpent(
	executor: Pick<Database, "select">,
	organizationId: string,
	now = new Date()
): Promise<number> {
	const [row] = await executor
		.select({
			spent: sql<number>`coalesce(sum(-${walletEntry.delta}), 0)`,
		})
		.from(walletEntry)
		.where(
			and(
				eq(walletEntry.organizationId, organizationId),
				inArray(walletEntry.kind, ["workspace_brief", "reversal"]),
				gte(walletEntry.createdAt, getUtcMonthStart(now))
			)
		);
	return Math.max(0, Number(row?.spent ?? 0));
}

export async function recordAiUsage(
	database: Database,
	input: RecordAiUsageInput
): Promise<void> {
	const inputTokens = sanitizeCount(input.inputTokens);
	const outputTokens = sanitizeCount(input.outputTokens);
	const totalTokens = sanitizeCount(
		input.totalTokens ?? inputTokens + outputTokens
	);

	await database.insert(aiUsageEvent).values({
		creditsCharged: sanitizeCount(input.creditsCharged),
		inputTokens,
		model: input.model,
		operation: input.operation,
		organizationId: input.organizationId,
		outputTokens,
		requestId: input.requestId ?? null,
		totalTokens,
		userId: input.userId ?? null,
	});
}

export async function getAiUsageSummary(
	database: Database,
	organizationId: string,
	days = 30
) {
	const since = new Date(Date.now() - days * MS_PER_DAY);
	return await database.transaction(
		async (tx) => {
			const [wallet] = await tx
				.select({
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

			const [monthlySpent, rows] = await Promise.all([
				getMonthlyAiSpent(tx, organizationId),
				tx
					.select({
						credits: sql<number>`coalesce(sum(${aiUsageEvent.creditsCharged}), 0)`,
						inputTokens: sql<number>`coalesce(sum(${aiUsageEvent.inputTokens}), 0)`,
						model: aiUsageEvent.model,
						outputTokens: sql<number>`coalesce(sum(${aiUsageEvent.outputTokens}), 0)`,
						requests: sql<number>`count(*)`,
						totalTokens: sql<number>`coalesce(sum(${aiUsageEvent.totalTokens}), 0)`,
					})
					.from(aiUsageEvent)
					.where(
						and(
							eq(aiUsageEvent.organizationId, organizationId),
							gte(aiUsageEvent.createdAt, since)
						)
					)
					.groupBy(aiUsageEvent.model)
					.orderBy(desc(sql`coalesce(sum(${aiUsageEvent.totalTokens}), 0)`)),
			]);

			const byModel = rows.map((row) => ({
				credits: Number(row.credits),
				inputTokens: Number(row.inputTokens),
				model: row.model,
				outputTokens: Number(row.outputTokens),
				requests: Number(row.requests),
				totalTokens: Number(row.totalTokens),
			}));

			const totals = byModel.reduce(
				(acc, item) => ({
					credits: acc.credits + item.credits,
					inputTokens: acc.inputTokens + item.inputTokens,
					outputTokens: acc.outputTokens + item.outputTokens,
					requests: acc.requests + item.requests,
					totalTokens: acc.totalTokens + item.totalTokens,
				}),
				{
					credits: 0,
					inputTokens: 0,
					outputTokens: 0,
					requests: 0,
					totalTokens: 0,
				}
			);

			return {
				byModel,
				days,
				limits: {
					lowBalanceThreshold: wallet.lowBalanceThreshold ?? null,
					monthlySpendLimit: wallet.monthlySpendLimit ?? null,
					monthlySpent,
				},
				totals,
			};
		},
		{ accessMode: "read only", isolationLevel: "repeatable read" }
	);
}
