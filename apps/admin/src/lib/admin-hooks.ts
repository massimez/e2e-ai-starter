"use client";

import {
	type QueryClient,
	useMutation,
	useQuery,
	useQueryClient,
} from "@tanstack/react-query";
import { extractErrorMessage } from "@workspace/ui/lib/utils";
import {
	ApiError,
	client,
	type InferResponseType,
	parseApiResponse,
} from "@workspace/web-core/api-client";
import type { BillingOrderStatus } from "@workspace/web-core/billing";

export type AdminOverviewResponse = InferResponseType<
	typeof client.api.admin.overview.$get,
	200
>["data"];
type AdminUsersPageResponse = InferResponseType<
	typeof client.api.admin.users.$get,
	200
>["data"];
export type AdminUserListItem = AdminUsersPageResponse["items"][number];
export type AdminUserDetailResponse = InferResponseType<
	(typeof client.api.admin.users)[":userId"]["$get"],
	200
>["data"];
type AdminOrganizationsPageResponse = InferResponseType<
	typeof client.api.admin.organizations.$get,
	200
>["data"];
export type AdminOrganizationDetailResponse = InferResponseType<
	(typeof client.api.admin.organizations)[":organizationId"]["$get"],
	200
>["data"];
type AdminWalletChargesResponse = InferResponseType<
	(typeof client.api.admin.organizations)[":organizationId"]["wallet"]["charges"]["$get"],
	200
>["data"];
type AdminWalletGrantResponse = InferResponseType<
	(typeof client.api.admin.organizations)[":organizationId"]["wallet"]["grants"]["$post"],
	200
>["data"];
type AdminWalletReverseResponse = InferResponseType<
	(typeof client.api.admin.organizations)[":organizationId"]["wallet"]["charges"][":entryId"]["reverse"]["$post"],
	200
>["data"];
export type AdminBillingPack = InferResponseType<
	typeof client.api.admin.billing.packs.$get,
	200
>["data"][number];
type AdminBillingOrdersPageResponse = InferResponseType<
	typeof client.api.admin.billing.orders.$get,
	200
>["data"];
export type AuditLogsPageResponse = InferResponseType<
	typeof client.api.admin.audit.$get,
	200
>["data"];
export type AuditLogEntry = AuditLogsPageResponse["items"][number];
export type AdminSystemStatusResponse = InferResponseType<
	typeof client.api.admin.system.$get,
	200
>["data"];
type AdminRetentionTriggerResponse = InferResponseType<
	typeof client.api.admin.system.retention.run.$post,
	202
>["data"];
type AdminStorageCleanupResponse = InferResponseType<
	(typeof client.api.admin.system)["storage-cleanup"]["$post"],
	200
>["data"];

export type AuditScopeFilter = "all" | "global" | "organization";

export interface AdminPagination {
	hasMore: boolean;
	limit: number;
	page: number;
	total: number;
	totalPages: number;
}

interface AdminUserQueryFilters {
	limit?: number;
	page?: number;
	role?: "all" | "admin" | "user";
	search?: string;
	status?: "all" | "active" | "banned";
	twoFactor?: "all" | "enabled" | "disabled";
}

interface AdminOrganizationQueryFilters {
	limit?: number;
	page?: number;
	search?: string;
}

interface AdminAuditLogQueryFilters {
	action?: string;
	entityType?: string;
	from?: string;
	limit?: number;
	organizationId?: string;
	page?: number;
	scope?: AuditScopeFilter;
	search?: string;
	to?: string;
	userId?: string;
}

export interface AdminBillingOrderQueryFilters {
	hasShortfall?: "all" | "true" | "false";
	limit?: number;
	organizationId?: string;
	page?: number;
	status?: BillingOrderStatus | "all";
}

const adminKeys = {
	audit: (filters: AdminAuditLogQueryFilters) =>
		["admin", "audit", "list", filters] as const,
	billingOrders: (filters: AdminBillingOrderQueryFilters) =>
		["admin", "billing", "orders", filters] as const,
	billingPacks: ["admin", "billing", "packs"] as const,
	organizationDetail: (organizationId: string) =>
		["admin", "organizations", "detail", organizationId] as const,
	organizations: (filters: AdminOrganizationQueryFilters) =>
		["admin", "organizations", "list", filters] as const,
	organizationsAll: ["admin", "organizations"] as const,
	overview: ["admin", "overview"] as const,
	system: ["admin", "system"] as const,
	userDetail: (userId: string) => ["admin", "users", "detail", userId] as const,
	users: (filters: AdminUserQueryFilters) =>
		["admin", "users", "list", filters] as const,
	usersAll: ["admin", "users"] as const,
};

