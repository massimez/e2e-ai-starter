import { describe, expect, test } from "bun:test";
import { Hono } from "hono";
import type { AppEnv } from "./create-hono-app";
import { extractClientIp, isTrustedProxyIp } from "./ip";

describe("proxy trust and client IP extraction", () => {
	test("matches exact IPs and IPv4/IPv6 CIDR subnets safely", () => {
		expect(isTrustedProxyIp("10.24.19.8", ["10.0.0.0/8"])).toBe(true);
		expect(isTrustedProxyIp("192.168.1.5", ["10.0.0.0/8"])).toBe(false);
		expect(isTrustedProxyIp("172.16.0.1", ["172.16.0.1"])).toBe(true);
		expect(isTrustedProxyIp("2001:db8:1::1", ["2001:db8::/32"])).toBe(true);
		expect(isTrustedProxyIp(null, ["10.0.0.0/8"])).toBe(false);
	});

	test("ignores spoofed forwarding headers when direct peer is not a trusted proxy", async () => {
		let resolvedIp: string | null = null;
		const app = new Hono<AppEnv>().get("/ip", (c) => {
			resolvedIp = extractClientIp(c);
			return c.text("ok");
		});

		await app.fetch(
			new Request("http://localhost/ip", {
				headers: {
					"cf-connecting-ip": "1.2.3.4",
					"x-forwarded-for": "5.6.7.8",
				},
			}),
			{ remoteAddress: "::ffff:203.0.113.10" } as never
		);

		expect(resolvedIp as string | null).toBe("203.0.113.10");
	});
});
