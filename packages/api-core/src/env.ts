import { APP_CONFIG } from "@workspace/shared/config";
import {
	LOG_FORMATS,
	LOG_LEVELS,
	normalizeOptionalLogEnv,
} from "@workspace/shared/logger";
import {
	hasDatabaseSslOrLocal,
	isHttpsOrLocalUrl,
} from "@workspace/shared/network";
import { z } from "zod";

const DEFAULT_DEV_SECRET =
	"default_development_secret_key_32_characters_minimum";
const ISO_CURRENCY_REGEX = /^[a-z]{3}$/u;
const KNOWN_BILLING_PROVIDERS = new Set(["mock", "stripe"]);

export function parseCsvList(raw: string): string[] {
	return raw
		.split(",")
		.map((item) => item.trim())
		.filter(Boolean);
}

function parseBillingProvidersCsv(raw: string): string[] {
	const unique = new Set<string>();
	for (const entry of parseCsvList(raw)) {
		const normalized = entry.toLowerCase();
		if (normalized === "disabled" || normalized === "none") {
			continue;
		}
		unique.add(normalized);
	}
	return [...unique];
}

function isValidHttpUrl(value: string): boolean {
	try {
		const parsed = new URL(value);
		return parsed.protocol === "http:" || parsed.protocol === "https:";
	} catch {
		return false;
	}
}

function isValidRedisUrl(value: string): boolean {
	try {
		const parsed = new URL(value);
		return parsed.protocol === "redis:" || parsed.protocol === "rediss:";
	} catch {
		return false;
	}
}

export const optionalTrimmedStringSchema = z
	.string()
	.optional()
	.transform((value) => {
		const trimmed = value?.trim();
		return trimmed ? trimmed : undefined;
	});

const optionalUrlSchema = optionalTrimmedStringSchema.refine(
	(value) => (value ? isValidHttpUrl(value) : true),
	{
		message: "Must be a valid http:// or https:// URL",
	}
);

function validateProductionEnv(
	data: {
		ADMIN_ORIGIN: string;
		BETTER_AUTH_SECRET: string;
		BETTER_AUTH_URL: string;
		BILLING_PUBLIC_APP_URL: string | undefined;
		CORS_ORIGIN: string;
		DATABASE_SSL: boolean;
		DATABASE_URL: string;
		ENCRYPTION_SECRET: string | undefined;
		QUEUE_DRIVER: "inline" | "redis";
		S3_USE_IAM_ROLE: boolean;
	},
	rawInput: Record<string, string | undefined>,
	ctx: z.RefinementCtx
): void {
	if (data.BETTER_AUTH_SECRET === DEFAULT_DEV_SECRET) {
		ctx.addIssue({
			code: "custom",
			message:
				"BETTER_AUTH_SECRET must not use the default fallback secret in production.",
			path: ["BETTER_AUTH_SECRET"],
		});
	}

	if (data.ENCRYPTION_SECRET === DEFAULT_DEV_SECRET) {
		ctx.addIssue({
			code: "custom",
			message:
				"ENCRYPTION_SECRET must not use the default fallback secret in production.",
			path: ["ENCRYPTION_SECRET"],
		});
	}

	if (!isHttpsOrLocalUrl(data.BETTER_AUTH_URL)) {
		ctx.addIssue({
			code: "custom",
			message:
				"BETTER_AUTH_URL must use https:// in production (except localhost/127.0.0.1).",
			path: ["BETTER_AUTH_URL"],
		});
	}

	const insecureOrigins = parseCsvList(data.CORS_ORIGIN).filter(
		(origin) => !isHttpsOrLocalUrl(origin)
	);
	if (insecureOrigins.length > 0) {
		ctx.addIssue({
			code: "custom",
			message:
				"CORS_ORIGIN entries must use https:// in production (except localhost/127.0.0.1).",
			path: ["CORS_ORIGIN"],
		});
	}

	const insecureAdminOrigins = parseCsvList(data.ADMIN_ORIGIN).filter(
		(origin) => !isHttpsOrLocalUrl(origin)
	);
	if (insecureAdminOrigins.length > 0) {
		ctx.addIssue({
			code: "custom",
			message:
				"ADMIN_ORIGIN entries must use https:// in production (except localhost/127.0.0.1).",
			path: ["ADMIN_ORIGIN"],
		});
	}

	if (
		data.BILLING_PUBLIC_APP_URL &&
		!isHttpsOrLocalUrl(data.BILLING_PUBLIC_APP_URL)
	) {
		ctx.addIssue({
			code: "custom",
			message:
				"BILLING_PUBLIC_APP_URL must use https:// in production (except localhost/127.0.0.1).",
			path: ["BILLING_PUBLIC_APP_URL"],
		});
	}

	if (!hasDatabaseSslOrLocal(data.DATABASE_URL, data.DATABASE_SSL)) {
		ctx.addIssue({
			code: "custom",
			message:
				"DATABASE_SSL=true or sslmode=require must be enabled for remote PostgreSQL hosts in production.",
			path: ["DATABASE_SSL"],
		});
	}

	const requiredInProd: string[] = [
		"ADMIN_ORIGIN",
		"DATABASE_URL",
		"BETTER_AUTH_URL",
		"CORS_ORIGIN",
	];

	if (!data.S3_USE_IAM_ROLE) {
		requiredInProd.push("S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY");
	}

	if (data.QUEUE_DRIVER === "redis") {
		requiredInProd.push("REDIS_URL");
	}

	for (const key of requiredInProd) {
		if (!rawInput[key]?.trim()) {
			ctx.addIssue({
				code: "custom",
				message: `${key} must be explicitly configured in production.`,
				path: [key],
			});
		}
	}
}