function serializeQueryParams(
	filters: Record<string, string | number | undefined>
): Record<string, string> {
	const query: Record<string, string> = {};
	for (const [key, value] of Object.entries(filters)) {
		if (value === undefined) {
			continue;
		}
		const normalized = typeof value === "string" ? value.trim() : String(value);
		if (normalized.length > 0) {
			query[key] = normalized;
		}
	}
	return query;
}

function invalidateUserQueries(queryClient: QueryClient) {
	return Promise.all([
		queryClient.invalidateQueries({ queryKey: adminKeys.usersAll }),
		queryClient.invalidateQueries({ queryKey: adminKeys.overview }),
	]);
}

function invalidateOrganizationQueries(queryClient: QueryClient) {
	return Promise.all([
		queryClient.invalidateQueries({ queryKey: adminKeys.organizationsAll }),
		queryClient.invalidateQueries({ queryKey: adminKeys.overview }),
	]);
}

const EMPTY_JSON_POST_OPTIONS = {
	headers: { "Content-Type": "application/json" },
	init: { body: "{}" },
} as const;

export function useAdminOverview() {
	return useQuery<AdminOverviewResponse>({
		queryFn: async ({ signal }) =>
			await parseApiResponse<AdminOverviewResponse>(
				await client.api.admin.overview.$get(undefined, { init: { signal } })
			),
		queryKey: adminKeys.overview,
		staleTime: 15_000,
	});
}

export function useAdminUsers(filters: AdminUserQueryFilters) {
	return useQuery<AdminUsersPageResponse>({
		placeholderData: (previous) => previous,
		queryFn: async ({ signal }) =>
			await parseApiResponse<AdminUsersPageResponse>(
				await client.api.admin.users.$get(
					{
						query: serializeQueryParams({ ...filters }),
					},
					{ init: { signal } }
				)
			),
		queryKey: adminKeys.users(filters),
		staleTime: 15_000,
	});
}

export function useAdminUserDetail(userId: string | null) {
	return useQuery<AdminUserDetailResponse>({
		enabled: Boolean(userId),
		queryFn: async ({ signal }) => {
			if (!userId) {
				throw new Error("User ID is required");
			}
			return await parseApiResponse<AdminUserDetailResponse>(
				await client.api.admin.users[":userId"].$get(
					{ param: { userId } },
					{ init: { signal } }
				)
			);
		},
		queryKey: adminKeys.userDetail(userId ?? ""),
		staleTime: 10_000,
	});
}

export function useUpdateAdminUserRole() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: async (params: { role: "admin" | "user"; userId: string }) =>
			await parseApiResponse(
				await client.api.admin.users[":userId"].role.$patch({
					json: { role: params.role },
					param: { userId: params.userId },
				})
			),
		onSuccess: () => invalidateUserQueries(queryClient),
	});
}

export function useBanAdminUser() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: async (params: {
			expiresInDays?: number;
			reason: string;
			userId: string;
		}) =>
			await parseApiResponse(
				await client.api.admin.users[":userId"].ban.$post({
					json: {
						expiresInDays: params.expiresInDays,
						reason: params.reason,
					},
					param: { userId: params.userId },
				})
			),
		onSuccess: () => invalidateUserQueries(queryClient),
	});
}

export function useUnbanAdminUser() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: async (userId: string) =>
			await parseApiResponse(
				await client.api.admin.users[":userId"].unban.$post(
					{
						param: { userId },
					},
					EMPTY_JSON_POST_OPTIONS
				)
			),
		onSuccess: () => invalidateUserQueries(queryClient),
	});
}

export function useRevokeAdminUserSession() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: async (params: { sessionId: string; userId: string }) =>
			await parseApiResponse(
				await client.api.admin.users[":userId"].sessions[":sessionId"].$delete({
					param: { sessionId: params.sessionId, userId: params.userId },
				})
			),
		onSuccess: () => invalidateUserQueries(queryClient),
	});
}

