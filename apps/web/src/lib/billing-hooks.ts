"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getCurrencyMinorUnitDigits } from "@workspace/shared/currency";
import {
	client,
	type InferResponseType,
	orgHeadersInit,
	parseApiResponse,
} from "./api-client";
import { organizationKeys } from "./organization-role-hooks";

export type BillingCatalogResponse = InferResponseType<
	typeof client.api.billing.catalog.$get,
	200
>["data"];
type BillingOrdersPageResponse = InferResponseType<
	typeof client.api.billing.orders.$get,
	200
>["data"];
type BillingOrderItem = BillingOrdersPageResponse["items"][number];
export type BillingOrderDetailResponse = InferResponseType<
	(typeof client.api.billing.orders)[":orderId"]["$get"],
	200
>["data"];
type BillingCheckoutResponse = InferResponseType<
	typeof client.api.billing.checkout.$post,
	200
>["data"];

export const BILLING_ORDER_STATUS_META: Record<
	BillingOrderItem["status"],
	{
		label: string;
		variant: "destructive" | "outline" | "secondary" | "success" | "warning";
	}
> = {
	canceled: { label: "Canceled", variant: "outline" },
	disputed: { label: "Disputed", variant: "destructive" },
	paid: { label: "Paid", variant: "success" },
	partially_refunded: { label: "Partially refunded", variant: "warning" },
	pending: { label: "Pending", variant: "secondary" },
	refunded: { label: "Refunded", variant: "warning" },
};

export function formatPerCreditRate(
	amountMinor: number,
	credits: number,
	currency: string
): string | null {
	if (credits <= 0) {
		return null;
	}
	const digits = getCurrencyMinorUnitDigits(currency);
	const majorPerCredit = amountMinor / 10 ** digits / credits;
	if (!Number.isFinite(majorPerCredit) || majorPerCredit <= 0) {
		return null;
	}
	let fractionDigits = Math.max(digits, 2);
	if (majorPerCredit < 0.001) {
		fractionDigits = 4;
	} else if (majorPerCredit < 0.01) {
		fractionDigits = 3;
	}
	const threshold = 1 / 10 ** fractionDigits;
	const isSubThreshold = majorPerCredit < threshold;
	const displayValue = isSubThreshold ? threshold : majorPerCredit;
	const prefix = isSubThreshold ? "< " : "";
	const normalizedCurrency = currency.toUpperCase();
	try {
		const formatted = new Intl.NumberFormat("en-US", {
			currency: normalizedCurrency,
			maximumFractionDigits: fractionDigits,
			minimumFractionDigits: Math.min(digits, fractionDigits),
			style: "currency",
		}).format(displayValue);
		return `${prefix}${formatted} / credit`;
	} catch {
		return `${prefix}${normalizedCurrency} ${displayValue.toFixed(fractionDigits)} / credit`;
	}
}

export function isSafeHttpsUrl(raw: string | null | undefined): raw is string {
	if (!raw) {
		return false;
	}
	try {
		return new URL(raw).protocol === "https:";
	} catch {
		return false;
	}
}

export function isSafeCheckoutUrl(
	raw: string,
	allowedHosts?: readonly string[]
): boolean {
	try {
		const parsed = new URL(raw);
		if (
			typeof window !== "undefined" &&
			parsed.origin === window.location.origin &&
			parsed.pathname.startsWith("/settings/workspace/billing/")
		) {
			return true;
		}
		if (parsed.protocol !== "https:") {
			return false;
		}
		if (!allowedHosts || allowedHosts.length === 0) {
			return false;
		}
		return allowedHosts.includes(parsed.hostname);
	} catch {
		return false;
	}
}

export const billingKeys = {
	catalog: (organizationId: string) =>
		["billing", "catalog", organizationId] as const,
	catalogAll: ["billing", "catalog"] as const,
	order: (organizationId: string, orderId: string) =>
		["billing", "order", organizationId, orderId] as const,
	orders: (organizationId: string, page?: number) =>
		page === undefined
			? (["billing", "orders", organizationId] as const)
			: (["billing", "orders", organizationId, page] as const),
};

export function useBillingCatalog(
	organizationId: string | undefined,
	enabled = true
) {
	return useQuery<BillingCatalogResponse>({
		enabled: Boolean(organizationId && enabled),
		queryFn: async () =>
			parseApiResponse<BillingCatalogResponse>(
				await client.api.billing.catalog.$get(
					undefined,
					orgHeadersInit(organizationId)
				)
			),
		queryKey: billingKeys.catalog(organizationId ?? "none"),
		staleTime: 30_000,
	});
}

