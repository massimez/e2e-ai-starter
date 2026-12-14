import { sql } from "drizzle-orm";
import {
	bigint,
	check,
	integer,
	pgTable,
	text,
	timestamp,
} from "drizzle-orm/pg-core";
import { user } from "./user";

export const PLATFORM_SETTINGS_ROW_ID = "default";

/**
 * Singleton row storing runtime-configurable platform defaults managed from
 * the admin backoffice (`/settings`). Secrets, origins, and compliance
 * retention policies stay in `.env`.
 */
export const platformSettings = pgTable(
	"platform_settings",
	{
		id: text("id").primaryKey().default(PLATFORM_SETTINGS_ROW_ID),
		workspaceBriefCreditCost: integer("workspace_brief_credit_cost")
			.default(3)
			.notNull(),
		defaultMonthlySpendLimit: integer("default_monthly_spend_limit"),
		defaultLowBalanceThreshold: integer("default_low_balance_threshold"),
		lowBalanceCooldownHours: integer("low_balance_cooldown_hours")
			.default(24)
			.notNull(),
		defaultStorageLimitBytes: bigint("default_storage_limit_bytes", {
			mode: "number",
		})
			.default(1_073_741_824)
			.notNull(),
		updatedAt: timestamp("updated_at", { withTimezone: true })
			.defaultNow()
			.notNull(),
		updatedBy: text("updated_by").references(() => user.id, {
			onDelete: "set null",
		}),
	},
	(table) => [
		check("platform_settings_singleton_check", sql`${table.id} = 'default'`),
		check(
			"platform_settings_brief_cost_check",
			sql`${table.workspaceBriefCreditCost} >= 1`
		),
		check(
			"platform_settings_monthly_limit_check",
			sql`${table.defaultMonthlySpendLimit} is null or ${table.defaultMonthlySpendLimit} >= 0`
		),
		check(
			"platform_settings_low_balance_check",
			sql`${table.defaultLowBalanceThreshold} is null or ${table.defaultLowBalanceThreshold} >= 0`
		),
		check(
			"platform_settings_cooldown_hours_check",
			sql`${table.lowBalanceCooldownHours} >= 1`
		),
		check(
			"platform_settings_storage_limit_check",
			sql`${table.defaultStorageLimitBytes} >= 10485760`
		),
	]
);

export type PlatformSettingsRow = typeof platformSettings.$inferSelect;