export function useRevokeAllAdminUserSessions() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: async (userId: string) =>
			await parseApiResponse<{ revokedCount: number; userId: string }>(
				await client.api.admin.users[":userId"].sessions.$delete({
					param: { userId },
				})
			),
		onSuccess: () => invalidateUserQueries(queryClient),
	});
}

export function useAdminOrganizations(filters: AdminOrganizationQueryFilters) {
	return useQuery<AdminOrganizationsPageResponse>({
		placeholderData: (previous) => previous,
		queryFn: async ({ signal }) =>
			await parseApiResponse<AdminOrganizationsPageResponse>(
				await client.api.admin.organizations.$get(
					{
						query: serializeQueryParams({ ...filters }),
					},
					{ init: { signal } }
				)
			),
		queryKey: adminKeys.organizations(filters),
		staleTime: 15_000,
	});
}

export function useAdminOrganizationDetail(organizationId: string | null) {
	return useQuery<AdminOrganizationDetailResponse>({
		enabled: Boolean(organizationId),
		queryFn: async ({ signal }) => {
			if (!organizationId) {
				throw new Error("Organization ID is required");
			}
			return await parseApiResponse<AdminOrganizationDetailResponse>(
				await client.api.admin.organizations[":organizationId"].$get(
					{
						param: { organizationId },
					},
					{ init: { signal } }
				)
			);
		},
		queryKey: adminKeys.organizationDetail(organizationId ?? ""),
		staleTime: 10_000,
	});
}

export function useUpdateAdminOrganizationStorageLimit() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: async (params: {
			organizationId: string;
			storageLimitBytes: number;
		}) =>
			await parseApiResponse(
				await client.api.admin.organizations[":organizationId"][
					"storage-limit"
				].$patch({
					json: { storageLimitBytes: params.storageLimitBytes },
					param: { organizationId: params.organizationId },
				})
			),
		onSuccess: () => invalidateOrganizationQueries(queryClient),
	});
}

export function useGrantAdminWorkspaceCredits() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: async (params: {
			credits: number;
			operationId: string;
			organizationId: string;
			reason: string;
		}) =>
			await parseApiResponse<AdminWalletGrantResponse>(
				await client.api.admin.organizations[
					":organizationId"
				].wallet.grants.$post(
					{
						json: { credits: params.credits, reason: params.reason },
						param: { organizationId: params.organizationId },
					},
					{ headers: { "Idempotency-Key": params.operationId } }
				)
			),
		onSuccess: () =>
			queryClient.invalidateQueries({ queryKey: adminKeys.overview }),
	});
}

export function useFindAdminWalletCharges(organizationId: string) {
	return useMutation({
		mutationFn: async (requestId: string) =>
			await parseApiResponse<AdminWalletChargesResponse>(
				await client.api.admin.organizations[
					":organizationId"
				].wallet.charges.$get({
					param: { organizationId },
					query: { requestId },
				})
			),
	});
}

export function useReverseAdminWalletCharge(organizationId: string) {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: async (params: { entryId: string; reason: string }) =>
			await parseApiResponse<AdminWalletReverseResponse>(
				await client.api.admin.organizations[":organizationId"].wallet.charges[
					":entryId"
				].reverse.$post({
					json: { reason: params.reason },
					param: { entryId: params.entryId, organizationId },
				})
			),
		onSuccess: () =>
			queryClient.invalidateQueries({ queryKey: adminKeys.overview }),
	});
}

export function useAdminAuditLogs(
	filters: AdminAuditLogQueryFilters,
	enabled = true
) {
	return useQuery<AuditLogsPageResponse>({
		enabled,
		placeholderData: (previous) => previous,
		queryFn: async ({ signal }) =>
			await parseApiResponse<AuditLogsPageResponse>(
				await client.api.admin.audit.$get(
					{
						query: serializeQueryParams({ ...filters }),
					},
					{ init: { signal } }
				)
			),
		queryKey: adminKeys.audit(filters),
		staleTime: 15_000,
	});
}

const CONTENT_DISPOSITION_FILENAME_REGEX = /filename="?(?<filename>[^";]+)"?/iu;

