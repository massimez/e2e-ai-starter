import { describe, expect, spyOn, test } from "bun:test";
import type { OrgPermission } from "@workspace/shared/permissions";
import { auth, type Session } from "../lib/auth";

interface TenantRouteCase {
	path: string;
	permission: OrgPermission;
	request: (
		path: string,
		headers: Record<string, string>
	) => Response | Promise<Response>;
	successStatus?: number;
}

export function createTestSession(
	activeOrganizationId: string | null
): Session {
	const now = new Date();
	return {
		session: {
			activeOrganizationId,
			id: "session_test",
			userId: "user_test",
			token: "test_session_token",
			createdAt: now,
			updatedAt: now,
			expiresAt: new Date(now.getTime() + 3_600_000),
		},
		user: {
			id: "user_test",
			role: "user",
			banned: false,
			locale: "en",
			twoFactorEnabled: false,
			email: "tester@example.com",
			emailVerified: true,
			name: "Tester",
			createdAt: now,
			updatedAt: now,
		},
	};
}

/** Supply a request with valid input and stub the endpoint's side effects in beforeEach. */
export function describeTenantRoute({
	path,
	permission,
	request,
	successStatus = 200,
}: TenantRouteCase) {
	const [resource, action] = permission.split(":");
	if (!(resource && action)) {
		throw new Error("Expected a resource:action permission");
	}
	describe(`${path} requires ${permission}`, () => {
		const organizationId = "org_test";
		const session = createTestSession(organizationId);
		const cases = [
			{ name: "no session", session: null, status: 401 },
			{
				name: "no active workspace",
				session: createTestSession(null),
				status: 400,
			},
			{ name: "different workspace", session, status: 403, mismatch: true },
			{ name: "permission denied", session, status: 403, allowed: false },
			{
				name: "permission granted",
				session,
				status: successStatus,
				allowed: true,
			},
		] as const;
		for (const scenario of cases) {
			test(scenario.name, async () => {
				const getSession = spyOn(auth.api, "getSession").mockResolvedValue(
					scenario.session
				);
				const check = spyOn(auth.api, "hasPermission").mockResolvedValue({
					error: null,
					success: "allowed" in scenario && scenario.allowed,
				});
				try {
					const response = await request(
						path,
						"mismatch" in scenario ? { "x-organization-id": "org_other" } : {}
					);
					expect(response.status).toBe(scenario.status);
					if ("allowed" in scenario) {
						expect(check).toHaveBeenCalledTimes(1);
						expect(check).toHaveBeenCalledWith(
							expect.objectContaining({
								body: { organizationId, permissions: { [resource]: [action] } },
							})
						);
					} else {
						expect(check).not.toHaveBeenCalled();
					}
				} finally {
					check.mockRestore();
					getSession.mockRestore();
				}
			});
		}
	});
}