const coreApiEnvObjectSchema = z.object({
	LOG_FORMAT: z.preprocess(
		normalizeOptionalLogEnv,
		z.enum(LOG_FORMATS).optional()
	),
	LOG_LEVEL: z.preprocess(
		normalizeOptionalLogEnv,
		z.enum(LOG_LEVELS).optional()
	),
	NODE_ENV: z
		.enum(["development", "test", "production"])
		.default("development"),
	PORT: z.coerce.number().int().min(1).max(65_535).default(3001),
	DATABASE_URL: z
		.string()
		.min(1, "DATABASE_URL is required")
		.default(
			`postgresql://postgres:postgres@localhost:5432/${APP_CONFIG.defaultDatabaseName}`
		),
	DATABASE_SSL: z
		.string()
		.optional()
		.transform((value) => value?.trim().toLowerCase() === "true"),
	BETTER_AUTH_SECRET: z
		.string()
		.min(32, "BETTER_AUTH_SECRET must be at least 32 characters")
		.default(DEFAULT_DEV_SECRET),
	ENCRYPTION_SECRET: optionalTrimmedStringSchema.refine(
		(value) => (value ? value.length >= 32 : true),
		{
			message: "ENCRYPTION_SECRET must be at least 32 characters when set",
		}
	),
	SESSION_EXPIRES_IN_SECONDS: z.coerce.number().int().min(300).default(604_800),
	SESSION_UPDATE_AGE_SECONDS: z.coerce.number().int().min(60).default(86_400),
	BETTER_AUTH_URL: z
		.string()
		.refine(isValidHttpUrl, "BETTER_AUTH_URL must be a valid HTTP(S) URL")
		.default("http://localhost:3001"),
	ADMIN_ORIGIN: z
		.string()
		.default("http://localhost:3003")
		.refine(
			(value) => {
				const origins = parseCsvList(value);
				return (
					origins.length > 0 &&
					origins.every((origin) => isValidHttpUrl(origin))
				);
			},
			{
				message:
					"ADMIN_ORIGIN must contain one or more comma-separated HTTP(S) origins",
			}
		),
	CORS_ORIGIN: z
		.string()
		.default("http://localhost:3000")
		.refine(
			(value) => {
				const origins = parseCsvList(value);
				return (
					origins.length > 0 &&
					origins.every((origin) => isValidHttpUrl(origin))
				);
			},
			{
				message:
					"CORS_ORIGIN must contain one or more comma-separated HTTP(S) origins",
			}
		),
	TRUSTED_PROXY_CIDRS: z.string().default(""),
	TURNSTILE_SECRET_KEY: z.string().trim().default(""),
	TURNSTILE_ALLOWED_HOSTNAMES: z.string().default(""),
	GOOGLE_CLIENT_ID: z.string().default(""),
	GOOGLE_CLIENT_SECRET: z.string().default(""),
	S3_BUCKET: z.string().min(1).default(APP_CONFIG.defaultBucketName),
	S3_REGION: z.string().min(1).default("us-east-1"),
	S3_ENDPOINT: optionalUrlSchema,
	S3_ACCESS_KEY_ID: z.string().default(""),
	S3_SECRET_ACCESS_KEY: z.string().default(""),
	S3_PUBLIC_URL: optionalUrlSchema,
	S3_USE_IAM_ROLE: z
		.string()
		.optional()
		.transform((value) => value?.trim().toLowerCase() === "true"),
	QUEUE_DRIVER: z.enum(["redis", "inline"]).default("redis"),
	REDIS_URL: z
		.string()
		.refine(isValidRedisUrl, "REDIS_URL must be a valid redis:// URL")
		.default("redis://localhost:6379"),
	REDIS_PREFIX: z.string().min(1).default(APP_CONFIG.defaultRedisPrefix),
	// Self-serve billing (disabled by default for zero-config local dev)
	BILLING_PROVIDERS: z.string().trim().default(""),
	BILLING_PUBLIC_APP_URL: optionalUrlSchema,
	BILLING_STRIPE_CURRENCIES: z.string().trim().default("usd,eur"),
	STRIPE_SECRET_KEY: optionalTrimmedStringSchema,
	STRIPE_WEBHOOK_SECRET: optionalTrimmedStringSchema,
});

