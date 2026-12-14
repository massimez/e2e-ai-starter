"use client";

import { useQueryClient } from "@tanstack/react-query";
import { Badge } from "@workspace/ui/components/badge";
import { Button } from "@workspace/ui/components/button";
import {
	AlertTriangle,
	CheckCircle2,
	Info,
	Loader2,
	RefreshCw,
	X,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import {
	BILLING_ORDER_STATUS_META,
	billingKeys,
	useBillingOrder,
	useSyncBillingOrder,
} from "@/lib/billing-hooks";
import { organizationKeys } from "@/lib/organization-hooks";
import { getBillingStatusLabel } from "./billing-formatters";

const POLL_INTERVAL_MS = 2000;
const AUTO_SYNC_DELAY_MS = 3000;
const MAX_POLL_DURATION_MS = 20_000;

function DismissBannerButton({ onDismiss }: { onDismiss: () => void }) {
	const t = useTranslations("WorkspaceSettings.billing.banner");

	return (
		<Button
			aria-label={t("dismissAriaLabel")}
			className="size-7 shrink-0"
			onClick={onDismiss}
			size="icon"
			type="button"
			variant="ghost"
		>
			<X aria-hidden="true" className="size-3.5" />
		</Button>
	);
}

function useCheckoutOrderTracking({
	activeOrgId,
	checkoutState,
	orderId,
	t,
}: {
	activeOrgId: string;
	checkoutState: string | null;
	orderId: string | null;
	t: ReturnType<typeof useTranslations<"WorkspaceSettings.billing.banner">>;
}) {
	const queryClient = useQueryClient();
	const [pollingTimedOut, setPollingTimedOut] = useState(false);
	const [syncError, setSyncError] = useState<string | null>(null);
	const refreshedOrderRef = useRef<string | null>(null);
	const autoSyncedOrderRef = useRef<string | null>(null);

	const shouldTrack = checkoutState === "success" && Boolean(orderId);
	const orderQuery = useBillingOrder(activeOrgId, orderId, {
		enabled: shouldTrack,
		refetchInterval: (query) => {
			if (pollingTimedOut || query.state.status === "error") {
				return false;
			}
			const orderStatus = query.state.data?.status;
			return !orderStatus || orderStatus === "pending"
				? POLL_INTERVAL_MS
				: false;
		},
	});
	const syncOrder = useSyncBillingOrder(activeOrgId);
	const syncOrderMutate = syncOrder.mutateAsync;

	const status = orderQuery.data?.status;
	const provider = orderQuery.data?.provider;
	const canSyncWithProvider = Boolean(
		orderId && provider && provider !== "mock"
	);
	const isPollingPending =
		shouldTrack && !orderQuery.isError && (!status || status === "pending");

	useEffect(() => {
		if (!isPollingPending) {
			return;
		}
		const timer = setTimeout(
			() => setPollingTimedOut(true),
			MAX_POLL_DURATION_MS
		);
		return () => clearTimeout(timer);
	}, [isPollingPending]);

	useEffect(() => {
		if (
			!(
				shouldTrack &&
				orderId &&
				canSyncWithProvider &&
				status === "pending" &&
				autoSyncedOrderRef.current !== orderId
			)
		) {
			return;
		}
		const timer = setTimeout(() => {
			autoSyncedOrderRef.current = orderId;
			void syncOrderMutate(orderId).catch(() => {
				// Keep polling and allow manual refresh if transient provider check fails.
			});
		}, AUTO_SYNC_DELAY_MS);
		return () => clearTimeout(timer);
	}, [canSyncWithProvider, orderId, shouldTrack, status, syncOrderMutate]);

	useEffect(() => {
		if (!(orderId && status) || status === "pending") {
			return;
		}
		const transitionKey = `${orderId}:${status}`;
		if (refreshedOrderRef.current !== transitionKey) {
			refreshedOrderRef.current = transitionKey;
			void queryClient.invalidateQueries({
				queryKey: organizationKeys.wallet(activeOrgId),
			});
			void queryClient.invalidateQueries({
				queryKey: billingKeys.orders(activeOrgId),
			});
		}
	}, [activeOrgId, orderId, queryClient, status]);

	const handleManualRefresh = async () => {
		setSyncError(null);
		if (orderId && canSyncWithProvider) {
			try {
				await syncOrderMutate(orderId);
			} catch (error) {
				setSyncError(
					error instanceof Error ? error.message : t("syncErrorFallback")
				);
			}
			return;
		}
		await orderQuery.refetch();
	};
	return {
		handleManualRefresh,
		orderQuery,
		pollingTimedOut,
		shouldTrack,
		status,
		syncError,
		syncOrder,
	};
}

export function CheckoutReturnBanner({
	activeOrgId,
	checkoutState,
	onDismiss,
	orderId,
}: {
	activeOrgId: string;
	checkoutState: string | null;
	onDismiss: () => void;
	orderId: string | null;
}) {
	const t = useTranslations("WorkspaceSettings.billing.banner");
	const tStatuses = useTranslations("WorkspaceSettings.billing.statuses");
	const tCommon = useTranslations("WorkspaceSettings.common");
	const locale = useLocale();
	const {
		handleManualRefresh,
		orderQuery,
		pollingTimedOut,
		shouldTrack,
		status,
		syncError,
		syncOrder,
	} = useCheckoutOrderTracking({ activeOrgId, checkoutState, orderId, t });

	if (checkoutState === "canceled" || status === "canceled") {
		return (
			<div
				className="border-border/70 bg-card/80 flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm"
				role="status"
			>
				<div className="flex items-center gap-2.5">
					<AlertTriangle
						aria-hidden="true"
						className="text-muted-foreground size-4 shrink-0"
					/>
					<p>{t("canceled")}</p>
				</div>
				<DismissBannerButton onDismiss={onDismiss} />
			</div>
		);
	}

	if (!shouldTrack) {
		return null;
	}

	if (orderQuery.isError) {
		return (
			<div
				className="border-destructive/30 bg-destructive/10 text-destructive flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm"
				role="alert"
			>
				<p>{t("orderError", { message: orderQuery.error.message })}</p>
				<div className="flex items-center gap-1.5">
					<Button
						disabled={orderQuery.isFetching}
						onClick={() => void orderQuery.refetch()}
						size="sm"
						type="button"
						variant="outline"
					>
						{tCommon("retry")}
					</Button>
					<DismissBannerButton onDismiss={onDismiss} />
				</div>
			</div>
		);
	}

	if (status === "paid") {
		return (
			<div
				className="flex items-center justify-between gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-700 dark:text-emerald-300"
				role="status"
			>
				<div className="flex items-center gap-2.5">
					<CheckCircle2 aria-hidden="true" className="size-4 shrink-0" />
					<p>{t("paid", { credits: orderQuery.data?.credits ?? 0 })}</p>
				</div>
				<DismissBannerButton onDismiss={onDismiss} />
			</div>
		);
	}

	if (
		status === "refunded" ||
		status === "partially_refunded" ||
		status === "disputed"
	) {
		const statusMeta = BILLING_ORDER_STATUS_META[status];
		const statusLabel = getBillingStatusLabel(status, tStatuses);
		return (
			<div
				className="border-border/70 bg-card/80 flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm"
				role="status"
			>
				<div className="flex items-center gap-2.5">
					<Info
						aria-hidden="true"
						className="text-muted-foreground size-4 shrink-0"
					/>
					<p>
						{t("statusUpdated", {
							status: statusLabel.toLocaleLowerCase(locale),
						})}
					</p>
				</div>
				<div className="flex items-center gap-2">
					<Badge appearance="outline" variant={statusMeta.variant}>
						{statusLabel}
					</Badge>
					<DismissBannerButton onDismiss={onDismiss} />
				</div>
			</div>
		);
	}

	const isRefreshing = orderQuery.isFetching || syncOrder.isPending;

	return (
		<div
			className="border-border/70 bg-card/80 flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm"
			role="status"
		>
			<div className="space-y-0.5">
				<div className="flex items-center gap-2.5">
					<Loader2
						aria-hidden="true"
						className={`size-4 shrink-0 ${pollingTimedOut && !syncOrder.isPending ? "" : "animate-spin"}`}
					/>
					<p>{pollingTimedOut ? t("awaitingConfirmation") : t("confirming")}</p>
				</div>
				{syncError ? (
					<p className="text-destructive ps-6.5 text-xs" role="alert">
						{syncError}
					</p>
				) : null}
			</div>
			<div className="flex items-center gap-1.5">
				<Button
					disabled={isRefreshing}
					onClick={() => void handleManualRefresh()}
					size="sm"
					type="button"
					variant="outline"
				>
					<RefreshCw
						aria-hidden="true"
						className={`me-1.5 size-3.5 ${isRefreshing ? "animate-spin" : ""}`}
					/>
					{syncOrder.isPending ? t("checkingProvider") : t("refreshStatus")}
				</Button>
				<DismissBannerButton onDismiss={onDismiss} />
			</div>
		</div>
	);
}
