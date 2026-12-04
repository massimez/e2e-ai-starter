import { expect, test } from "bun:test";
import { isSensitiveReadPath } from "./audit";

test("flags sensitive read endpoints and ignores benign reads", () => {
	expect(isSensitiveReadPath("/api/storage/files/123")).toBe(true);
	expect(isSensitiveReadPath("/api/auth/admin/list-users")).toBe(true);
	expect(isSensitiveReadPath("/api/admin/audit/export")).toBe(true);
	expect(isSensitiveReadPath("/api/auth/organization/list")).toBe(false);
	expect(isSensitiveReadPath("/api/admin/audit")).toBe(false);
	expect(isSensitiveReadPath("/api/health/ready")).toBe(false);
});
