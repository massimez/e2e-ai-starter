import { afterEach, expect, mock, spyOn, test } from "bun:test";
import { auth } from "../../lib/auth/index";
import { createApp } from "../../lib/create-hono-app";
import { authRoutes } from "./route";

afterEach(() => mock.restore());

test("checks organization mutations without refreshing the session", async () => {
	const getSession = spyOn(auth.api, "getSession")
		.mockResolvedValueOnce({
			session: { impersonatedBy: null },
		} as never)
		.mockResolvedValueOnce({
			session: { impersonatedBy: "usr_admin" },
		} as never);
	const handler = spyOn(auth, "handler").mockResolvedValue(
		new Response(null, { status: 204 })
	);
	const app = createApp().route("/api/auth", authRoutes);

	const updateOrganization = () =>
		app.request("/api/auth/organization/update", { method: "POST" });

	expect((await updateOrganization()).status).toBe(204);
	expect((await updateOrganization()).status).toBe(403);
	expect(handler).toHaveBeenCalledTimes(1);
	expect(getSession).toHaveBeenCalledWith(
		expect.objectContaining({
			query: { disableCookieCache: true, disableRefresh: true },
		})
	);
});
