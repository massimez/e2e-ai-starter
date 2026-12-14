"use client";

import {
	type QueryClient,
	type QueryKey,
	useMutation,
	useQuery,
	useQueryClient,
} from "@tanstack/react-query";
import { extractErrorMessage } from "@workspace/ui/lib/utils";
import {
	ApiError,
	client,
	type InferResponseType,
	parseApiData,
} from "@workspace/web-core/api-client";
import type { BillingOrderStatus } from "@workspace/web-core/billing";

export type AdminOverviewResponse = InferResponseType<
	typeof client.api.admin.overview.$get,
	200
>["data"];
export type AdminUserListItem = InferResponseType<
	typeof client.api.admin.users.$get,
	200
>["data"]["items"][number];
export type AdminUserDetailResponse = InferResponseType<
	(typeof client.api.admin.users)[":userId"]["$get"],
	200
>["data"];
export type AdminOrganizationDetailResponse = InferResponseType<
	(typeof client.api.admin.organizations)[":organizationId"]["$get"],
	200
>["data"];
export type AdminBillingPack = InferResponseType<
	typeof client.api.admin.billing.packs.$get,
	200
>["data"][number];
export type AuditLogsPageResponse = InferResponseType<
	typeof client.api.admin.audit.$get,
	200
>["data"];
export type AuditLogEntry = AuditLogsPageResponse["items"][number];
export type AdminSystemStatusResponse = InferResponseType<
	typeof client.api.admin.system.$get,
	200
>["data"];
export type AdminPlatformSettingsResponse = InferResponseType<
	typeof client.api.admin.settings.$get,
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
	organizationAiUsage: (organizationId: string, days = 30) =>
		["admin", "organizations", "ai-usage", organizationId, days] as const,
	organizationDetail: (organizationId: string) =>
		["admin", "organizations", "detail", organizationId] as const,
	organizations: (filters: AdminOrganizationQueryFilters) =>
		["admin", "organizations", "list", filters] as const,
	organizationsAll: ["admin", "organizations"] as const,
	overview: ["admin", "overview"] as const,
	settings: ["admin", "settings"] as const,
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

function useAdminPagedQuery<TData>(
	queryKey: QueryKey,
	queryFn: (signal: AbortSignal) => Promise<TData>,
	options: { enabled?: boolean; staleTime?: number } = {}
) {
	return useQuery<TData>({
		enabled: options.enabled,
		placeholderData: (previous) => previous,
		queryFn: ({ signal }) => queryFn(signal),
		queryKey,
		staleTime: options.staleTime ?? 15_000,
	});
}

function useAdminMutation<TVariables, TData>(
	mutationFn: (variables: TVariables) => Promise<TData>,
	invalidate?: (queryClient: QueryClient) => Promise<unknown>
) {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn,
		...(invalidate ? { onSuccess: () => invalidate(queryClient) } : {}),
	});
}

function invalidateKey(queryKey: QueryKey) {
	return (queryClient: QueryClient) =>
		queryClient.invalidateQueries({ queryKey });
}

export function useAdminPlatformSettings() {
	return useQuery({
		queryFn: async ({ signal }) =>
			parseApiData(
				await client.api.admin.settings.$get(undefined, { init: { signal } })
			),
		queryKey: adminKeys.settings,
		staleTime: 15_000,
	});
}

export function useUpdateAdminPlatformSettings() {
	return useAdminMutation(
		async (input: {
			defaultLowBalanceThreshold?: number | null;
			defaultMonthlySpendLimit?: number | null;
			defaultStorageLimitBytes?: number;
			lowBalanceCooldownHours?: number;
			workspaceBriefCreditCost?: number;
		}) =>
			parseApiData(
				await client.api.admin.settings.$patch({
					json: input,
				})
			),
		invalidateKey(adminKeys.settings)
	);
}

export function useAdminOverview() {
	return useQuery({
		queryFn: async ({ signal }) =>
			parseApiData(
				await client.api.admin.overview.$get(undefined, { init: { signal } })
			),
		queryKey: adminKeys.overview,
		staleTime: 15_000,
	});
}

