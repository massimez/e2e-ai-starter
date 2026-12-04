import { afterEach, describe, expect, mock, spyOn, test } from "bun:test";
import { db } from "@workspace/db";
import { Hono } from "hono";
import type { AppEnv } from "../../lib/create-hono-app";
import { organizationRoutes } from "./route";
import { updateOrganizationSchema } from "./schema";
import { transferOwnership } from "./service";

function createQueryChain<T>(result: T) {
	const chain = {
		for: () => chain,
		from: () => chain,
		limit: () => Promise.resolve(result),
		orderBy: () => chain,
		returning: () => Promise.resolve(result),
		set: () => chain,
		// biome-ignore lint/suspicious/noThenProperty: test double emulates Drizzle awaitable builder
		then: <R>(
			onfulfilled?: (value: T) => R | PromiseLike<R>,
			onrejected?: (reason: unknown) => R | PromiseLike<R>
		) => Promise.resolve(result).then(onfulfilled, onrejected),
		where: () => chain,
	};
	return chain;
}

describe("organization routes and ownership transfer", () => {
	afterEach(() => {
		mock.restore();
	});

	test("rejects self-transfer before database transaction", async () => {
		await expect(
			transferOwnership({
				currentOwnerUserId: "user_1",
				newOwnerUserId: "user_1",
				organizationId: "org_1",
			})
		).rejects.toThrow("Target user is already the organization owner");
	});

	test("rejects transfer when requester is not an owner", async () => {
		spyOn(db, "transaction").mockImplementation((async (
			callback: (tx: unknown) => Promise<unknown>
		) => {
			const txMock = {
				select: () =>
					createQueryChain([
						{ id: "mem_1", role: "admin", userId: "user_actor" },
					]),
			};
			return await callback(txMock);
		}) as never);

		await expect(
			transferOwnership({
				currentOwnerUserId: "user_actor",
				newOwnerUserId: "user_target",
				organizationId: "org_1",
			})
		).rejects.toThrow("Only the organization owner can transfer ownership");
	});

	test("rejects transfer to non-admin member", async () => {
		spyOn(db, "transaction").mockImplementation((async (
			callback: (tx: unknown) => Promise<unknown>
		) => {
			const txMock = {
				select: () =>
					createQueryChain([
						{ id: "mem_owner", role: "owner", userId: "user_owner" },
						{ id: "mem_target", role: "member", userId: "user_target" },
					]),
			};
			return await callback(txMock);
		}) as never);

		await expect(
			transferOwnership({
				currentOwnerUserId: "user_owner",
				newOwnerUserId: "user_target",
				organizationId: "org_1",
			})
		).rejects.toThrow(
			"Ownership can only be transferred to an active organization admin"
		);
	});

	test("promotes active admin to owner and demotes current owner atomically", async () => {
		const appliedRoles: Array<{ id: string; role: string }> = [];
		let updateCount = 0;

		spyOn(db, "transaction").mockImplementation((async (
			callback: (tx: unknown) => Promise<unknown>
		) => {
			const txMock = {
				select: () =>
					createQueryChain([
						{ id: "mem_owner", role: "owner", userId: "user_owner" },
						{ id: "mem_admin", role: "admin", userId: "user_admin" },
					]),
				update: () => ({
					set: (vals: { role: string }) => ({
						where: () => ({
							returning: () => {
								updateCount += 1;
								if (updateCount === 1) {
									appliedRoles.push({ id: "promoted", role: vals.role });
									return Promise.resolve([{ userId: "user_admin" }]);
								}
								appliedRoles.push({ id: "demoted", role: vals.role });
								return Promise.resolve([{ userId: "user_owner" }]);
							},
						}),
					}),
				}),
			};
			return await callback(txMock);
		}) as never);

		const result = await transferOwnership({
			currentOwnerUserId: "user_owner",
			newOwnerUserId: "user_admin",
			organizationId: "org_1",
		});

		expect(result).toEqual({
			newOwnerUserId: "user_admin",
			organizationId: "org_1",
			previousOwnerUserId: "user_owner",
		});
		expect(appliedRoles).toEqual([
			{ id: "promoted", role: "owner" },
			{ id: "demoted", role: "admin" },
		]);
	});

	test("updateOrganizationSchema restricts logo to https://, /api/, empty, or null and transfer-ownership requires owner role", async () => {
		expect(
			updateOrganizationSchema.safeParse({
				logo: "https://cdn.example.com/a.png",
			}).success
		).toBe(true);
		expect(
			updateOrganizationSchema.safeParse({ logo: "/api/storage/files/123" })
				.success
		).toBe(true);
		expect(updateOrganizationSchema.safeParse({ logo: "" }).success).toBe(true);
		expect(updateOrganizationSchema.safeParse({ logo: null }).success).toBe(
			true
		);

		expect(
			updateOrganizationSchema.safeParse({ logo: "javascript:alert(1)" })
				.success
		).toBe(false);
		expect(
			updateOrganizationSchema.safeParse({
				logo: "http://insecure.example.com/a.png",
			}).success
		).toBe(false);
		expect(
			updateOrganizationSchema.safeParse({ logo: "//evil.example.com/a.png" })
				.success
		).toBe(false);

		const orgApp = new Hono<AppEnv>()
			.use("*", async (c, next) => {
				c.set("user", {
					email: "admin@example.com",
					id: "user_admin",
					name: "Admin",
				} as never);
				c.set("session", {
					activeOrganizationId: "org_1",
					id: "sess_1",
					userId: "user_admin",
				} as never);
				await next();
			})
			.route("/organizations", organizationRoutes);

		spyOn(db, "select").mockImplementation((() =>
			createQueryChain([{ role: "admin" }])) as never);

		const res = await orgApp.request("/organizations/transfer-ownership", {
			body: JSON.stringify({ newOwnerUserId: "user_other" }),
			headers: { "content-type": "application/json" },
			method: "POST",
		});
		expect(res.status).toBe(403);
	});
});
