import { STORAGE_CONFIG } from "@workspace/shared/storage";
import { z } from "zod";

const MIN_STORAGE_LIMIT_BYTES = 10 * 1024 * 1024; // 10 MB
const MAX_STORAGE_LIMIT_BYTES = 10 * 1024 * 1024 * 1024 * 1024; // 10 TB

export const DEFAULT_PLATFORM_SETTINGS = {
	defaultLowBalanceThreshold: null as number | null,
	defaultMonthlySpendLimit: null as number | null,
	defaultStorageLimitBytes: STORAGE_CONFIG.BYTES_PER_GB,
	lowBalanceCooldownHours: 24,
	workspaceBriefCreditCost: 3,
} as const;

export interface PlatformSettings {
	readonly defaultLowBalanceThreshold: number | null;
	readonly defaultMonthlySpendLimit: number | null;
	readonly defaultStorageLimitBytes: number;
	readonly lowBalanceCooldownHours: number;
	readonly updatedAt: Date | null;
	readonly updatedBy: string | null;
	readonly workspaceBriefCreditCost: number;
}

const nullableCreditLimitSchema = z
	.number()
	.int()
	.min(0)
	.max(1_000_000)
	.nullable()
	.optional();

export const updatePlatformSettingsSchema = z
	.object({
		defaultLowBalanceThreshold: nullableCreditLimitSchema,
		defaultMonthlySpendLimit: nullableCreditLimitSchema,
		defaultStorageLimitBytes: z
			.number()
			.int()
			.min(MIN_STORAGE_LIMIT_BYTES)
			.max(MAX_STORAGE_LIMIT_BYTES)
			.optional(),
		lowBalanceCooldownHours: z.number().int().min(1).max(720).optional(),
		workspaceBriefCreditCost: z.number().int().min(1).max(100_000).optional(),
	})
	.refine((value) => Object.values(value).some((v) => v !== undefined), {
		message: "At least one setting field is required",
	});

export type UpdatePlatformSettingsInput = z.infer<
	typeof updatePlatformSettingsSchema
>;
