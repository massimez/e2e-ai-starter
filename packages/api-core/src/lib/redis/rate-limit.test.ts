import { afterEach, describe, expect, mock, spyOn, test } from "bun:test";
import { redis } from "./client";
import { checkRateLimit } from "./rate-limit";

describe("Redis rate limit", () => {
	afterEach(() => {
		mock.restore();
	});

	test("checkRateLimit evaluates Redis response when Redis is healthy", async () => {
		const evalSpy = spyOn(redis, "eval").mockResolvedValueOnce([1, 60]);

		const allowed = await checkRateLimit("ip:127.0.0.1", "GET:/ping", 5, 60);
		expect(evalSpy).toHaveBeenCalledTimes(1);
		expect(allowed.success).toBe(true);
		expect(allowed.remaining).toBe(4);

		evalSpy.mockResolvedValueOnce([6, 45]);
		const blocked = await checkRateLimit("ip:127.0.0.1", "GET:/ping", 5, 60);
		expect(blocked.success).toBe(false);
		expect(blocked.remaining).toBe(0);
	});

	test("checkRateLimit throws when Redis returns malformed tuple", async () => {
		spyOn(redis, "eval").mockResolvedValueOnce("unexpected" as never);

		await expect(
			checkRateLimit("ip:127.0.0.1", "GET:/ping", 5, 60)
		).rejects.toThrow("Redis rate limit Lua script returned invalid response");
	});
});