export async function exportAdminAuditLogs(params: {
	filters: Omit<AdminAuditLogQueryFilters, "page">;
	format: "csv" | "json";
}): Promise<{ filename: string }> {
	const response = await client.api.admin.audit.export.$get({
		query: {
			...serializeQueryParams({ ...params.filters }),
			format: params.format,
		},
	});

	if (!response.ok) {
		const message = await extractErrorMessage(
			response,
			`Audit export failed with status ${response.status}`
		);
		throw new ApiError(message, response.status);
	}

	const blob = await response.blob();
	const header = response.headers.get("content-disposition");
	const filename =
		(header &&
			CONTENT_DISPOSITION_FILENAME_REGEX.exec(header)?.groups?.filename) ||
		`audit-logs-platform-${new Date().toISOString().slice(0, 10)}.${params.format}`;

	const objectUrl = URL.createObjectURL(blob);
	try {
		const link = document.createElement("a");
		link.href = objectUrl;
		link.download = filename;
		document.body.appendChild(link);
		link.click();
		link.remove();
	} finally {
		URL.revokeObjectURL(objectUrl);
	}

	return { filename };
}

export function useAdminSystemStatus() {
	return useQuery<AdminSystemStatusResponse>({
		queryFn: async ({ signal }) =>
			await parseApiResponse<AdminSystemStatusResponse>(
				await client.api.admin.system.$get(undefined, { init: { signal } })
			),
		queryKey: adminKeys.system,
		staleTime: 10_000,
	});
}

export function useTriggerRetentionSweep() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: async () =>
			await parseApiResponse<AdminRetentionTriggerResponse>(
				await client.api.admin.system.retention.run.$post(
					undefined,
					EMPTY_JSON_POST_OPTIONS
				)
			),
		onSuccess: () =>
			queryClient.invalidateQueries({ queryKey: adminKeys.system }),
	});
}

export function useTriggerStorageCleanup() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: async () =>
			await parseApiResponse<AdminStorageCleanupResponse>(
				await client.api.admin.system["storage-cleanup"].$post(
					undefined,
					EMPTY_JSON_POST_OPTIONS
				)
			),
		onSuccess: () =>
			queryClient.invalidateQueries({ queryKey: adminKeys.system }),
	});
}

export function useAdminBillingPacks() {
	return useQuery<AdminBillingPack[]>({
		queryFn: async ({ signal }) =>
			await parseApiResponse<AdminBillingPack[]>(
				await client.api.admin.billing.packs.$get(undefined, {
					init: { signal },
				})
			),
		queryKey: adminKeys.billingPacks,
		staleTime: 15_000,
	});
}

export interface AdminBillingPackPriceInput {
	amountMinor: number;
	currency: string;
	providerPriceIds?: Record<string, string>;
}

interface AdminBillingPackInput {
	active: boolean;
	credits: number;
	description: string;
	name: string;
	prices: AdminBillingPackPriceInput[];
	slug: string;
	sortOrder: number;
}

export function useCreateAdminBillingPack() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: async (input: AdminBillingPackInput) =>
			await parseApiResponse<AdminBillingPack>(
				await client.api.admin.billing.packs.$post({ json: input })
			),
		onSuccess: () =>
			queryClient.invalidateQueries({ queryKey: adminKeys.billingPacks }),
	});
}

export function useUpdateAdminBillingPack() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: async ({
			packId,
			...patch
		}: Partial<AdminBillingPackInput> & { packId: string }) =>
			await parseApiResponse<AdminBillingPack>(
				await client.api.admin.billing.packs[":packId"].$patch({
					json: patch,
					param: { packId },
				})
			),
		onSuccess: () =>
			queryClient.invalidateQueries({ queryKey: adminKeys.billingPacks }),
	});
}

export function useAdminBillingOrders(filters: AdminBillingOrderQueryFilters) {
	return useQuery<AdminBillingOrdersPageResponse>({
		placeholderData: (previous) => previous,
		queryFn: async ({ signal }) =>
			await parseApiResponse<AdminBillingOrdersPageResponse>(
				await client.api.admin.billing.orders.$get(
					{
						query: serializeQueryParams({
							hasShortfall:
								filters.hasShortfall === "all"
									? undefined
									: filters.hasShortfall,
							limit: filters.limit,
							organizationId: filters.organizationId,
							page: filters.page,
							status: filters.status === "all" ? undefined : filters.status,
						}),
					},
					{ init: { signal } }
				)
			),
		queryKey: adminKeys.billingOrders(filters),
		staleTime: 10_000,
	});
}
