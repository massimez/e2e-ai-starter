import { expect, test } from "bun:test";
import { isPgErrorCode } from "./errors";

test("isPgErrorCode matches direct and wrapped Postgres error codes", () => {
	expect(isPgErrorCode({ code: "23505" }, "23505")).toBe(true);
	expect(isPgErrorCode({ cause: { code: "23505" } }, "23505")).toBe(true);
	expect(isPgErrorCode({ cause: { code: "23503" } }, "23505")).toBe(false);
	expect(isPgErrorCode(null, "23505")).toBe(false);
});
