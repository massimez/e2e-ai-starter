import { expect, test } from "bun:test";
import { isBlockedIpAddress } from "@workspace/shared/network";

test("blocks private, loopback, metadata, and non-global IPs while allowing public IPs", () => {
	expect(isBlockedIpAddress("127.0.0.1")).toBe(true);
	expect(isBlockedIpAddress("10.0.0.5")).toBe(true);
	expect(isBlockedIpAddress("169.254.169.254")).toBe(true);
	expect(isBlockedIpAddress("::1")).toBe(true);
	expect(isBlockedIpAddress("::ffff:127.0.0.1")).toBe(true);
	expect(isBlockedIpAddress("fd00::1")).toBe(true);
	expect(isBlockedIpAddress("fe80::1")).toBe(true);
	expect(isBlockedIpAddress("2001:db8::1")).toBe(true);
	expect(isBlockedIpAddress("not-an-ip")).toBe(true);

	expect(isBlockedIpAddress("8.8.8.8")).toBe(false);
	expect(isBlockedIpAddress("1.1.1.1")).toBe(false);
	expect(isBlockedIpAddress("2606:4700:4700::1111")).toBe(false);
	expect(isBlockedIpAddress("::ffff:8.8.8.8")).toBe(false);
});
