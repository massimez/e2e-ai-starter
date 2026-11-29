import { describe, expect, test } from "bun:test";
import { resolveSafeOnboardingRedirect } from "./onboarding-redirect";

describe("onboarding redirect safety", () => {
	test("allows internal /dashboard routes and rejects external or protocol-relative URLs", () => {
		expect(resolveSafeOnboardingRedirect(undefined)).toBe("/dashboard");
		expect(resolveSafeOnboardingRedirect(null)).toBe("/dashboard");
		expect(resolveSafeOnboardingRedirect("")).toBe("/dashboard");
		expect(resolveSafeOnboardingRedirect("/dashboard")).toBe("/dashboard");
		expect(resolveSafeOnboardingRedirect("/dashboard/settings/members")).toBe(
			"/dashboard/settings/members"
		);
		expect(resolveSafeOnboardingRedirect(["/dashboard/settings"])).toBe(
			"/dashboard/settings"
		);
		expect(
			resolveSafeOnboardingRedirect("https://evil.example/dashboard")
		).toBe("/dashboard");
		expect(resolveSafeOnboardingRedirect("//evil.example")).toBe("/dashboard");
		expect(resolveSafeOnboardingRedirect("/dashboard\\evil")).toBe(
			"/dashboard"
		);
		expect(resolveSafeOnboardingRedirect("/onboarding")).toBe("/dashboard");
	});
});
