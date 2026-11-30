import { afterEach, expect, mock, spyOn, test } from "bun:test";
import {
	hasInFlightRagIndexing,
	indexWorkspaceFile,
} from "./use-storage-workspace";

afterEach(() => {
	mock.restore();
});

test("posts to the file indexing route with workspace and session context", async () => {
	const uploadId = "550e8400-e29b-41d4-a716-446655440000";
	const data = { errorMessage: null, status: "accepted" } as const;
	const request = spyOn(globalThis, "fetch").mockResolvedValueOnce(
		Response.json({ data, success: true })
	);

	expect(await indexWorkspaceFile(uploadId, "org_alpha")).toEqual(data);
	const [url, init] = request.mock.calls[0] ?? [];
	expect(new URL(String(url), "http://localhost").pathname).toBe(
		`/api/storage/files/${uploadId}/reindex`
	);
	expect(init).toMatchObject({ credentials: "include", method: "POST" });
	expect(new Headers(init?.headers).get("x-organization-id")).toBe("org_alpha");
});

test("hasInFlightRagIndexing detects active background indexing states only", () => {
	expect(hasInFlightRagIndexing(undefined)).toBe(false);
	expect(hasInFlightRagIndexing([{ ragStatus: "ready" } as never])).toBe(false);
	expect(hasInFlightRagIndexing([{ ragStatus: "failed" } as never])).toBe(
		false
	);
	expect(hasInFlightRagIndexing([{ ragStatus: "extracting" } as never])).toBe(
		true
	);
	expect(hasInFlightRagIndexing([{ ragStatus: "queued" } as never])).toBe(true);
	expect(hasInFlightRagIndexing([{ ragStatus: "processing" } as never])).toBe(
		true
	);
});
