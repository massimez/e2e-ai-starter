"use client";

import { Badge } from "@workspace/ui/components/badge";
import { Button } from "@workspace/ui/components/button";
import {
	SettingsPage,
	SettingsSection,
	SettingsSectionContent,
	SettingsSectionHeader,
} from "@workspace/ui/components/settings-shell";
import { Skeleton } from "@workspace/ui/components/skeleton";
import { Coins, Receipt, RefreshCw } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { type ReactNode, Suspense, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { ApiError } from "@/lib/api-client";
import { getSessionImpersonatedBy } from "@/lib/auth-client";
import {
	isSafeCheckoutUrl,
	useBillingCatalog,
	useBillingOrders,
	useCreateBillingCheckout,
	useSyncBillingOrder,
} from "@/lib/billing-hooks";
import {
	useCurrentOrganization,
	useWorkspaceWallet,
} from "@/lib/organization-hooks";
import {
	type BillingOrderListItem,
	type BillingOrdersPagination,
	deriveCatalogSelection,
	getBillingStatusLabel,
} from "./_components/billing-formatters";
import { CheckoutReturnBanner } from "./_components/checkout-return-banner";
import {
	CatalogSelectors,
	CreditPackCard,
} from "./_components/credit-pack-catalog";
import { PurchaseHistoryTable } from "./_components/purchase-history-table";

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

function createPurchaseHistoryRenderer({
	handleSyncOrder,
	orders,
	ordersQuery,
	page,
	pagination,
	setPage,
	syncOrderMutation,
	t,
}: {
	handleSyncOrder: (orderId: string) => Promise<void>;
	orders: BillingOrderListItem[];
	ordersQuery: ReturnType<typeof useBillingOrders>;
	page: number;
	pagination: BillingOrdersPagination | undefined;
	setPage: React.Dispatch<React.SetStateAction<number>>;
	syncOrderMutation: ReturnType<typeof useSyncBillingOrder>;
	t: ReturnType<typeof useTranslations<"WorkspaceSettings.billing">>;
}) {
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
	return { renderOrdersBody };
}

function createCreditPackRenderer({
	activeCurrency,
	activeProviderName,
	canManageBilling,
	catalog,
	catalogQuery,
	checkingOutPackId,
	handleCheckout,
	t,
}: {
	activeCurrency: string | null;
	activeProviderName: string | null;
	canManageBilling: boolean;
	catalog: ReturnType<typeof useBillingCatalog>["data"];
	catalogQuery: ReturnType<typeof useBillingCatalog>;
	checkingOutPackId: string | null;
	handleCheckout: (params: {
		currency: string;
		packId: string;
		provider: string;
	}) => Promise<void>;
	t: ReturnType<typeof useTranslations<"WorkspaceSettings.billing">>;
}) {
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
	return { renderPacksBody };
}

function createBillingOrderActions({
	canManageBilling,
	checkoutMutation,
	locale,
	pendingOpByKeyRef,
	providersByName,
	setCheckingOutPackId,
	syncOrderMutation,
	t,
	tStatuses,
}: {
	canManageBilling: boolean;
	checkoutMutation: Pick<
		ReturnType<typeof useCreateBillingCheckout>,
		"mutateAsync"
	>;
	locale: "en" | "fr" | "ar";
	pendingOpByKeyRef: React.RefObject<Map<string, string>>;
	providersByName: ReturnType<typeof deriveCatalogSelection>["providersByName"];
	setCheckingOutPackId: React.Dispatch<React.SetStateAction<string | null>>;
	syncOrderMutation: Pick<
		ReturnType<typeof useSyncBillingOrder>,
		"mutateAsync"
	>;
	t: ReturnType<typeof useTranslations<"WorkspaceSettings.billing">>;
	tStatuses: ReturnType<
		typeof useTranslations<"WorkspaceSettings.billing.statuses">
	>;
}) {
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
	return { handleCheckout, handleSyncOrder };
}

function useWorkspaceBillingQueries({
	activeOrgId,
	checkoutState,
	hasPermission,
	returnedOrderId,
	router,
	session,
}: {
	activeOrgId: string | undefined;
	checkoutState: string | null;
	hasPermission: (permission: string) => boolean;
	returnedOrderId: string | null;
	router: ReturnType<typeof useRouter>;
	session: ReturnType<typeof useCurrentOrganization>["session"];
}) {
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
	return {
		canManageBilling,
		canReadBilling,
		catalogQuery,
		checkingOutPackId,
		checkoutMutation,
		impersonated,
		ordersQuery,
		page,
		pendingOpByKeyRef,
		selectedCurrency,
		selectedProvider,
		setCheckingOutPackId,
		setPage,
		setSelectedCurrency,
		setSelectedProvider,
		syncOrderMutation,
		walletQuery,
	};
}

function WorkspaceBillingSections({
	billing,
}: {
	billing: ReturnType<typeof useWorkspaceBillingQueries>;
}) {
	const t = useTranslations("WorkspaceSettings.billing");
	const tStatuses = useTranslations("WorkspaceSettings.billing.statuses");
	const tCommon = useTranslations("WorkspaceSettings.common");
	const locale = useLocale();
	const {
		canManageBilling,
		catalogQuery,
		checkingOutPackId,
		checkoutMutation,
		ordersQuery,
		page,
		pendingOpByKeyRef,
		selectedCurrency,
		selectedProvider,
		setCheckingOutPackId,
		setPage,
		setSelectedCurrency,
		setSelectedProvider,
		syncOrderMutation,
	} = billing;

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

	const { handleCheckout, handleSyncOrder } = createBillingOrderActions({
		canManageBilling,
		checkoutMutation,
		locale,
		pendingOpByKeyRef,
		providersByName,
		setCheckingOutPackId,
		syncOrderMutation,
		t,
		tStatuses,
	});

	const { renderPacksBody } = createCreditPackRenderer({
		activeCurrency,
		activeProviderName,
		canManageBilling,
		catalog,
		catalogQuery,
		checkingOutPackId,
		handleCheckout,
		t,
	});

	const { renderOrdersBody } = createPurchaseHistoryRenderer({
		handleSyncOrder,
		orders,
		ordersQuery,
		page,
		pagination,
		setPage,
		syncOrderMutation,
		t,
	});

	return (
		<>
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
		</>
	);
}

function WorkspaceBillingContent() {
	const t = useTranslations("WorkspaceSettings.billing");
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
	const billing = useWorkspaceBillingQueries({
		activeOrgId,
		checkoutState,
		hasPermission,
		returnedOrderId,
		router,
		session,
	});

	if (orgLoading || isPermissionsPending) {
		return (
			<BillingShell>
				<Skeleton className="h-52 w-full rounded-2xl" />
				<Skeleton className="h-44 w-full rounded-2xl" />
			</BillingShell>
		);
	}

	if (!billing.canReadBilling) {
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

	return (
		<BillingShell
			action={
				<BalanceHeroStat
					balance={billing.walletQuery.data?.balance}
					isLoading={billing.walletQuery.isLoading}
				/>
			}
			titleAccessory={
				billing.catalogQuery.data?.hasMockProvider ? (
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

			{billing.impersonated ? (
				<div
					className="border-border/70 bg-muted/40 rounded-xl border px-4 py-3 text-xs"
					role="status"
				>
					{t("impersonatedNotice")}
				</div>
			) : null}

			<WorkspaceBillingSections billing={billing} />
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
