"use client";

import { useQueryClient } from "@tanstack/react-query";
import { formatCurrencyMinor } from "@workspace/shared/currency";
import { Badge } from "@workspace/ui/components/badge";
import { Button } from "@workspace/ui/components/button";
import {
	SettingsPage,
	SettingsSection,
	SettingsSectionContent,
	SettingsSectionHeader,
} from "@workspace/ui/components/settings-shell";
import { Skeleton } from "@workspace/ui/components/skeleton";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@workspace/ui/components/table";
import {
	AlertTriangle,
	ArrowRight,
	CheckCircle2,
	Coins,
	ExternalLink,
	Info,
	Loader2,
	Receipt,
	RefreshCw,
	X,
} from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { type ReactNode, Suspense, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { ApiError } from "@/lib/api-client";
import { getSessionImpersonatedBy } from "@/lib/auth-client";
import {
	BILLING_ORDER_STATUS_META,
	type BillingCatalogResponse,
	billingKeys,
	formatPerCreditRate,
	isSafeCheckoutUrl,
	isSafeHttpsUrl,
	useBillingCatalog,
	useBillingOrder,
	useBillingOrders,
	useCreateBillingCheckout,
	useSyncBillingOrder,
} from "@/lib/billing-hooks";
import { formatDateTime } from "@/lib/format";
import {
	organizationKeys,
	useCurrentOrganization,
	useWorkspaceWallet,
} from "@/lib/organization-hooks";

const POLL_INTERVAL_MS = 2000;
const AUTO_SYNC_DELAY_MS = 3000;
const MAX_POLL_DURATION_MS = 20_000;
const MIN_SAVINGS_BADGE_PERCENT = 5;

function BillingShell({
	action,
	children,
	titleAccessory,
}: {
	action?: ReactNode;
	children: ReactNode;
	titleAccessory?: ReactNode;
}) {
	return (
		<SettingsPage
			action={action}
			description="Purchase one-time credit packs and review payment receipts."
			title="Billing & Credits"
			titleAccessory={titleAccessory}
		>
			{children}
		</SettingsPage>
	);
}

function BalanceHeroStat({
	balance,
	isLoading,
}: {
	balance: number | undefined;
	isLoading: boolean;
}) {
	return (
		<div className="border-border/70 bg-background/70 flex items-center gap-3.5 rounded-xl border px-4 py-3 backdrop-blur-xs">
			<div className="bg-primary/10 text-primary flex size-10 shrink-0 items-center justify-center rounded-lg">
				<Coins aria-hidden="true" className="size-5" />
			</div>
			<div>
				<p className="text-muted-foreground text-xs font-medium">
					Available balance
				</p>
				{balance === undefined ? (
					<p className="text-muted-foreground text-lg font-semibold tabular-nums">
						{isLoading ? "Loading…" : "Unavailable"}
					</p>
				) : (
					<p className="text-foreground flex items-baseline gap-1.5 text-2xl leading-tight font-bold tracking-tight tabular-nums">
						<span>{balance.toLocaleString()}</span>
						<span className="text-muted-foreground text-xs font-normal">
							credits
						</span>
					</p>
				)}
			</div>
		</div>
	);
}

function DismissBannerButton({ onDismiss }: { onDismiss: () => void }) {
	return (
		<Button
			aria-label="Dismiss payment status notice"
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

function CheckoutReturnBanner({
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
					error instanceof Error
						? error.message
						: "Unable to verify payment with the provider"
				);
			}
			return;
		}
		await orderQuery.refetch();
	};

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
					<p>Checkout was canceled. No charges were made.</p>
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
				<p>Unable to verify order status: {orderQuery.error.message}</p>
				<div className="flex items-center gap-1.5">
					<Button
						disabled={orderQuery.isFetching}
						onClick={() => void orderQuery.refetch()}
						size="sm"
						type="button"
						variant="outline"
					>
						Retry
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
					<p>
						Payment confirmed. {orderQuery.data?.credits.toLocaleString()}{" "}
						credits have been added to this workspace.
					</p>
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
					<p>Order status updated to {statusMeta.label.toLowerCase()}.</p>
				</div>
				<div className="flex items-center gap-2">
					<Badge appearance="outline" variant={statusMeta.variant}>
						{statusMeta.label}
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
					<p>
						{pollingTimedOut
							? "Payment is still awaiting confirmation from the payment provider."
							: "Confirming payment and adding credits…"}
					</p>
				</div>
				{syncError ? (
					<p className="text-destructive pl-6.5 text-xs" role="alert">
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
						className={`mr-1.5 size-3.5 ${isRefreshing ? "animate-spin" : ""}`}
					/>
					{syncOrder.isPending ? "Checking provider…" : "Refresh status"}
				</Button>
				<DismissBannerButton onDismiss={onDismiss} />
			</div>
		</div>
	);
}

function CatalogSelectors({
	activeCurrency,
	activeProviderName,
	availableCurrencies,
	availableProviders,
	onSelectCurrency,
	onSelectProvider,
	providersByName,
}: {
	activeCurrency: string | null;
	activeProviderName: string | null;
	availableCurrencies: readonly string[];
	availableProviders: readonly string[];
	onSelectCurrency: (currency: string) => void;
	onSelectProvider: (provider: string) => void;
	providersByName: ReadonlyMap<string, { label: string }>;
}) {
	if (availableCurrencies.length <= 1 && availableProviders.length <= 1) {
		return null;
	}
	return (
		<div className="flex flex-wrap items-center gap-2">
			{availableCurrencies.length > 1 ? (
				<fieldset className="relative border-0 p-0">
					<legend className="sr-only">Select currency</legend>
					<div className="bg-muted/60 border-border/70 inline-flex items-center gap-0.5 rounded-lg border p-0.5">
						{availableCurrencies.map((currency) => {
							const isActive = activeCurrency === currency;
							return (
								<button
									aria-pressed={isActive}
									className={`focus-visible:ring-ring cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none ${
										isActive
											? "bg-background text-foreground shadow-2xs"
											: "text-muted-foreground hover:text-foreground"
									}`}
									key={currency}
									onClick={() => onSelectCurrency(currency)}
									type="button"
								>
									{currency.toUpperCase()}
								</button>
							);
						})}
					</div>
				</fieldset>
			) : null}
			{availableProviders.length > 1 ? (
				<fieldset className="relative border-0 p-0">
					<legend className="sr-only">Select payment method</legend>
					<div className="bg-muted/60 border-border/70 inline-flex items-center gap-0.5 rounded-lg border p-0.5">
						{availableProviders.map((providerName) => {
							const isActive = activeProviderName === providerName;
							const label =
								providersByName.get(providerName)?.label ?? providerName;
							return (
								<button
									aria-pressed={isActive}
									className={`focus-visible:ring-ring cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none ${
										isActive
											? "bg-background text-foreground shadow-2xs"
											: "text-muted-foreground hover:text-foreground"
									}`}
									key={providerName}
									onClick={() => onSelectProvider(providerName)}
									type="button"
								>
									{label}
								</button>
							);
						})}
					</div>
				</fieldset>
			) : null}
		</div>
	);
}

function CreditPackCard({
	canManageBilling,
	checkingOutPackId,
	isFeatured,
	onCheckout,
	pack,
	price,
	providerForPack,
	savingsPercent,
}: {
	canManageBilling: boolean;
	checkingOutPackId: string | null;
	isFeatured: boolean;
	onCheckout: () => void;
	pack: BillingCatalogResponse["packs"][number];
	price: BillingCatalogResponse["packs"][number]["prices"][number];
	providerForPack: string;
	savingsPercent: number;
}) {
	const isSubmitting = checkingOutPackId === pack.id;
	const unitRate = formatPerCreditRate(
		price.amountMinor,
		pack.credits,
		price.currency
	);

	return (
		<div
			className={`flex flex-col justify-between rounded-xl border p-5 transition-colors ${
				isFeatured
					? "border-primary/40 bg-primary/[0.03] ring-primary/15 shadow-xs ring-1"
					: "border-border/70 bg-background/40 hover:border-border"
			}`}
		>
			<div className="space-y-4">
				<div className="flex items-start justify-between gap-2">
					<h3 className="text-foreground text-base font-semibold tracking-tight">
						{pack.name}
					</h3>
					{savingsPercent >= MIN_SAVINGS_BADGE_PERCENT ? (
						<Badge appearance="light" size="sm" variant="success">
							Save {savingsPercent}%
						</Badge>
					) : null}
				</div>

				<div className="space-y-1">
					<div className="flex items-baseline gap-2">
						<span className="text-foreground text-3xl font-bold tracking-tight tabular-nums">
							{formatCurrencyMinor(price.amountMinor, price.currency)}
						</span>
						<span className="text-muted-foreground text-xs">one-time</span>
					</div>
					<div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-xs">
						<span className="text-foreground/90 inline-flex items-center gap-1 font-medium tabular-nums">
							<Coins
								aria-hidden="true"
								className="text-muted-foreground size-3.5"
							/>
							{pack.credits.toLocaleString()} credits
						</span>
						{unitRate ? (
							<span className="text-muted-foreground tabular-nums">
								{unitRate}
							</span>
						) : null}
					</div>
				</div>

				<p className="border-border/60 text-muted-foreground min-h-10 border-t pt-3.5 text-xs leading-relaxed">
					{pack.description || "One-time workspace credit top-up."}
				</p>
			</div>

			<Button
				aria-label={`Buy ${pack.name} (${pack.credits.toLocaleString()} credits)`}
				className="mt-5 w-full"
				disabled={
					!(canManageBilling && providerForPack) || checkingOutPackId !== null
				}
				onClick={onCheckout}
				size="sm"
				type="button"
				variant={isFeatured ? "primary" : "outline"}
			>
				{isSubmitting ? (
					<Loader2 aria-hidden="true" className="size-3.5 animate-spin" />
				) : null}
				<span>
					{isSubmitting
						? "Redirecting…"
						: `Buy ${pack.credits.toLocaleString()} credits`}
				</span>
				{isSubmitting ? null : (
					<ArrowRight aria-hidden="true" className="size-3.5" />
				)}
			</Button>
		</div>
	);
}

type BillingOrderListItem = NonNullable<
	ReturnType<typeof useBillingOrders>["data"]
>["items"][number];

function PurchaseHistoryRow({
	canSync,
	hasAnyAction,
	isSyncingThisRow,
	onSyncOrder,
	order,
	safeReceiptUrl,
	syncDisabled,
}: {
	canSync: boolean;
	hasAnyAction: boolean;
	isSyncingThisRow: boolean;
	onSyncOrder: (orderId: string) => void;
	order: BillingOrderListItem;
	safeReceiptUrl: string | null;
	syncDisabled: boolean;
}) {
	const meta = BILLING_ORDER_STATUS_META[order.status];
	let adjustmentLabel: string | null = null;
	if (order.clawedBackCredits > 0) {
		adjustmentLabel = `${order.clawedBackCredits.toLocaleString()} reversed`;
	} else if (order.refundedCredits > 0) {
		adjustmentLabel = `${order.refundedCredits.toLocaleString()} refunded`;
	}

	return (
		<TableRow>
			<TableCell className="font-medium">{order.packName}</TableCell>
			<TableCell className="tabular-nums">
				<span>{order.credits.toLocaleString()} credits</span>
				{adjustmentLabel ? (
					<span className="text-muted-foreground block text-xs">
						{adjustmentLabel}
					</span>
				) : null}
			</TableCell>
			<TableCell className="font-medium tabular-nums">
				{formatCurrencyMinor(order.amountMinor, order.currency)}
			</TableCell>
			<TableCell>
				<Badge appearance="outline" size="sm" variant={meta.variant}>
					{meta.label}
				</Badge>
			</TableCell>
			<TableCell className="text-muted-foreground text-xs tabular-nums">
				{formatDateTime(order.createdAt)}
			</TableCell>
			{hasAnyAction ? (
				<TableCell className="text-right">
					<div className="flex justify-end gap-1.5">
						{canSync ? (
							<Button
								aria-label={`Check payment status for ${order.packName}`}
								disabled={syncDisabled}
								onClick={() => onSyncOrder(order.id)}
								size="sm"
								type="button"
								variant="outline"
							>
								<RefreshCw
									aria-hidden="true"
									className={`mr-1.5 size-3 ${isSyncingThisRow ? "animate-spin" : ""}`}
								/>
								{isSyncingThisRow ? "Checking…" : "Check status"}
							</Button>
						) : null}
						{safeReceiptUrl ? (
							<Button asChild size="sm" variant="ghost">
								<a
									aria-label={`View receipt for ${order.packName}`}
									href={safeReceiptUrl}
									rel="noopener noreferrer"
									target="_blank"
								>
									Receipt
									<ExternalLink aria-hidden="true" className="ml-1 size-3" />
								</a>
							</Button>
						) : null}
					</div>
				</TableCell>
			) : null}
		</TableRow>
	);
}

function PurchaseHistoryTable({
	isPlaceholderData,
	onPageChange,
	onSyncOrder,
	orders,
	page,
	pagination,
	syncingOrderId,
}: {
	isPlaceholderData: boolean;
	onPageChange: (nextPage: number) => void;
	onSyncOrder: (orderId: string) => void;
	orders: BillingOrderListItem[];
	page: number;
	pagination:
		| NonNullable<ReturnType<typeof useBillingOrders>["data"]>["pagination"]
		| undefined;
	syncingOrderId: string | null;
}) {
	const rows = orders.map((order) => ({
		canSync: order.status === "pending" && order.provider !== "mock",
		order,
		safeReceiptUrl: isSafeHttpsUrl(order.providerReceiptUrl)
			? order.providerReceiptUrl
			: null,
	}));
	const hasAnySync = rows.some((row) => row.canSync);
	const hasAnyReceipt = rows.some((row) => row.safeReceiptUrl !== null);
	const hasAnyAction = hasAnySync || hasAnyReceipt;

	return (
		<div className="space-y-4">
			<Table>
				<TableHeader>
					<TableRow>
						<TableHead>Pack</TableHead>
						<TableHead>Credits</TableHead>
						<TableHead>Amount</TableHead>
						<TableHead>Status</TableHead>
						<TableHead>Date</TableHead>
						{hasAnyAction ? (
							<TableHead className="text-right">
								{hasAnySync ? "Actions" : "Receipt"}
							</TableHead>
						) : null}
					</TableRow>
				</TableHeader>
				<TableBody>
					{rows.map(({ canSync, order, safeReceiptUrl }) => (
						<PurchaseHistoryRow
							canSync={canSync}
							hasAnyAction={hasAnyAction}
							isSyncingThisRow={syncingOrderId === order.id}
							key={order.id}
							onSyncOrder={onSyncOrder}
							order={order}
							safeReceiptUrl={safeReceiptUrl}
							syncDisabled={syncingOrderId !== null}
						/>
					))}
				</TableBody>
			</Table>
			{pagination && pagination.totalPages > 1 ? (
				<div className="flex items-center justify-between pt-1 text-xs">
					<span className="text-muted-foreground tabular-nums">
						Page {pagination.page} of {pagination.totalPages}
					</span>
					<div className="flex gap-2">
						<Button
							disabled={page <= 1}
							onClick={() => onPageChange(Math.max(1, page - 1))}
							size="sm"
							type="button"
							variant="outline"
						>
							Previous
						</Button>
						<Button
							disabled={!pagination.hasMore || isPlaceholderData}
							onClick={() => onPageChange(page + 1)}
							size="sm"
							type="button"
							variant="outline"
						>
							Next
						</Button>
					</div>
				</div>
			) : null}
		</div>
	);
}

function deriveCatalogSelection(
	catalog: BillingCatalogResponse | undefined,
	selectedCurrency: string | null,
	selectedProvider: string | null
) {
	const packs = catalog?.packs ?? [];
	const availableCurrencies = Array.from(
		new Set(packs.flatMap((pack) => pack.prices.map((price) => price.currency)))
	);
	const activeCurrency =
		selectedCurrency && availableCurrencies.includes(selectedCurrency)
			? selectedCurrency
			: (availableCurrencies[0] ?? null);
	const providersByName = new Map(
		(catalog?.providers ?? []).map((provider) => [provider.name, provider])
	);
	const availableProviders = activeCurrency
		? Array.from(
				new Set(
					packs.flatMap((pack) =>
						pack.prices
							.filter((price) => price.currency === activeCurrency)
							.flatMap((price) => price.providers)
					)
				)
			)
		: [];
	const activeProviderName =
		selectedProvider && availableProviders.includes(selectedProvider)
			? selectedProvider
			: (availableProviders[0] ?? null);
	return {
		activeCurrency,
		activeProviderName,
		availableCurrencies,
		availableProviders,
		providersByName,
	};
}

function WorkspaceBillingContent() {
	const router = useRouter();
	const searchParams = useSearchParams();
	const checkoutState = searchParams.get("checkout");
	const returnedOrderId = searchParams.get("orderId");

	const {
		activeOrgId,
		hasPermission,
		isLoading: orgLoading,
		isPermissionsPending,
		session,
	} = useCurrentOrganization();
	const [page, setPage] = useState(1);
	const [selectedCurrency, setSelectedCurrency] = useState<string | null>(null);
	const [selectedProvider, setSelectedProvider] = useState<string | null>(null);
	const [checkingOutPackId, setCheckingOutPackId] = useState<string | null>(
		null
	);
	const pendingOpByKeyRef = useRef<Map<string, string>>(new Map());
	const previousOrgRef = useRef<string | undefined>(undefined);

	useEffect(() => {
		if (!activeOrgId) {
			return;
		}
		const previousOrgId = previousOrgRef.current;
		previousOrgRef.current = activeOrgId;
		if (previousOrgId && previousOrgId !== activeOrgId) {
			setPage(1);
			setCheckingOutPackId(null);
			pendingOpByKeyRef.current.clear();
			if (checkoutState || returnedOrderId) {
				router.replace("/settings/workspace/billing");
			}
		}
	}, [activeOrgId, checkoutState, returnedOrderId, router]);

	useEffect(() => {
		const handlePageShow = (event: PageTransitionEvent) => {
			if (event.persisted) {
				setCheckingOutPackId(null);
			}
		};
		window.addEventListener("pageshow", handlePageShow);
		return () => window.removeEventListener("pageshow", handlePageShow);
	}, []);

	const impersonated = Boolean(getSessionImpersonatedBy(session));
	const canReadBilling = hasPermission("billing:read");
	const canManageBilling = !impersonated && hasPermission("billing:manage");
	const canReadWallet = Boolean(
		session?.user.id && (hasPermission("ai:read") || canReadBilling)
	);

	const walletQuery = useWorkspaceWallet({
		activeOrgId,
		enabled: canReadWallet,
		userId: session?.user.id,
	});

	const catalogQuery = useBillingCatalog(activeOrgId, canReadBilling);
	const ordersQuery = useBillingOrders(activeOrgId, page, canReadBilling);
	const checkoutMutation = useCreateBillingCheckout(activeOrgId);
	const syncOrderMutation = useSyncBillingOrder(activeOrgId);

	if (orgLoading || isPermissionsPending) {
		return (
			<BillingShell>
				<Skeleton className="h-52 w-full rounded-2xl" />
				<Skeleton className="h-44 w-full rounded-2xl" />
			</BillingShell>
		);
	}

	if (!canReadBilling) {
		return (
			<BillingShell>
				<SettingsSection>
					<SettingsSectionContent>
						<p className="text-muted-foreground text-sm">
							You do not have permission to view workspace billing. Ask a
							workspace owner or administrator for access.
						</p>
					</SettingsSectionContent>
				</SettingsSection>
			</BillingShell>
		);
	}

	const catalog = catalogQuery.data;
	const orders = ordersQuery.data?.items ?? [];
	const pagination = ordersQuery.data?.pagination;
	const {
		activeCurrency,
		activeProviderName,
		availableCurrencies,
		availableProviders,
		providersByName,
	} = deriveCatalogSelection(catalog, selectedCurrency, selectedProvider);

	const handleCheckout = async (params: {
		currency: string;
		packId: string;
		provider: string;
	}) => {
		if (!canManageBilling) {
			return;
		}
		const opKey = `${params.packId}:${params.currency}:${params.provider}`;
		const operationId =
			pendingOpByKeyRef.current.get(opKey) ?? crypto.randomUUID();
		pendingOpByKeyRef.current.set(opKey, operationId);
		setCheckingOutPackId(params.packId);
		try {
			const result = await checkoutMutation.mutateAsync({
				currency: params.currency,
				operationId,
				packId: params.packId,
				provider: params.provider,
			});
			const allowedHosts = providersByName.get(result.provider)?.checkoutHosts;
			if (!isSafeCheckoutUrl(result.checkoutUrl, allowedHosts)) {
				throw new Error("Received an invalid checkout redirect URL");
			}
			pendingOpByKeyRef.current.delete(opKey);
			window.location.assign(result.checkoutUrl);
		} catch (error) {
			if (error instanceof ApiError && error.status === 409) {
				pendingOpByKeyRef.current.delete(opKey);
			}
			toast.error(
				error instanceof Error ? error.message : "Unable to start checkout"
			);
			setCheckingOutPackId(null);
		}
	};

	const handleSyncOrder = async (orderId: string) => {
		try {
			const updated = await syncOrderMutation.mutateAsync(orderId);
			if (updated.status === "paid") {
				toast.success(
					`Payment confirmed. ${updated.credits.toLocaleString()} credits added.`
				);
			} else if (updated.status === "canceled") {
				toast.info("Checkout session expired and the order was canceled.");
			} else if (updated.status === "pending") {
				toast.info("Payment is still awaiting confirmation from the provider.");
			} else {
				const statusLabel =
					BILLING_ORDER_STATUS_META[updated.status].label.toLowerCase();
				toast.info(`Order status updated to ${statusLabel}.`);
			}
		} catch (error) {
			toast.error(
				error instanceof Error
					? error.message
					: "Unable to check payment status"
			);
		}
	};

	const visiblePacks =
		catalog?.enabled && catalog.packs.length > 0
			? catalog.packs.flatMap((pack) => {
					const price = pack.prices.find(
						(entry) =>
							entry.currency === activeCurrency &&
							(!activeProviderName ||
								entry.providers.includes(activeProviderName))
					);
					return price ? [{ pack, price }] : [];
				})
			: [];

	const baselineUnitCost = visiblePacks.reduce<number | null>(
		(highest, entry) => {
			const rate = entry.price.amountMinor / entry.pack.credits;
			return highest === null || rate > highest ? rate : highest;
		},
		null
	);

	const renderPacksBody = () => {
		if (catalogQuery.isPending) {
			return (
				<div className="grid gap-4 sm:grid-cols-3">
					<Skeleton className="h-52 w-full rounded-xl" />
					<Skeleton className="h-52 w-full rounded-xl" />
					<Skeleton className="h-52 w-full rounded-xl" />
				</div>
			);
		}
		if (catalogQuery.isError) {
			return (
				<p className="text-destructive text-sm" role="alert">
					{catalogQuery.error.message}
				</p>
			);
		}
		if (!catalog?.enabled) {
			return (
				<p className="text-muted-foreground text-sm">
					Self-serve billing is not enabled on this environment. Contact your
					platform administrator to grant workspace credits.
				</p>
			);
		}
		if (visiblePacks.length === 0) {
			return (
				<p className="text-muted-foreground text-sm">
					{activeCurrency
						? "No credit packs are currently available for the selected currency."
						: "No credit packs are currently available."}
				</p>
			);
		}

		return (
			<div className="grid gap-4 sm:grid-cols-3">
				{visiblePacks.map(({ pack, price }, index) => {
					const providerForPack =
						activeProviderName ?? price.providers[0] ?? "";
					const unitCost = price.amountMinor / pack.credits;
					const savingsPercent =
						baselineUnitCost && baselineUnitCost > unitCost
							? Math.round((1 - unitCost / baselineUnitCost) * 100)
							: 0;
					const isFeatured =
						visiblePacks.length === 1 ||
						(visiblePacks.length === 3 && index === 1);

					return (
						<CreditPackCard
							canManageBilling={canManageBilling}
							checkingOutPackId={checkingOutPackId}
							isFeatured={isFeatured}
							key={pack.id}
							onCheckout={() =>
								void handleCheckout({
									currency: price.currency,
									packId: pack.id,
									provider: providerForPack,
								})
							}
							pack={pack}
							price={price}
							providerForPack={providerForPack}
							savingsPercent={savingsPercent}
						/>
					);
				})}
			</div>
		);
	};

	const renderOrdersBody = () => {
		if (ordersQuery.isPending) {
			return <Skeleton className="h-32 w-full rounded-lg" />;
		}
		if (ordersQuery.isError) {
			return (
				<p className="text-destructive text-sm" role="alert">
					{ordersQuery.error.message}
				</p>
			);
		}
		if (orders.length === 0) {
			return (
				<div className="flex flex-col items-center justify-center gap-2 py-8 text-center">
					<div className="bg-muted/60 text-muted-foreground flex size-10 items-center justify-center rounded-full">
						<Receipt aria-hidden="true" className="size-4" />
					</div>
					<p className="text-foreground text-sm font-medium">
						No purchases yet
					</p>
					<p className="text-muted-foreground max-w-xs text-xs">
						Completed credit pack purchases and payment receipts will appear
						here.
					</p>
				</div>
			);
		}
		return (
			<PurchaseHistoryTable
				isPlaceholderData={ordersQuery.isPlaceholderData}
				onPageChange={setPage}
				onSyncOrder={(orderId) => void handleSyncOrder(orderId)}
				orders={orders}
				page={page}
				pagination={pagination}
				syncingOrderId={
					syncOrderMutation.isPending
						? (syncOrderMutation.variables ?? null)
						: null
				}
			/>
		);
	};

	return (
		<BillingShell
			action={
				<BalanceHeroStat
					balance={walletQuery.data?.balance}
					isLoading={walletQuery.isLoading}
				/>
			}
			titleAccessory={
				catalog?.hasMockProvider ? (
					<Badge appearance="outline" size="sm" variant="warning">
						Mock mode
					</Badge>
				) : null
			}
		>
			{activeOrgId ? (
				<CheckoutReturnBanner
					activeOrgId={activeOrgId}
					checkoutState={checkoutState}
					key={`${activeOrgId}:${returnedOrderId ?? "none"}`}
					onDismiss={() =>
						router.replace("/settings/workspace/billing", { scroll: false })
					}
					orderId={returnedOrderId}
				/>
			) : null}

			{impersonated ? (
				<div
					className="border-border/70 bg-muted/40 rounded-xl border px-4 py-3 text-xs"
					role="status"
				>
					Purchases are disabled during impersonation sessions.
				</div>
			) : null}

			<SettingsSection>
				<SettingsSectionHeader
					action={
						catalog?.enabled ? (
							<CatalogSelectors
								activeCurrency={activeCurrency}
								activeProviderName={activeProviderName}
								availableCurrencies={availableCurrencies}
								availableProviders={availableProviders}
								onSelectCurrency={setSelectedCurrency}
								onSelectProvider={setSelectedProvider}
								providersByName={providersByName}
							/>
						) : undefined
					}
					description="One-time workspace credit top-ups with instant balance delivery."
					title="Credit Packs"
				/>
				<SettingsSectionContent>{renderPacksBody()}</SettingsSectionContent>
			</SettingsSection>

			<SettingsSection>
				<SettingsSectionHeader
					action={
						<Button
							disabled={ordersQuery.isFetching}
							onClick={() => void ordersQuery.refetch()}
							size="sm"
							type="button"
							variant="outline"
						>
							<RefreshCw
								aria-hidden="true"
								className={`mr-1.5 size-3.5 ${ordersQuery.isFetching ? "animate-spin" : ""}`}
							/>
							Refresh
						</Button>
					}
					description="Recent credit pack purchases, receipts, and refund adjustments."
					title="Purchase History"
				/>
				<SettingsSectionContent className="px-6 py-5">
					{renderOrdersBody()}
				</SettingsSectionContent>
			</SettingsSection>
		</BillingShell>
	);
}

export default function WorkspaceBillingPage() {
	return (
		<Suspense
			fallback={
				<BillingShell>
					<Skeleton className="h-52 w-full rounded-2xl" />
				</BillingShell>
			}
		>
			<WorkspaceBillingContent />
		</Suspense>
	);
}
