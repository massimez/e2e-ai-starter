import { describe, expect, test } from "bun:test";
import {
	parsePublicAppOrigin,
	parseServerAdminEnv,
	publicAdminEnv,
} from "./env";

describe("@workspace/admin env validation", () => {
	test("parses admin env defaults and trims Turnstile site key", () => {
		const parsed = parseServerAdminEnv({
			NEXT_PUBLIC_TURNSTILE_SITE_KEY: "  site-key  ",
		});
		expect(parsed.INTERNAL_API_URL).toBe("");
		expect(parsed.NEXT_PUBLIC_APP_URL).toBe("");
		expect(parsed.NEXT_PUBLIC_STORAGE_ORIGIN).toBe("");
		expect(parsed.NEXT_PUBLIC_TURNSTILE_SITE_KEY).toBe("site-key");
	});

	test("rejects non-HTTP(S) URLs", () => {
		expect(() =>
			parseServerAdminEnv({
				INTERNAL_API_URL: "ftp://internal:3001",
			})
		).toThrow();
		expect(() =>
			parseServerAdminEnv({
				NEXT_PUBLIC_STORAGE_ORIGIN: "not-a-url",
			})
		).toThrow();
	});

	test("validates production public app origin and publicAdminEnv keys", () => {
		expect(parsePublicAppOrigin("https://admin.example.com")).toBe(
			"https://admin.example.com"
		);
		expect(() => parsePublicAppOrigin("https://admin.example.com/sub")).toThrow(
			"NEXT_PUBLIC_APP_URL must be an absolute HTTP(S) origin"
		);
		expect(Object.keys(publicAdminEnv).sort()).toEqual([
			"apiUrl",
			"appUrl",
			"turnstileSiteKey",
		]);
	});
});
