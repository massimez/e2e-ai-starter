import { sql } from "drizzle-orm";
import {
	check,
	index,
	integer,
	pgTable,
	text,
	timestamp,
	unique,
	uniqueIndex,
	uuid,
} from "drizzle-orm/pg-core";
import { organization } from "./organization-table";
import { user } from "./user";

export const workspaceWallet = pgTable(
	"workspace_wallet",
	{
		organizationId: text("organization_id")
			.primaryKey()
			.references(() => organization.id, { onDelete: "cascade" }),
		balance: integer("balance").default(0).notNull(),
		monthlySpendLimit: integer("monthly_spend_limit"),
		lowBalanceThreshold: integer("low_balance_threshold"),
	},
	(table) => [
		check("workspace_wallet_balance_check", sql`${table.balance} >= 0`),
		check(
			"workspace_wallet_monthly_spend_limit_check",
			sql`${table.monthlySpendLimit} is null or ${table.monthlySpendLimit} >= 0`
		),
		check(
			"workspace_wallet_low_balance_threshold_check",
			sql`${table.lowBalanceThreshold} is null or ${table.lowBalanceThreshold} >= 0`
		),
	]
);

export const walletEntry = pgTable(
	"wallet_entry",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		organizationId: text("organization_id")
			.notNull()
			.references(() => workspaceWallet.organizationId, {
				onDelete: "cascade",
			}),
		operationKey: text("operation_key").notNull(),
		kind: text("kind", {
			enum: [
				"grant",
				"purchase",
				"workspace_brief",
				"reversal",
				"refund_clawback",
			],
		}).notNull(),
		delta: integer("delta").notNull(),
		actorId: text("actor_id").references(() => user.id, {
			onDelete: "set null",
		}),
		reason: text("reason"),
		requestId: text("request_id"),
		createdAt: timestamp("created_at", { withTimezone: true })
			.defaultNow()
			.notNull(),
	},
	(table) => [
		unique("wallet_entry_org_operation_unique").on(
			table.organizationId,
			table.operationKey
		),
		index("wallet_entry_org_created_idx").on(
			table.organizationId,
			table.createdAt.desc(),
			table.id.desc()
		),
		index("wallet_entry_actor_idx").on(table.actorId),
		uniqueIndex("wallet_entry_org_request_unique")
			.on(table.organizationId, table.requestId)
			.where(sql`${table.requestId} is not null`),
		check(
			"wallet_entry_delta_check",
			sql`(${table.kind} in ('grant', 'purchase', 'reversal') and ${table.delta} > 0)
				or (${table.kind} in ('workspace_brief', 'refund_clawback') and ${table.delta} < 0)`
		),
	]
);

export const aiUsageEvent = pgTable(
	"ai_usage_event",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		organizationId: text("organization_id")
			.notNull()
			.references(() => organization.id, { onDelete: "cascade" }),
		userId: text("user_id").references(() => user.id, {
			onDelete: "set null",
		}),
		operation: text("operation", {
			enum: ["chat", "workspace_brief"],
		}).notNull(),
		model: text("model").notNull(),
		inputTokens: integer("input_tokens").default(0).notNull(),
		outputTokens: integer("output_tokens").default(0).notNull(),
		totalTokens: integer("total_tokens").default(0).notNull(),
		creditsCharged: integer("credits_charged").default(0).notNull(),
		requestId: text("request_id"),
		createdAt: timestamp("created_at", { withTimezone: true })
			.defaultNow()
			.notNull(),
	},
	(table) => [
		index("ai_usage_event_org_created_idx").on(
			table.organizationId,
			table.createdAt.desc()
		),
		index("ai_usage_event_user_idx").on(table.userId),
		check(
			"ai_usage_event_operation_check",
			sql`${table.operation} in ('chat', 'workspace_brief')`
		),
		check("ai_usage_event_input_tokens_check", sql`${table.inputTokens} >= 0`),
		check(
			"ai_usage_event_output_tokens_check",
			sql`${table.outputTokens} >= 0`
		),
		check("ai_usage_event_total_tokens_check", sql`${table.totalTokens} >= 0`),
		check(
			"ai_usage_event_credits_charged_check",
			sql`${table.creditsCharged} >= 0`
		),
	]
);
