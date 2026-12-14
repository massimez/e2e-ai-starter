import { z } from "zod";
import { ValidationError } from "../../lib/errors";

const operationIdSchema = z.uuid().transform((value) => value.toLowerCase());

export const walletOperationParamSchema = z.object({
	operationId: operationIdSchema,
});

export const walletChargeLookupSchema = z.object({
	requestId: z
		.string()
		.trim()
		.min(1)
		.max(64)
		.transform((value) => value.toLowerCase()),
});

export const grantCreditsSchema = z.object({
	credits: z.number().int().min(1).max(1_000_000),
	reason: z.string().trim().min(1).max(240),
});

export const reverseChargeParamSchema = z.object({
	entryId: z.uuid(),
	organizationId: z.string().trim().min(1).max(128),
});

export const reverseChargeBodySchema = grantCreditsSchema.pick({
	reason: true,
});

const nullableLimitSchema = z
	.number()
	.int()
	.min(0)
	.max(1_000_000)
	.nullable()
	.optional();

export const updateWalletLimitsSchema = z
	.object({
		lowBalanceThreshold: nullableLimitSchema,
		monthlySpendLimit: nullableLimitSchema,
	})
	.refine(
		(value) =>
			value.monthlySpendLimit !== undefined ||
			value.lowBalanceThreshold !== undefined,
		{ message: "At least one limit field is required" }
	);

export type UpdateWalletLimitsInput = z.infer<typeof updateWalletLimitsSchema>;

export const aiUsageQuerySchema = z.object({
	days: z.coerce.number().int().min(1).max(365).default(30),
});

export type AiUsageQuery = z.infer<typeof aiUsageQuerySchema>;

export function requireWalletOperationId(value: string | undefined): string {
	const result = operationIdSchema.safeParse(value);
	if (!result.success) {
		throw new ValidationError(
			"Idempotency-Key must be a UUID",
			"Idempotency-Key"
		);
	}
	return result.data;
}
