"use client";

import { useQueryClient } from "@tanstack/react-query";
import {
	formatCurrencyMinor,
	getCurrencyMinorUnitDigits,
} from "@workspace/shared/currency";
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
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { type ReactNode, Suspense, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { ApiError } from "@/lib/api-client";
import { getSessionImpersonatedBy } from "@/lib/auth-client";
import {
	BILLING_ORDER_STATUS_META,
	type BillingCatalogResponse,
	billingKeys,
	isSafeCheckoutUrl,
	isSafeHttpsUrl,
	useBillingCatalog,
	useBillingOrder,
	useBillingOrders,
	useCreateBillingCheckout,
	useSyncBillingOrder,
} from "@/lib/billing-hooks";
import {
	organizationKeys,
	useCurrentOrganization,
	useWorkspaceWallet,
} from "@/lib/organization-hooks";

const POLL_INTERVAL_MS = 2000;
const AUTO_SYNC_DELAY_MS = 3000;
const MAX_POLL_DURATION_MS = 20_000;
const MIN_SAVINGS_BADGE_PERCENT = 5;

function formatLocalizedCurrency(
	amountMinor: number,
	currency: string,
	locale: string
): string {
	const code = currency.trim().toUpperCase() || "USD";
	const digits = getCurrencyMinorUnitDigits(code);
	try {
		return new Intl.NumberFormat(locale, {
			currency: code,
			style: "currency",
		}).format(amountMinor / 10 ** digits);
	} catch {
		return formatCurrencyMinor(amountMinor, currency);
	}
}

function formatLocalizedPerCreditRate(
	amountMinor: number,
	credits: number,
	currency: string,
	locale: string,
	tPack: ReturnType<typeof useTranslations<"WorkspaceSettings.billing.pack">>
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
	const normalizedCurrency = currency.trim().toUpperCase() || "USD";
	try {
		const formatted = new Intl.NumberFormat(locale, {
			currency: normalizedCurrency,
			maximumFractionDigits: fractionDigits,
			minimumFractionDigits: Math.min(digits, fractionDigits),
			style: "currency",
		}).format(displayValue);
		return tPack("perCredit", { rate: `${prefix}${formatted}` });
	} catch {
		return tPack("perCredit", {
			rate: `${prefix}${normalizedCurrency} ${displayValue.toFixed(fractionDigits)}`,
		});
	}
}

function formatLocalizedDateTime(locale: string, value: string | Date): string {
	const parsed = value instanceof Date ? value : new Date(value);
	if (Number.isNaN(parsed.getTime())) {
		return "—";
	}
	return new Intl.DateTimeFormat(locale, {
		dateStyle: "medium",
		timeStyle: "short",
	}).format(parsed);
}

function getBillingStatusLabel(
	status: BillingOrderListItem["status"],
	tStatuses: ReturnType<
		typeof useTranslations<"WorkspaceSettings.billing.statuses">
	>
): string {
	return tStatuses(status);
}

function BillingShell({
	action,
	children,
	titleAccessory,
}: {
	action?: ReactNode;
	children: ReactNode;
	titleAccessory?: ReactNode;
}) {
	const t = useTranslations("WorkspaceSettings.billing");

	return (
		<SettingsPage
			action={action}
			description={t("description")}
			title={t("title")}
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
	const t = useTranslations("WorkspaceSettings.billing.balance");
	const tCommon = useTranslations("WorkspaceSettings.common");
	const format = useFormatter();

	return (
		<div className="border-border/70 bg-background/70 flex items-center gap-3.5 rounded-xl border px-4 py-3 backdrop-blur-xs">
			<div className="bg-primary/10 text-primary flex size-10 shrink-0 items-center justify-center rounded-lg">
				<Coins aria-hidden="true" className="size-5" />
			</div>
			<div>
				<p className="text-muted-foreground text-xs font-medium">
					{t("label")}
				</p>
				{balance === undefined ? (
					<p className="text-muted-foreground text-lg font-semibold tabular-nums">
						{isLoading ? tCommon("loading") : t("unavailable")}
					</p>
				) : (
					<p className="text-foreground flex items-baseline gap-1.5 text-2xl leading-tight font-bold tracking-tight tabular-nums">
						<span>{format.number(balance)}</span>
						<span className="text-muted-foreground text-xs font-normal">
							{t("creditsUnit", { count: balance })}
						</span>
					</p>
				)}
			</div>
		</div>
	);
}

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
	const t = useTranslations("WorkspaceSettings.billing.banner");
	const tStatuses = useTranslations("WorkspaceSettings.billing.statuses");
	const tCommon = useTranslations("WorkspaceSettings.common");
	const locale = useLocale();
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
	const t = useTranslations("WorkspaceSettings.billing.catalog");

	if (availableCurrencies.length <= 1 && availableProviders.length <= 1) {
		return null;
	}
	return (
		<div className="flex flex-wrap items-center gap-2">
			{availableCurrencies.length > 1 ? (
				<fieldset className="relative border-0 p-0">
					<legend className="sr-only">{t("selectCurrency")}</legend>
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
					<legend className="sr-only">{t("selectPaymentMethod")}</legend>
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
	const t = useTranslations("WorkspaceSettings.billing.pack");
	const locale = useLocale();
	const isSubmitting = checkingOutPackId === pack.id;
	const unitRate = formatLocalizedPerCreditRate(
		price.amountMinor,
		pack.credits,
		price.currency,
		locale,
		t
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
							{t("saveBadge", { percent: savingsPercent })}
						</Badge>
					) : null}
				</div>

				<div className="space-y-1">
					<div className="flex items-baseline gap-2">
						<span className="text-foreground text-3xl font-bold tracking-tight tabular-nums">
							{formatLocalizedCurrency(
								price.amountMinor,
								price.currency,
								locale
							)}
						</span>
						<span className="text-muted-foreground text-xs">
							{t("oneTime")}
						</span>
					</div>
					<div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-xs">
						<span className="text-foreground/90 inline-flex items-center gap-1 font-medium tabular-nums">
							<Coins
								aria-hidden="true"
								className="text-muted-foreground size-3.5"
							/>
							{t("creditsCount", { credits: pack.credits })}
						</span>
						{unitRate ? (
							<span className="text-muted-foreground tabular-nums">
								{unitRate}
							</span>
						) : null}
					</div>
				</div>

				<p className="border-border/60 text-muted-foreground min-h-10 border-t pt-3.5 text-xs leading-relaxed">
					{pack.description || t("defaultDescription")}
				</p>
			</div>

			<Button
				aria-label={t("buyAriaLabel", {
					credits: pack.credits,
					name: pack.name,
				})}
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
						? t("redirecting")
						: t("buyCredits", { credits: pack.credits })}
				</span>
				{isSubmitting ? null : (
					<ArrowRight aria-hidden="true" className="size-3.5 rtl:rotate-180" />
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
	const t = useTranslations("WorkspaceSettings.billing.history");
	const tPack = useTranslations("WorkspaceSettings.billing.pack");
	const tStatuses = useTranslations("WorkspaceSettings.billing.statuses");
	const locale = useLocale();

	const meta = BILLING_ORDER_STATUS_META[order.status];
	const statusLabel = getBillingStatusLabel(order.status, tStatuses);
	let adjustmentLabel: string | null = null;
	if (order.clawedBackCredits > 0) {
		adjustmentLabel = t("reversed", { count: order.clawedBackCredits });
	} else if (order.refundedCredits > 0) {
		adjustmentLabel = t("refunded", { count: order.refundedCredits });
	}

	return (
		<TableRow>
			<TableCell className="font-medium">{order.packName}</TableCell>
			<TableCell className="tabular-nums">
				<span>{tPack("creditsCount", { credits: order.credits })}</span>
				{adjustmentLabel ? (
					<span className="text-muted-foreground block text-xs">
						{adjustmentLabel}
					</span>
				) : null}
			</TableCell>
			<TableCell className="font-medium tabular-nums">
				{formatLocalizedCurrency(order.amountMinor, order.currency, locale)}
			</TableCell>
			<TableCell>
				<Badge appearance="outline" size="sm" variant={meta.variant}>
					{statusLabel}
				</Badge>
			</TableCell>
			<TableCell className="text-muted-foreground text-xs tabular-nums">
				{formatLocalizedDateTime(locale, order.createdAt)}
			</TableCell>
			{hasAnyAction ? (
				<TableCell className="text-end">
					<div className="flex justify-end gap-1.5">
						{canSync ? (
							<Button
								aria-label={t("checkStatusAriaLabel", {
									packName: order.packName,
								})}
								disabled={syncDisabled}
								onClick={() => onSyncOrder(order.id)}
								size="sm"
								type="button"
								variant="outline"
							>
								<RefreshCw
									aria-hidden="true"
									className={`me-1.5 size-3 ${isSyncingThisRow ? "animate-spin" : ""}`}
								/>
								{isSyncingThisRow ? t("checking") : t("checkStatus")}
							</Button>
						) : null}
						{safeReceiptUrl ? (
							<Button asChild size="sm" variant="ghost">
								<a
									aria-label={t("viewReceiptAriaLabel", {
										packName: order.packName,
									})}
									href={safeReceiptUrl}
									rel="noopener noreferrer"
									target="_blank"
								>
									{t("receipt")}
									<ExternalLink
										aria-hidden="true"
										className="ms-1 size-3 rtl:-scale-x-100"
									/>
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
	const t = useTranslations("WorkspaceSettings.billing.history");
	const tCommon = useTranslations("WorkspaceSettings.common");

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
						<TableHead>{t("columns.pack")}</TableHead>
						<TableHead>{t("columns.credits")}</TableHead>
						<TableHead>{t("columns.amount")}</TableHead>
						<TableHead>{t("columns.status")}</TableHead>
						<TableHead>{t("columns.date")}</TableHead>
						{hasAnyAction ? (
							<TableHead className="text-end">
								{hasAnySync ? t("columns.actions") : t("columns.receipt")}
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
						{t("pagination", {
							page: pagination.page,
							totalPages: pagination.totalPages,
						})}
					</span>
					<div className="flex gap-2">
						<Button
							disabled={page <= 1}
							onClick={() => onPageChange(Math.max(1, page - 1))}
							size="sm"
							type="button"
							variant="outline"
						>
							{tCommon("previous")}
						</Button>
						<Button
							disabled={!pagination.hasMore || isPlaceholderData}
							onClick={() => onPageChange(page + 1)}
							size="sm"
							type="button"
							variant="outline"
						>
							{tCommon("next")}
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
	const t = useTranslations("WorkspaceSettings.billing");
	const tStatuses = useTranslations("WorkspaceSettings.billing.statuses");
	const tCommon = useTranslations("WorkspaceSettings.common");
	const locale = useLocale();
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
						<p className="text-muted-foreground text-sm">{t("noPermission")}</p>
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
				throw new Error(t("errors.invalidCheckoutUrl"));
			}
			pendingOpByKeyRef.current.delete(opKey);
			window.location.assign(result.checkoutUrl);
		} catch (error) {
			if (error instanceof ApiError && error.status === 409) {
				pendingOpByKeyRef.current.delete(opKey);
			}
			toast.error(
				error instanceof Error ? error.message : t("errors.checkoutFailed")
			);
			setCheckingOutPackId(null);
		}
	};

	const handleSyncOrder = async (orderId: string) => {
		try {
			const updated = await syncOrderMutation.mutateAsync(orderId);
			if (updated.status === "paid") {
				toast.success(
					t("toasts.paymentConfirmed", { credits: updated.credits })
				);
			} else if (updated.status === "canceled") {
				toast.info(t("toasts.checkoutExpired"));
			} else if (updated.status === "pending") {
				toast.info(t("toasts.paymentPending"));
			} else {
				const statusLabel = getBillingStatusLabel(
					updated.status,
					tStatuses
				).toLocaleLowerCase(locale);
				toast.info(t("toasts.statusUpdated", { status: statusLabel }));
			}
		} catch (error) {
			toast.error(
				error instanceof Error ? error.message : t("errors.syncFailed")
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
				<p className="text-muted-foreground text-sm">{t("catalog.disabled")}</p>
			);
		}
		if (visiblePacks.length === 0) {
			return (
				<p className="text-muted-foreground text-sm">
					{activeCurrency ? t("catalog.emptyForCurrency") : t("catalog.empty")}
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
						{t("history.emptyTitle")}
					</p>
					<p className="text-muted-foreground max-w-xs text-xs">
						{t("history.emptyDescription")}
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
						{t("badges.mockMode")}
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
					{t("impersonatedNotice")}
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
					description={t("catalog.description")}
					title={t("catalog.title")}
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
								className={`me-1.5 size-3.5 ${ordersQuery.isFetching ? "animate-spin" : ""}`}
							/>
							{tCommon("refresh")}
						</Button>
					}
					description={t("history.description")}
					title={t("history.title")}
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
