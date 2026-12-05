import { expect, test } from "bun:test";
import {
	formatBytes,
	isAllowedContentType,
	isValidFileSize,
	STORAGE_CONFIG,
} from "@workspace/shared/storage";

test("blocks SVG MIME type and invalid file sizes", () => {
	expect(
		(STORAGE_CONFIG.ALLOWED_CONTENT_TYPES as readonly string[]).includes(
			"image/svg+xml"
		)
	).toBe(false);
	expect(isAllowedContentType("image/svg+xml")).toBe(false);
	expect(isAllowedContentType("image/png; charset=utf-8")).toBe(true);
	expect(isAllowedContentType("application/pdf")).toBe(true);

	expect(isValidFileSize(0)).toBe(false);
	expect(isValidFileSize(1.5)).toBe(false);
	expect(isValidFileSize(STORAGE_CONFIG.MAX_FILE_SIZE + 1)).toBe(false);
	expect(isValidFileSize(STORAGE_CONFIG.MAX_FILE_SIZE)).toBe(true);
	expect(formatBytes(1024 * 1024)).toBe("1 MB");
});