export function useBillingOrders(
	organizationId: string | undefined,
	page: number,
	enabled = true
) {
	return useQuery<BillingOrdersPageResponse>({
		enabled: Boolean(organizationId && enabled),
		placeholderData: (previous, previousQuery) =>
			previousQuery?.queryKey[2] === (organizationId ?? "none")
				? previous
				: undefined,
		queryFn: async () =>
			parseApiResponse<BillingOrdersPageResponse>(
				await client.api.billing.orders.$get(
					{ query: { limit: "20", page: String(page) } },
					orgHeadersInit(organizationId)
				)
			),
		queryKey: billingKeys.orders(organizationId ?? "none", page),
	});
}

export function useBillingOrder(
	organizationId: string | undefined,
	orderId: string | null,
	options: {
		enabled?: boolean;
		refetchInterval?:
			| number
			| false
			| ((query: {
					state: { data?: BillingOrderDetailResponse; status: string };
			  }) => number | false);
	} = {}
) {
	return useQuery<BillingOrderDetailResponse>({
		enabled: Boolean(organizationId && orderId && (options.enabled ?? true)),
		queryFn: async () => {
			if (!orderId) {
				throw new Error("Order ID is required");
			}
			return parseApiResponse<BillingOrderDetailResponse>(
				await client.api.billing.orders[":orderId"].$get(
					{ param: { orderId } },
					orgHeadersInit(organizationId)
				)
			);
		},
		queryKey: billingKeys.order(organizationId ?? "none", orderId ?? "none"),
		refetchInterval: options.refetchInterval ?? false,
	});
}

export function useCreateBillingCheckout(organizationId: string | undefined) {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: async (params: {
			currency?: string;
			operationId: string;
			packId: string;
			provider?: string;
		}) => {
			const targetOrgId = organizationId;
			const result = await parseApiResponse<BillingCheckoutResponse>(
				await client.api.billing.checkout.$post(
					{
						json: {
							currency: params.currency,
							packId: params.packId,
							provider: params.provider,
						},
					},
					{
						headers: {
							...orgHeadersInit(targetOrgId)?.headers,
							"Idempotency-Key": params.operationId,
						},
					}
				)
			);
			if (targetOrgId) {
				void queryClient.invalidateQueries({
					queryKey: billingKeys.orders(targetOrgId),
				});
			}
			return result;
		},
	});
}

export function useSyncBillingOrder(organizationId: string | undefined) {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: async (orderId: string) => {
			const targetOrgId = organizationId;
			const order = await parseApiResponse<BillingOrderDetailResponse>(
				await client.api.billing.orders[":orderId"].sync.$post(
					{ param: { orderId } },
					orgHeadersInit(targetOrgId)
				)
			);
			if (targetOrgId) {
				queryClient.setQueryData(
					billingKeys.order(targetOrgId, order.id),
					order
				);
				if (order.status !== "pending") {
					void queryClient.invalidateQueries({
						queryKey: billingKeys.orders(targetOrgId),
					});
					void queryClient.invalidateQueries({
						queryKey: organizationKeys.wallet(targetOrgId),
					});
				}
			}
			return order;
		},
	});
}

export function useMockBillingOrderAction(organizationId: string | undefined) {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: async (params: {
			action: "cancel" | "pay";
			orderId: string;
		}) => {
			const targetOrgId = organizationId;
			const headers = orgHeadersInit(targetOrgId);
			const result =
				params.action === "pay"
					? await parseApiResponse(
							await client.api.billing.mock.orders[":orderId"].pay.$post(
								{ param: { orderId: params.orderId } },
								headers
							)
						)
					: await parseApiResponse(
							await client.api.billing.mock.orders[":orderId"].cancel.$post(
								{ param: { orderId: params.orderId } },
								headers
							)
						);
			if (targetOrgId) {
				void queryClient.invalidateQueries({
					queryKey: billingKeys.orders(targetOrgId),
				});
				void queryClient.invalidateQueries({
					queryKey: billingKeys.order(targetOrgId, params.orderId),
				});
				void queryClient.invalidateQueries({
					queryKey: organizationKeys.wallet(targetOrgId),
				});
			}
			return result;
		},
	});
}