export function useAdminUsers(filters: AdminUserQueryFilters) {
	return useAdminPagedQuery(adminKeys.users(filters), async (signal) =>
		parseApiData(
			await client.api.admin.users.$get(
				{ query: serializeQueryParams({ ...filters }) },
				{ init: { signal } }
			)
		)
	);
}

export function useAdminUserDetail(userId: string | null) {
	return useQuery({
		enabled: Boolean(userId),
		queryFn: async ({ signal }) => {
			if (!userId) {
				throw new Error("User ID is required");
			}
			return parseApiData(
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
	return useAdminMutation(
		async (params: { role: "admin" | "user"; userId: string }) =>
			parseApiData(
				await client.api.admin.users[":userId"].role.$patch({
					json: { role: params.role },
					param: { userId: params.userId },
				})
			),
		invalidateUserQueries
	);
}

export function useBanAdminUser() {
	return useAdminMutation(
		async (params: {
			expiresInDays?: number;
			reason: string;
			userId: string;
		}) =>
			parseApiData(
				await client.api.admin.users[":userId"].ban.$post({
					json: {
						expiresInDays: params.expiresInDays,
						reason: params.reason,
					},
					param: { userId: params.userId },
				})
			),
		invalidateUserQueries
	);
}

export function useUnbanAdminUser() {
	return useAdminMutation(
		async (userId: string) =>
			parseApiData(
				await client.api.admin.users[":userId"].unban.$post(
					{ param: { userId } },
					EMPTY_JSON_POST_OPTIONS
				)
			),
		invalidateUserQueries
	);
}

export function useRevokeAdminUserSession() {
	return useAdminMutation(
		async (params: { sessionId: string; userId: string }) =>
			parseApiData(
				await client.api.admin.users[":userId"].sessions[":sessionId"].$delete({
					param: { sessionId: params.sessionId, userId: params.userId },
				})
			),
		invalidateUserQueries
	);
}

export function useRevokeAllAdminUserSessions() {
	return useAdminMutation(
		async (userId: string) =>
			parseApiData(
				await client.api.admin.users[":userId"].sessions.$delete({
					param: { userId },
				})
			),
		invalidateUserQueries
	);
}

export function useAdminOrganizations(filters: AdminOrganizationQueryFilters) {
	return useAdminPagedQuery(adminKeys.organizations(filters), async (signal) =>
		parseApiData(
			await client.api.admin.organizations.$get(
				{ query: serializeQueryParams({ ...filters }) },
				{ init: { signal } }
			)
		)
	);
}

export function useAdminOrganizationDetail(organizationId: string | null) {
	return useQuery({
		enabled: Boolean(organizationId),
		queryFn: async ({ signal }) => {
			if (!organizationId) {
				throw new Error("Organization ID is required");
			}
			return parseApiData(
				await client.api.admin.organizations[":organizationId"].$get(
					{ param: { organizationId } },
					{ init: { signal } }
				)
			);
		},
		queryKey: adminKeys.organizationDetail(organizationId ?? ""),
		staleTime: 10_000,
	});
}

export function useUpdateAdminOrganizationStorageLimit() {
	return useAdminMutation(
		async (params: { organizationId: string; storageLimitBytes: number }) =>
			parseApiData(
				await client.api.admin.organizations[":organizationId"][
					"storage-limit"
				].$patch({
					json: { storageLimitBytes: params.storageLimitBytes },
					param: { organizationId: params.organizationId },
				})
			),
		invalidateOrganizationQueries
	);
}

export function useAdminOrganizationAiUsage(
	organizationId: string | null,
	days = 30
) {
	return useQuery({
		enabled: Boolean(organizationId),
		queryFn: async ({ signal }) => {
			if (!organizationId) {
				return null;
			}
			return parseApiData(
				await client.api.admin.organizations[":organizationId"][
					"ai-usage"
				].$get(
					{ param: { organizationId }, query: { days: String(days) } },
					{ init: { signal } }
				)
			);
		},
		queryKey: adminKeys.organizationAiUsage(organizationId ?? "", days),
		staleTime: 15_000,
	});
}

export function useUpdateAdminWalletLimits(organizationId: string) {
	return useAdminMutation(
		async (input: {
			lowBalanceThreshold?: number | null;
			monthlySpendLimit?: number | null;
		}) =>
			parseApiData(
				await client.api.admin.organizations[
					":organizationId"
				].wallet.limits.$patch({
					json: input,
					param: { organizationId },
				})
			),
		invalidateKey(adminKeys.organizationAiUsage(organizationId))
	);
}

export function useGrantAdminWorkspaceCredits() {
	return useAdminMutation(
		async (params: {
			credits: number;
			operationId: string;
			organizationId: string;
			reason: string;
		}) =>
			parseApiData(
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
		invalidateKey(adminKeys.overview)
	);
}

export function useFindAdminWalletCharges(organizationId: string) {
	return useAdminMutation(async (requestId: string) =>
		parseApiData(
			await client.api.admin.organizations[
				":organizationId"
			].wallet.charges.$get({
				param: { organizationId },
				query: { requestId },
			})
		)
	);
}

export function useReverseAdminWalletCharge(organizationId: string) {
	return useAdminMutation(
		async (params: { entryId: string; reason: string }) =>
			parseApiData(
				await client.api.admin.organizations[":organizationId"].wallet.charges[
					":entryId"
				].reverse.$post({
					json: { reason: params.reason },
					param: { entryId: params.entryId, organizationId },
				})
			),
		invalidateKey(adminKeys.overview)
	);
}

export function useAdminAuditLogs(
	filters: AdminAuditLogQueryFilters,
	enabled = true
) {
	return useAdminPagedQuery(
		adminKeys.audit(filters),
		async (signal) =>
			parseApiData(
				await client.api.admin.audit.$get(
					{ query: serializeQueryParams({ ...filters }) },
					{ init: { signal } }
				)
			),
		{ enabled }
	);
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
	return useQuery({
		queryFn: async ({ signal }) =>
			parseApiData(
				await client.api.admin.system.$get(undefined, { init: { signal } })
			),
		queryKey: adminKeys.system,
		staleTime: 10_000,
	});
}

export function useTriggerRetentionSweep() {
	return useAdminMutation(
		async () =>
			parseApiData(
				await client.api.admin.system.retention.run.$post(
					undefined,
					EMPTY_JSON_POST_OPTIONS
				)
			),
		invalidateKey(adminKeys.system)
	);
}

export function useTriggerStorageCleanup() {
	return useAdminMutation(
		async () =>
			parseApiData(
				await client.api.admin.system["storage-cleanup"].$post(
					undefined,
					EMPTY_JSON_POST_OPTIONS
				)
			),
		invalidateKey(adminKeys.system)
	);
}

export function useAdminBillingPacks() {
	return useQuery({
		queryFn: async ({ signal }) =>
			parseApiData(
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
	return useAdminMutation(
		async (input: AdminBillingPackInput) =>
			parseApiData(await client.api.admin.billing.packs.$post({ json: input })),
		invalidateKey(adminKeys.billingPacks)
	);
}

export function useUpdateAdminBillingPack() {
	return useAdminMutation(
		async ({
			packId,
			...patch
		}: Partial<AdminBillingPackInput> & { packId: string }) =>
			parseApiData(
				await client.api.admin.billing.packs[":packId"].$patch({
					json: patch,
					param: { packId },
				})
			),
		invalidateKey(adminKeys.billingPacks)
	);
}

export function useAdminBillingOrders(filters: AdminBillingOrderQueryFilters) {
	return useAdminPagedQuery(
		adminKeys.billingOrders(filters),
		async (signal) =>
			parseApiData(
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
		{ staleTime: 10_000 }
	);
}