function validateCoreOAuthEnv(
	data: { GOOGLE_CLIENT_ID: string; GOOGLE_CLIENT_SECRET: string },
	ctx: z.RefinementCtx
): void {
	if (
		Boolean(data.GOOGLE_CLIENT_ID.trim()) !==
		Boolean(data.GOOGLE_CLIENT_SECRET.trim())
	) {
		ctx.addIssue({
			code: "custom",
			message:
				"GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET must both be set when configuring Google OAuth.",
			path: ["GOOGLE_CLIENT_ID"],
		});
	}
}

function validateCoreBillingEnv(
	data: {
		BILLING_PROVIDERS: string;
		BILLING_STRIPE_CURRENCIES: string;
		NODE_ENV: "development" | "test" | "production";
		STRIPE_SECRET_KEY?: string;
		STRIPE_WEBHOOK_SECRET?: string;
	},
	ctx: z.RefinementCtx
): void {
	const billingProviders = parseBillingProvidersCsv(data.BILLING_PROVIDERS);
	const invalidBillingProviders = billingProviders.filter(
		(name) => !KNOWN_BILLING_PROVIDERS.has(name)
	);
	if (invalidBillingProviders.length > 0) {
		ctx.addIssue({
			code: "custom",
			message: `Unknown BILLING_PROVIDERS entries: ${invalidBillingProviders.join(", ")}.`,
			path: ["BILLING_PROVIDERS"],
		});
	}

	const stripeCurrencies = parseCsvList(data.BILLING_STRIPE_CURRENCIES).map(
		(currency) => currency.toLowerCase()
	);
	if (
		stripeCurrencies.length === 0 ||
		stripeCurrencies.some((currency) => !ISO_CURRENCY_REGEX.test(currency))
	) {
		ctx.addIssue({
			code: "custom",
			message:
				"BILLING_STRIPE_CURRENCIES must be comma-separated 3-letter ISO currency codes (e.g. usd,eur).",
			path: ["BILLING_STRIPE_CURRENCIES"],
		});
	}

	if (
		billingProviders.includes("stripe") &&
		!(data.STRIPE_SECRET_KEY && data.STRIPE_WEBHOOK_SECRET)
	) {
		ctx.addIssue({
			code: "custom",
			message:
				'STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET are required when "stripe" is enabled in BILLING_PROVIDERS.',
			path: ["BILLING_PROVIDERS"],
		});
	}

	if (data.NODE_ENV === "production" && billingProviders.includes("mock")) {
		ctx.addIssue({
			code: "custom",
			message: 'BILLING_PROVIDERS must not include "mock" in production.',
			path: ["BILLING_PROVIDERS"],
		});
	}
}

