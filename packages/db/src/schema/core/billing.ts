import { sql } from "drizzle-orm";
import {
	boolean,
	check,
	index,
	integer,
	jsonb,
	pgTable,
	text,
	timestamp,
	uniqueIndex,
	uuid,
} from "drizzle-orm/pg-core";
import { organization } from "./organization-table";
import { user } from "./user";

export const BILLING_ORDER_STATUSES = [
	"pending",
	"paid",
	"canceled",
	"refunded",
	"partially_refunded",
	"disputed",
] as const;

export type BillingOrderStatus = (typeof BILLING_ORDER_STATUSES)[number];

export type BillingProviderName = string;

export const billingPack = pgTable(
	"billing_pack",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		slug: text("slug").notNull().unique(),
		name: text("name").notNull(),
		description: text("description").default("").notNull(),
		credits: integer("credits").notNull(),
		active: boolean("active").default(true).notNull(),
		sortOrder: integer("sort_order").default(0).notNull(),
		createdAt: timestamp("created_at", { withTimezone: true })
			.defaultNow()
			.notNull(),
		updatedAt: timestamp("updated_at", { withTimezone: true })
			.defaultNow()
			.$onUpdate(() => new Date())
			.notNull(),
	},
	(table) => [
		index("billing_pack_active_sort_idx").on(
			table.active,
			table.sortOrder,
			table.createdAt
		),
		check("billing_pack_credits_check", sql`${table.credits} > 0`),
	]
);

/**
 * Per-currency pricing for a credit pack.
 * Stores integer minor units (e.g. cents for USD, kopecks for RUB, yen for JPY)
 * and optional provider-specific catalog IDs (e.g. `{ stripe: "price_..." }`).
 */
export const billingPackPrice = pgTable(
	"billing_pack_price",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		packId: uuid("pack_id")
			.notNull()
			.references(() => billingPack.id, { onDelete: "cascade" }),
		currency: text("currency").notNull(),
		amountMinor: integer("amount_minor").notNull(),
		providerPriceIds: jsonb("provider_price_ids")
			.$type<Record<string, string>>()
			.default({})
			.notNull(),
		createdAt: timestamp("created_at", { withTimezone: true })
			.defaultNow()
			.notNull(),
		updatedAt: timestamp("updated_at", { withTimezone: true })
			.defaultNow()
			.$onUpdate(() => new Date())
			.notNull(),
	},
	(table) => [
		uniqueIndex("billing_pack_price_pack_currency_unique").on(
			table.packId,
			table.currency
		),
		index("billing_pack_price_currency_idx").on(table.currency),
		check(
			"billing_pack_price_amount_minor_check",
			sql`${table.amountMinor} > 0`
		),
	]
);

export const billingOrder = pgTable(
	"billing_order",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		organizationId: text("organization_id").references(() => organization.id, {
			onDelete: "set null",
		}),
		organizationNameSnapshot: text("organization_name_snapshot").notNull(),
		actorId: text("actor_id").references(() => user.id, {
			onDelete: "set null",
		}),
		packId: uuid("pack_id").references(() => billingPack.id, {
			onDelete: "set null",
		}),
		packSlug: text("pack_slug").notNull(),
		packName: text("pack_name").notNull(),
		credits: integer("credits").notNull(),
		amountMinor: integer("amount_minor").notNull(),
		currency: text("currency").default("usd").notNull(),
		provider: text("provider").notNull(),
		operationId: text("operation_id").notNull(),
		providerSessionId: text("provider_session_id"),
		providerPaymentIntentId: text("provider_payment_intent_id"),
		providerReceiptUrl: text("provider_receipt_url"),
		status: text("status", { enum: BILLING_ORDER_STATUSES })
			.default("pending")
			.notNull(),
		walletEntryId: uuid("wallet_entry_id"),
		refundedCredits: integer("refunded_credits").default(0).notNull(),
		clawedBackCredits: integer("clawed_back_credits").default(0).notNull(),
		unrecoveredShortfallCredits: integer("unrecovered_shortfall_credits")
			.default(0)
			.notNull(),
		paidAt: timestamp("paid_at", { withTimezone: true }),
		createdAt: timestamp("created_at", { withTimezone: true })
			.defaultNow()
			.notNull(),
		updatedAt: timestamp("updated_at", { withTimezone: true })
			.defaultNow()
			.$onUpdate(() => new Date())
			.notNull(),
	},
	(table) => [
		uniqueIndex("billing_order_org_operation_unique")
			.on(table.organizationId, table.operationId)
			.where(sql`${table.organizationId} is not null`),
		uniqueIndex("billing_order_provider_session_unique")
			.on(table.provider, table.providerSessionId)
			.where(sql`${table.providerSessionId} is not null`),
		index("billing_order_org_created_idx").on(
			table.organizationId,
			table.createdAt.desc(),
			table.id.desc()
		),
		uniqueIndex("billing_order_provider_payment_intent_unique")
			.on(table.provider, table.providerPaymentIntentId)
			.where(sql`${table.providerPaymentIntentId} is not null`),
		index("billing_order_status_created_idx").on(
			table.status,
			table.createdAt.desc()
		),
		check("billing_order_credits_check", sql`${table.credits} > 0`),
		check("billing_order_amount_minor_check", sql`${table.amountMinor} > 0`),
		check(
			"billing_order_refund_accounting_check",
			sql`${table.refundedCredits} >= 0
				and ${table.clawedBackCredits} >= 0
				and ${table.unrecoveredShortfallCredits} >= 0
				and ${table.refundedCredits} <= ${table.credits}
				and ${table.clawedBackCredits} + ${table.unrecoveredShortfallCredits} = ${table.refundedCredits}`
		),
	]
);

export type BillingPackRow = typeof billingPack.$inferSelect;
export type BillingPackPriceRow = typeof billingPackPrice.$inferSelect;
export type BillingOrderRow = typeof billingOrder.$inferSelect;
