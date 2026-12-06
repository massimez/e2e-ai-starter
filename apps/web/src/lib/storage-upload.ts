import {
	formatBytes,
	IMAGE_UPLOAD_CONTENT_TYPES,
	STORAGE_CONFIG,
} from "@workspace/shared/storage";
import {
	client,
	orgHeadersInit,
	parseApiResponse,
} from "@workspace/web-core/api-client";

export interface ImageUploadValidationMessages {
	invalidType?: string;
	maxSize?: (formattedMaxBytes: string) => string;
}

export interface StorageUploadMessages {
	missingFileUrl?: string;
	uploadFailed?: string;
}

export const WORKSPACE_LOGO_MAX_BYTES = STORAGE_CONFIG.BYTES_PER_MB * 5;

export function validateImageUploadFile(
	file: File,
	maxBytes = WORKSPACE_LOGO_MAX_BYTES,
	messages?: ImageUploadValidationMessages
): string | null {
	if (!IMAGE_UPLOAD_CONTENT_TYPES.some((type) => type === file.type)) {
		return (
			messages?.invalidType ??
			"Please upload a valid image file (PNG, JPG, WebP, or GIF)"
		);
	}
	if (file.size > maxBytes) {
		const formattedMax = formatBytes(maxBytes, 0);
		return (
			messages?.maxSize?.(formattedMax) ??
			`Image file size must be under ${formattedMax}`
		);
	}
	return null;
}

export function resolveDisplayFileName({
	fileKey,
	metadata,
}: {
	fileKey: string;
	metadata: Record<string, unknown> | null;
}): string {
	const originalName = metadata?.originalName;
	if (typeof originalName === "string" && originalName.trim()) {
		return originalName.trim();
	}
	return fileKey.split("/").at(-1) || fileKey;
}

export async function uploadFileToStorage(
	file: File,
	messages?: StorageUploadMessages,
	organizationId?: string
): Promise<string> {
	const orgHeaders = orgHeadersInit(organizationId);
	const presignRes = await client.api.storage.presign.$post(
		{
			json: {
				contentType: file.type,
				fileName: file.name,
				size: file.size,
			},
		},
		orgHeaders
	);
	const uploadData = await parseApiResponse<{
		fileKey: string;
		fileUrl?: string;
		publicUrl?: string;
		url: string;
	}>(presignRes);

	const uploadRes = await fetch(uploadData.url, {
		body: file,
		headers: {
			"Content-Type": file.type,
			"If-None-Match": "*",
		},
		method: "PUT",
	});

	if (!uploadRes.ok) {
		throw new Error(
			messages?.uploadFailed ?? "Failed to upload image to storage service"
		);
	}

	const commitRes = await client.api.storage.commit.$post(
		{
			json: {
				fileKeys: [uploadData.fileKey],
			},
		},
		orgHeaders
	);
	await parseApiResponse(commitRes);

	const resolvedUrl = uploadData.fileUrl ?? uploadData.publicUrl;
	if (!resolvedUrl) {
		throw new Error(
			messages?.missingFileUrl ?? "Storage service did not return a file URL"
		);
	}

	return resolvedUrl;
}
