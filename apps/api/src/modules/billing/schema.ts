import { BILLING_ORDER_STATUSES } from "@workspace/db/schema";
import { z } from "zod";
import { adminPaginationFields, optionalTrimmed } from "../admin/shared";

const PACK_SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u;
const CURRENCY_REGEX = /^[a-z]{3}$/u;
const PROVIDER_NAME_REGEX = /^[a-z0-9][a-z0-9_-]{1,31}$/u;

const MAX_BILLING_PACK_CREDITS = 1_000_000;
const MIN_BILLING_PACK_AMOUNT_MINOR = 1;
const MAX_BILLING_PACK_AMOUNT_MINOR = 1_000_000_000;

const currencySchema = z
	.string()
	.trim()
	.toLowerCase()
	.regex(CURRENCY_REGEX, "Currency must be a 3-letter ISO code (e.g. usd)");

const providerNameSchema = z
	.string()
	.trim()
	.toLowerCase()
	.regex(
		PROVIDER_NAME_REGEX,
		"Provider name must be 2-32 lowercase letters, numbers, hyphens, or underscores"
	);

const providerPriceIdsSchema = z
	.record(
		providerNameSchema,
		z.string().trim().min(1, "Provider price ID cannot be empty").max(128)
	)
	.default({});

const billingPackPriceInputSchema = z.object({
	amountMinor: z
		.number()
		.int()
		.min(MIN_BILLING_PACK_AMOUNT_MINOR)
		.max(MAX_BILLING_PACK_AMOUNT_MINOR),
	currency: currencySchema,
	providerPriceIds: providerPriceIdsSchema,
});

const billingPackPricesListSchema = z
	.array(billingPackPriceInputSchema)
	.min(1, "Add at least one currency price")
	.max(20, "At most 20 currency prices per pack")
	.refine((prices) => {
		const seen = new Set<string>();
		for (const price of prices) {
			if (seen.has(price.currency)) {
				return false;
			}
			seen.add(price.currency);
		}
		return true;
	}, "Duplicate currency entries are not allowed for the same pack");

export const createCheckoutBodySchema = z.object({
	currency: currencySchema.optional(),
	packId: z.uuid(),
	provider: providerNameSchema.optional(),
});

export const webhookProviderParamSchema = z.object({
	provider: providerNameSchema,
});

export const billingOrderIdParamSchema = z.object({
	orderId: z.uuid(),
});

export const billingPackIdParamSchema = z.object({
	packId: z.uuid(),
});

export const listBillingOrdersQuerySchema = z.object({
	...adminPaginationFields,
});

export const listAdminBillingOrdersQuerySchema = z.object({
	...adminPaginationFields,
	hasShortfall: z
		.enum(["true", "false"])
		.optional()
		.transform((value) => (value === undefined ? undefined : value === "true")),
	organizationId: optionalTrimmed(128),
	status: z.enum(BILLING_ORDER_STATUSES).optional(),
});

const billingPackFields = {
	active: z.boolean(),
	credits: z.number().int().min(1).max(MAX_BILLING_PACK_CREDITS),
	description: z.string().trim().max(240),
	name: z.string().trim().min(1).max(80),
	prices: billingPackPricesListSchema,
	slug: z
		.string()
		.trim()
		.toLowerCase()
		.min(2)
		.max(64)
		.regex(
			PACK_SLUG_REGEX,
			"Slug must contain lowercase letters, numbers, and hyphens"
		),
	sortOrder: z.number().int().min(0).max(10_000),
};

export const createBillingPackBodySchema = z.object({
	...billingPackFields,
	active: billingPackFields.active.default(true),
	description: billingPackFields.description.default(""),
	sortOrder: billingPackFields.sortOrder.default(0),
});

export const updateBillingPackBodySchema = z
	.object(billingPackFields)
	.partial()
	.refine((value) => Object.keys(value).length > 0, {
		message: "Provide at least one field to update",
	});

export const mockRefundBodySchema = z.object({
	amountMinor: z.number().int().min(1).optional(),
});

export type CreateBillingPackBody = z.infer<typeof createBillingPackBodySchema>;
export type UpdateBillingPackBody = z.infer<typeof updateBillingPackBodySchema>;
export type ListBillingOrdersQuery = z.infer<
	typeof listBillingOrdersQuerySchema
>;
export type ListAdminBillingOrdersQuery = z.infer<
	typeof listAdminBillingOrdersQuerySchema
>;
