import { describe, expect, test } from "bun:test";
import { parseApiEnv } from "./env";

const VALID_PROD_ENV: Record<string, string> = {
	ADMIN_ORIGIN: "https://admin.example.com",
	BETTER_AUTH_SECRET: "production_secret_with_at_least_32_characters_total",
	BETTER_AUTH_URL: "https://api.example.com",
	CORS_ORIGIN: "https://app.example.com",
	DATABASE_SSL: "true",
	DATABASE_URL: "postgresql://user:pass@db.internal:5432/app",
	NODE_ENV: "production",
	REDIS_URL: "redis://redis.internal:6379/1",
	S3_ACCESS_KEY_ID: "prod-access-key",
	S3_SECRET_ACCESS_KEY: "prod-secret-key",
	TRUSTED_PROXY_CIDRS: "10.0.0.0/8, 172.16.0.1",
};

describe("API environment validation", () => {
	test("parses development defaults cleanly", () => {
		const parsed = parseApiEnv({ NODE_ENV: "development" });
		expect(parsed.PORT).toBe(3001);
		expect(parsed.ADMIN_ORIGINS).toEqual(["http://localhost:3003"]);
		expect(parsed.CORS_ORIGINS).toEqual(["http://localhost:3000"]);
		expect(parsed.TRUSTED_PROXY_CIDRS_LIST).toEqual([]);
	});

	test("normalizes blank .env.example AI provider key placeholders to undefined", () => {
		const parsed = parseApiEnv({
			ANTHROPIC_API_KEY: "",
			GOOGLE_API_KEY: "   ",
			GOOGLE_GENERATIVE_AI_API_KEY: "",
			NODE_ENV: "development",
			OPENAI_API_KEY: "",
			OPENROUTER_API_KEY: "  sk-or-test  ",
		});
		expect(parsed.GOOGLE_GENERATIVE_AI_API_KEY).toBeUndefined();
		expect(parsed.GOOGLE_API_KEY).toBeUndefined();
		expect(parsed.OPENAI_API_KEY).toBeUndefined();
		expect(parsed.ANTHROPIC_API_KEY).toBeUndefined();
		expect(parsed.OPENROUTER_API_KEY).toBe("sk-or-test");
	});

	test("handles blank MASTRA_EMBEDDING_DIMENSIONS and rejects invalid AI model config", () => {
		const blankDims = parseApiEnv({
			MASTRA_EMBEDDING_DIMENSIONS: "  ",
			NODE_ENV: "development",
		});
		expect(blankDims.MASTRA_EMBEDDING_DIMENSIONS).toBe(768);

		expect(() =>
			parseApiEnv({
				MASTRA_DEFAULT_MODEL: "missing-provider-prefix",
				NODE_ENV: "development",
			})
		).toThrow("Invalid API environment variables");

		expect(() =>
			parseApiEnv({
				MASTRA_EMBEDDING_MODEL: "anthropic/claude-embed",
				NODE_ENV: "development",
			})
		).toThrow("Invalid API environment variables");

		expect(() =>
			parseApiEnv({
				MASTRA_EMBEDDING_DIMENSIONS: "1536",
				NODE_ENV: "development",
			})
		).toThrow("Invalid API environment variables");
	});

	test("rejects partial Google OAuth configuration", () => {
		expect(() =>
			parseApiEnv({
				GOOGLE_CLIENT_ID: "only-client-id",
				NODE_ENV: "development",
			})
		).toThrow("Invalid API environment variables");
	});

	test("rejects production startup with default secret or missing S3/DB/Redis", () => {
		expect(() =>
			parseApiEnv({
				...VALID_PROD_ENV,
				BETTER_AUTH_SECRET:
					"default_development_secret_key_32_characters_minimum",
			})
		).toThrow("Invalid API environment variables");

		expect(() =>
			parseApiEnv({
				...VALID_PROD_ENV,
				S3_ACCESS_KEY_ID: "",
			})
		).toThrow("Invalid API environment variables");
	});

	test("splits and normalizes CORS origins, ADMIN origins, and trusted proxy CIDRs in production", () => {
		const parsed = parseApiEnv({
			...VALID_PROD_ENV,
			ADMIN_ORIGIN: "https://Admin.Example.com/",
			CORS_ORIGIN: "https://App.Example.com/, https://www.example.com/",
		});
		expect(parsed.ADMIN_ORIGINS).toEqual(["https://admin.example.com"]);
		expect(parsed.CORS_ORIGINS).toEqual([
			"https://app.example.com",
			"https://www.example.com",
		]);
		expect(parsed.TRUSTED_PROXY_CIDRS_LIST).toEqual([
			"10.0.0.0/8",
			"172.16.0.1",
		]);
		expect(parsed.TURNSTILE_SECRET_KEY).toBe("");
		expect(parsed.TURNSTILE_ALLOWED_HOSTNAMES_LIST).toEqual([]);
	});

	test("rejects production backoffice and web origins on the same hostname across ports", () => {
		expect(() =>
			parseApiEnv({
				...VALID_PROD_ENV,
				ADMIN_ORIGIN: "https://App.Example.com:8443/",
				CORS_ORIGIN: "https://app.example.com",
			})
		).toThrow("Invalid API environment variables");
	});

	test("rejects insecure HTTP origins, non-SSL remote DB, and short/default ENCRYPTION_SECRET in production", () => {
		expect(() =>
			parseApiEnv({
				...VALID_PROD_ENV,
				BETTER_AUTH_URL: "http://api.example.com",
			})
		).toThrow("Invalid API environment variables");

		expect(() =>
			parseApiEnv({
				...VALID_PROD_ENV,
				CORS_ORIGIN: "http://app.example.com",
			})
		).toThrow("Invalid API environment variables");

		expect(() =>
			parseApiEnv({
				...VALID_PROD_ENV,
				ADMIN_ORIGIN: "http://admin.example.com",
			})
		).toThrow("Invalid API environment variables");

		expect(() =>
			parseApiEnv({
				...VALID_PROD_ENV,
				ADMIN_ORIGIN: "",
			})
		).toThrow("Invalid API environment variables");

		expect(() =>
			parseApiEnv({
				...VALID_PROD_ENV,
				ADMIN_ORIGIN: "https://App.Example.com/",
				CORS_ORIGIN: "https://app.example.com",
			})
		).toThrow("Invalid API environment variables");

		expect(() =>
			parseApiEnv({
				...VALID_PROD_ENV,
				DATABASE_SSL: "false",
			})
		).toThrow("Invalid API environment variables");

		expect(() =>
			parseApiEnv({
				...VALID_PROD_ENV,
				ENCRYPTION_SECRET: "short",
			})
		).toThrow("Invalid API environment variables");

		// sslmode=require in DATABASE_URL satisfies TLS requirement
		const withSslMode = parseApiEnv({
			...VALID_PROD_ENV,
			DATABASE_SSL: "false",
			DATABASE_URL:
				"postgresql://user:pass@db.internal:5432/app?sslmode=require",
		});
		expect(withSslMode.ENCRYPTION_SECRET).toBe(
			"production_secret_with_at_least_32_characters_total"
		);
		expect(withSslMode.SESSION_EXPIRES_IN_SECONDS).toBe(604_800);
		expect(withSslMode.SESSION_UPDATE_AGE_SECONDS).toBe(86_400);
	});

	test("parses Turnstile secret key and allowed hostnames list", () => {
		const parsed = parseApiEnv({
			NODE_ENV: "development",
			TURNSTILE_ALLOWED_HOSTNAMES: "app.example.com, localhost",
			TURNSTILE_SECRET_KEY: "  test-turnstile-secret  ",
		});
		expect(parsed.TURNSTILE_SECRET_KEY).toBe("test-turnstile-secret");
		expect(parsed.TURNSTILE_ALLOWED_HOSTNAMES_LIST).toEqual([
			"app.example.com",
			"localhost",
		]);
	});

	test("allows production startup with QUEUE_DRIVER=inline without Redis", () => {
		const parsed = parseApiEnv({
			ADMIN_ORIGIN: "https://admin.example.com",
			BETTER_AUTH_SECRET: "production_secret_with_at_least_32_characters_total",
			BETTER_AUTH_URL: "https://api.example.com",
			CORS_ORIGIN: "https://app.example.com",
			DATABASE_SSL: "true",
			DATABASE_URL: "postgresql://user:pass@db.internal:5432/app",
			NODE_ENV: "production",
			QUEUE_DRIVER: "inline",
			S3_ACCESS_KEY_ID: "prod-access-key",
			S3_SECRET_ACCESS_KEY: "prod-secret-key",
		});
		expect(parsed.QUEUE_DRIVER).toBe("inline");
	});
});

describe("logger environment configuration", () => {
	test("validates LOG_LEVEL and LOG_FORMAT in parseApiEnv", () => {
		const valid = parseApiEnv({
			LOG_FORMAT: "JSON",
			LOG_LEVEL: "DEBUG",
			NODE_ENV: "development",
		});
		expect(valid.LOG_FORMAT).toBe("json");
		expect(valid.LOG_LEVEL).toBe("debug");

		const blank = parseApiEnv({
			LOG_FORMAT: "",
			LOG_LEVEL: "",
			NODE_ENV: "development",
		});
		expect(blank.LOG_FORMAT).toBeUndefined();
		expect(blank.LOG_LEVEL).toBeUndefined();

		expect(() =>
			parseApiEnv({
				LOG_LEVEL: "verbose",
				NODE_ENV: "development",
			})
		).toThrow("Invalid API environment variables");
	});
});