function validateDistinctOrigins(
	data: { ADMIN_ORIGIN: string; CORS_ORIGIN: string; NODE_ENV: string },
	ctx: z.RefinementCtx
): void {
	const key = data.NODE_ENV === "production" ? "hostname" : "origin";
	const webValues = new Set(
		parseCsvList(data.CORS_ORIGIN).map((value) => URL.parse(value)?.[key])
	);
	const overlaps = parseCsvList(data.ADMIN_ORIGIN).some((value) => {
		const adminValue = URL.parse(value)?.[key];
		return adminValue !== undefined && webValues.has(adminValue);
	});

	if (overlaps) {
		ctx.addIssue({
			code: "custom",
			message:
				key === "hostname"
					? "ADMIN_ORIGIN must use a hostname distinct from CORS_ORIGIN in production to isolate backoffice cookies."
					: "ADMIN_ORIGIN must be distinct from CORS_ORIGIN.",
			path: ["ADMIN_ORIGIN"],
		});
	}
}

export function createCoreApiEnvSchema(
	rawInput: Record<string, string | undefined>
) {
	return coreApiEnvObjectSchema.superRefine((data, ctx) => {
		validateDistinctOrigins(data, ctx);
		validateCoreOAuthEnv(data, ctx);
		validateCoreBillingEnv(data, ctx);
		if (data.NODE_ENV === "production") {
			validateProductionEnv(data, rawInput, ctx);
		}
	});
}

export function parseCoreApiEnv(
	input: Record<string, string | undefined> = process.env
) {
	const parsed = createCoreApiEnvSchema(input).safeParse(input);

	if (!parsed.success) {
		console.error(
			"Invalid API environment variables:\n",
			JSON.stringify(z.treeifyError(parsed.error), null, 2)
		);
		throw new Error("Invalid API environment variables");
	}

	const rawEnv = parsed.data;
	const adminOrigins = parseCsvList(rawEnv.ADMIN_ORIGIN).map(
		(origin) => new URL(origin).origin
	);
	const corsOrigins = parseCsvList(rawEnv.CORS_ORIGIN).map(
		(origin) => new URL(origin).origin
	);
	return {
		...rawEnv,
		ADMIN_ORIGINS: adminOrigins,
		BILLING_APP_ORIGIN: rawEnv.BILLING_PUBLIC_APP_URL
			? new URL(rawEnv.BILLING_PUBLIC_APP_URL).origin
			: (corsOrigins[0] ?? "http://localhost:3000"),
		BILLING_ENABLED_PROVIDERS: parseBillingProvidersCsv(
			rawEnv.BILLING_PROVIDERS
		),
		BILLING_STRIPE_CURRENCIES_LIST: Array.from(
			new Set(
				parseCsvList(rawEnv.BILLING_STRIPE_CURRENCIES).map((currency) =>
					currency.toLowerCase()
				)
			)
		),
		CORS_ORIGINS: corsOrigins,
		ENCRYPTION_SECRET: rawEnv.ENCRYPTION_SECRET ?? rawEnv.BETTER_AUTH_SECRET,
		TRUSTED_PROXY_CIDRS_LIST: parseCsvList(rawEnv.TRUSTED_PROXY_CIDRS),
		TURNSTILE_ALLOWED_HOSTNAMES_LIST: parseCsvList(
			rawEnv.TURNSTILE_ALLOWED_HOSTNAMES
		),
	};
}

export type CoreApiEnv = ReturnType<typeof parseCoreApiEnv>;

export const env = parseCoreApiEnv(process.env);
