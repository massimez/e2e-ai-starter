import { type Database, db } from "@workspace/db";
import {
	PLATFORM_SETTINGS_ROW_ID,
	platformSettings,
} from "@workspace/db/schema";
import { logWarning } from "@workspace/shared/logger";
import { eq } from "drizzle-orm";
import {
	DEFAULT_PLATFORM_SETTINGS,
	type PlatformSettings,
	type UpdatePlatformSettingsInput,
} from "./schema";

const CACHE_TTL_MS = 30_000;

let cachedSettings: { expiresAt: number; value: PlatformSettings } | null =
	null;

export function resetPlatformSettingsCache(): void {
	cachedSettings = null;
}

function toPlatformSettings(
	row?: typeof platformSettings.$inferSelect
): PlatformSettings {
	if (!row) {
		return {
			...DEFAULT_PLATFORM_SETTINGS,
			updatedAt: null,
			updatedBy: null,
		};
	}
	return {
		defaultLowBalanceThreshold: row.defaultLowBalanceThreshold,
		defaultMonthlySpendLimit: row.defaultMonthlySpendLimit,
		defaultStorageLimitBytes: row.defaultStorageLimitBytes,
		lowBalanceCooldownHours: row.lowBalanceCooldownHours,
		updatedAt: row.updatedAt,
		updatedBy: row.updatedBy,
		workspaceBriefCreditCost: row.workspaceBriefCreditCost,
	};
}

async function getPlatformSettings(
	database: Database,
	options: { bypassCache?: boolean } = {}
): Promise<PlatformSettings> {
	if (
		!options.bypassCache &&
		database === db &&
		cachedSettings &&
		cachedSettings.expiresAt > Date.now()
	) {
		return cachedSettings.value;
	}

	const [row] = await database
		.select()
		.from(platformSettings)
		.where(eq(platformSettings.id, PLATFORM_SETTINGS_ROW_ID))
		.limit(1);

	const resolved = toPlatformSettings(row);
	if (database === db) {
		cachedSettings = {
			expiresAt: Date.now() + CACHE_TTL_MS,
			value: resolved,
		};
	}
	return resolved;
}

/**
 * Reads runtime platform settings with safe fallback to static defaults if
 * the database is temporarily unreachable (e.g. during isolated unit tests).
 */
export async function getPlatformSettingsWithFallback(
	database: Database = db
): Promise<PlatformSettings> {
	try {
		return await getPlatformSettings(database);
	} catch (error) {
		logWarning(
			"PlatformSettings",
			"Falling back to default platform settings",
			{
				error: error instanceof Error ? error.message : String(error),
			}
		);
		return toPlatformSettings();
	}
}

async function updatePlatformSettings(
	database: Database,
	input: UpdatePlatformSettingsInput,
	actorId: string
): Promise<PlatformSettings> {
	const current = await getPlatformSettings(database, { bypassCache: true });
	const now = new Date();

	const nextValues = {
		defaultLowBalanceThreshold:
			input.defaultLowBalanceThreshold === undefined
				? current.defaultLowBalanceThreshold
				: input.defaultLowBalanceThreshold,
		defaultMonthlySpendLimit:
			input.defaultMonthlySpendLimit === undefined
				? current.defaultMonthlySpendLimit
				: input.defaultMonthlySpendLimit,
		defaultStorageLimitBytes:
			input.defaultStorageLimitBytes ?? current.defaultStorageLimitBytes,
		id: PLATFORM_SETTINGS_ROW_ID,
		lowBalanceCooldownHours:
			input.lowBalanceCooldownHours ?? current.lowBalanceCooldownHours,
		updatedAt: now,
		updatedBy: actorId,
		workspaceBriefCreditCost:
			input.workspaceBriefCreditCost ?? current.workspaceBriefCreditCost,
	};

	const [saved] = await database
		.insert(platformSettings)
		.values(nextValues)
		.onConflictDoUpdate({
			set: {
				defaultLowBalanceThreshold: nextValues.defaultLowBalanceThreshold,
				defaultMonthlySpendLimit: nextValues.defaultMonthlySpendLimit,
				defaultStorageLimitBytes: nextValues.defaultStorageLimitBytes,
				lowBalanceCooldownHours: nextValues.lowBalanceCooldownHours,
				updatedAt: nextValues.updatedAt,
				updatedBy: nextValues.updatedBy,
				workspaceBriefCreditCost: nextValues.workspaceBriefCreditCost,
			},
			target: platformSettings.id,
		})
		.returning();

	const resolved = toPlatformSettings(saved);
	if (database === db) {
		cachedSettings = {
			expiresAt: Date.now() + CACHE_TTL_MS,
			value: resolved,
		};
	}
	return resolved;
}

export function createPlatformSettingsService(database: Database = db) {
	return {
		getSettings: (options?: { bypassCache?: boolean }) =>
			getPlatformSettings(database, options),
		updateSettings: (input: UpdatePlatformSettingsInput, actorId: string) =>
			updatePlatformSettings(database, input, actorId),
	};
}

export const platformSettingsService = createPlatformSettingsService();
