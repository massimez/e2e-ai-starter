import { createTenantRequestContext } from "@workspace/ai-core";
import { auth, ForbiddenError } from "@workspace/api-core";
import { logWarning } from "@workspace/shared/logger";
import { isOrgAdminRole } from "@workspace/shared/permissions";
import type { AiRepository } from "./repository";

async function resolveMemberRole(
	organizationId: string,
	userId: string,
	repository: AiRepository
): Promise<string> {
	const role = await repository.findMemberRole(organizationId, userId);
	if (!role) {
		throw new ForbiddenError("Active workspace membership is required");
	}
	return role;
}

export async function checkAiOrgPermission(params: {
	action: string;
	headers: Headers;
	organizationId: string;
	resource: string;
}): Promise<boolean> {
	try {
		const result = await auth.api.hasPermission({
			body: {
				organizationId: params.organizationId,
				permissions: {
					[params.resource]: [params.action],
				},
			},
			headers: params.headers,
		});
		return Boolean(result?.success);
	} catch {
		logWarning("AIService:Permission", "Workspace permission check failed", {
			action: params.action,
			organizationId: params.organizationId,
			resource: params.resource,
		});
		return false;
	}
}

export interface TenantAiRequest {
	headers?: Headers;
	organizationId: string;
	requestId?: string;
	userId: string;
}

export async function resolveTenantAiContext(
	params: TenantAiRequest,
	modelId: string,
	repository: AiRepository
) {
	const userRole = await resolveMemberRole(
		params.organizationId,
		params.userId,
		repository
	);
	const headers = params.headers ?? new Headers();
	const [canReadStorage, canUpdateOrganization] = await Promise.all([
		checkAiOrgPermission({
			action: "read",
			headers,
			organizationId: params.organizationId,
			resource: "storage",
		}),
		checkAiOrgPermission({
			action: "update",
			headers,
			organizationId: params.organizationId,
			resource: "organization",
		}),
	]);
	const canReadMemberEmails = isOrgAdminRole(userRole) || canUpdateOrganization;

	return createTenantRequestContext({
		canReadMemberEmails,
		canReadStorage,
		modelId,
		organizationId: params.organizationId,
		requestId: params.requestId,
		userId: params.userId,
		userRole,
	});
}
