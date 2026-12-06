import { ApiError } from "@workspace/web-core/api-client";
import type { useTranslations } from "next-intl";

export class StorageUploadError extends Error {}

export function getStorageErrorMessage(
	error: unknown,
	t: ReturnType<typeof useTranslations<"Files.errors">>,
	fallback: string
): string {
	if (error instanceof StorageUploadError) {
		return error.message;
	}
	if (!(error instanceof ApiError)) {
		return fallback;
	}

	switch (error.code ?? error.issues?.[0]?.code) {
		case "STORAGE_FOLDER_NAME_TAKEN":
			return t("folderNameTaken");
		case "STORAGE_QUOTA_EXCEEDED":
			return t("quotaExceeded");
		case "STORAGE_UNAVAILABLE":
			return t("unavailable");
		default:
			break;
	}

	switch (error.status) {
		case 401:
			return t("signInRequired");
		case 403:
			return t("forbidden");
		case 404:
			return t("notFound");
		case 429:
			return t("rateLimited");
		default:
			return fallback;
	}
}
