import { expect, test } from "bun:test";
import { createApp } from "../lib/create-hono-app";
import { requireTrustedAdminOrigin } from "./request-guards";

test("admin origin guard allows server-side reads while protecting cookie-authenticated writes", async () => {
	const app = createApp()
		.use("/test", requireTrustedAdminOrigin)
		.get("/test", (c) => c.text("ok"))
		.post("/test", (c) => c.text("ok"));
	const headers = { Cookie: "better-auth.session_token=test" };

	const read = await app.request("/test", { headers });
	const write = await app.request("/test", { headers, method: "POST" });

	expect(read.status).toBe(200);
	expect(write.status).toBe(403);
});
