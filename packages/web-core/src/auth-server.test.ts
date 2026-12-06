import { afterEach, describe, expect, test } from "bun:test";
import {
	hasActiveBan,
	isActivePlatformAdmin,
	type ServerSession,
} from "./auth-server";
import { getInternalApiUrl } from "./env";

function createSession(
	overrides: {
		session?: Partial<ServerSession["session"]>;
		user?: Partial<ServerSession["user"]>;
	} = {}
): ServerSession {
	return {
		session: {
			activeOrganizationId: null,
			id: "sess_1",
			impersonatedBy: null,
			...overrides.session,
		},
		user: {
			banExpires: null,
			banned: false,
			createdAt: "2026-01-01T00:00:00.000Z",
			email: "admin@example.com",
			id: "usr_1",
			name: "Admin",
			role: "admin",
			...overrides.user,
		},
	};
}

describe("@workspace/web-core auth-server guards", () => {
	test("hasActiveBan detects permanent, future, expired, and invalid ban expirations", () => {
		expect(hasActiveBan({ banned: false })).toBe(false);
		expect(hasActiveBan({ banExpires: null, banned: true })).toBe(true);
		expect(
			hasActiveBan({
				banExpires: new Date(Date.now() + 60_000).toISOString(),
				banned: true,
			})
		).toBe(true);
		expect(
			hasActiveBan({
				banExpires: new Date(Date.now() - 60_000).toISOString(),
				banned: true,
			})
		).toBe(false);
		expect(hasActiveBan({ banExpires: "not-a-date", banned: true })).toBe(
			false
		);
	});

	test("isActivePlatformAdmin allows only active non-impersonated platform admins", () => {
		expect(isActivePlatformAdmin(null)).toBe(false);
		expect(isActivePlatformAdmin(undefined)).toBe(false);
		expect(
			isActivePlatformAdmin(createSession({ user: { role: "user" } }))
		).toBe(false);
		expect(
			isActivePlatformAdmin(createSession({ user: { role: "owner" } }))
		).toBe(false);
		expect(
			isActivePlatformAdmin(
				createSession({ user: { banned: true, role: "admin" } })
			)
		).toBe(false);
		expect(
			isActivePlatformAdmin(
				createSession({
					session: { impersonatedBy: "usr_other" },
					user: { role: "admin" },
				})
			)
		).toBe(false);
		expect(
			isActivePlatformAdmin(
				createSession({
					user: {
						banExpires: new Date(Date.now() - 60_000).toISOString(),
						banned: true,
						role: "admin",
					},
				})
			)
		).toBe(true);
		expect(isActivePlatformAdmin(createSession())).toBe(true);
	});

	const originalInternalApiUrl = process.env.INTERNAL_API_URL;
	afterEach(() => {
		if (originalInternalApiUrl === undefined) {
			delete process.env.INTERNAL_API_URL;
		} else {
			process.env.INTERNAL_API_URL = originalInternalApiUrl;
		}
	});

	test("getInternalApiUrl strips trailing slashes so internal auth fetches never double-slash", () => {
		process.env.INTERNAL_API_URL = "http://api:3001///";
		expect(getInternalApiUrl()).toBe("http://api:3001");
	});
});
