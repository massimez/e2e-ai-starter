"use client";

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
import { ArrowLeft, CheckCircle2, Loader2, XCircle } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, Suspense } from "react";
import { toast } from "sonner";
import { getSessionImpersonatedBy } from "@/lib/auth-client";
import {
	BILLING_ORDER_STATUS_META,
	type BillingOrderDetailResponse,
	useBillingOrder,
	useMockBillingOrderAction,
} from "@/lib/billing-hooks";
import { useCurrentOrganization } from "@/lib/organization-hooks";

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

function getBillingStatusLabel(
	status: BillingOrderDetailResponse["status"],
	tStatuses: ReturnType<
		typeof useTranslations<"WorkspaceSettings.billing.statuses">
	>
): string {
	return tStatuses(status);
}

function MockCheckoutShell({ children }: { children: ReactNode }) {
	const t = useTranslations("WorkspaceSettings.mockCheckout");

	return (
		<SettingsPage
			action={
				<Button asChild size="sm" variant="outline">
					<Link href="/settings/workspace/billing">
						<ArrowLeft aria-hidden="true" className="size-3.5 rtl:rotate-180" />
						{t("backToBilling")}
					</Link>
				</Button>
			}
			description={t("description")}
			title={t("title")}
			titleAccessory={
				<Badge appearance="outline" size="sm" variant="warning">
					{t("devSimulatorBadge")}
				</Badge>
			}
		>
			{children}
		</SettingsPage>
	);
}

function CheckoutNotice({
	message,
	tone = "muted",
}: {
	message: string;
	tone?: "destructive" | "muted";
}) {
	const t = useTranslations("WorkspaceSettings.mockCheckout");

	return (
		<SettingsSection>
			<SettingsSectionContent className="flex flex-wrap items-center justify-between gap-4">
				<p
					className={
						tone === "destructive"
							? "text-destructive text-sm"
							: "text-muted-foreground text-sm"
					}
					role={tone === "destructive" ? "alert" : undefined}
				>
					{message}
				</p>
				<Button asChild size="sm" variant="outline">
					<Link href="/settings/workspace/billing">{t("returnToBilling")}</Link>
				</Button>
			</SettingsSectionContent>
		</SettingsSection>
	);
}

function MockCheckoutOrderSection({
	canManageBilling,
	impersonated,
	isCanceling,
	isPaying,
	isPending,
	onRunAction,
	order,
}: {
	canManageBilling: boolean;
	impersonated: boolean;
	isCanceling: boolean;
	isPaying: boolean;
	isPending: boolean;
	onRunAction: (action: "cancel" | "pay") => void;
	order: BillingOrderDetailResponse;
}) {
	const t = useTranslations("WorkspaceSettings.mockCheckout");
	const tBillingPack = useTranslations("WorkspaceSettings.billing.pack");
	const tStatuses = useTranslations("WorkspaceSettings.billing.statuses");
	const locale = useLocale();
	const statusMeta = BILLING_ORDER_STATUS_META[order.status];
	const statusLabel = getBillingStatusLabel(order.status, tStatuses);
	const formattedTotal = formatLocalizedCurrency(
		order.amountMinor,
		order.currency,
		locale
	);

	return (
		<SettingsSection>
			<SettingsSectionHeader
				action={
					<Badge appearance="outline" size="sm" variant={statusMeta.variant}>
						{statusLabel}
					</Badge>
				}
				description={t("summary.description")}
				title={t("summary.title")}
			/>
			<SettingsSectionContent className="space-y-6">
				<dl className="grid gap-4 sm:grid-cols-3">
					<div className="border-border/70 bg-muted/25 rounded-xl border p-4">
						<dt className="text-muted-foreground text-xs font-medium">
							{t("summary.pack")}
						</dt>
						<dd className="text-foreground mt-1 text-lg font-semibold">
							{order.packName}
						</dd>
					</div>
					<div className="border-border/70 bg-muted/25 rounded-xl border p-4">
						<dt className="text-muted-foreground text-xs font-medium">
							{t("summary.credits")}
						</dt>
						<dd className="text-foreground mt-1 text-lg font-semibold tabular-nums">
							{tBillingPack("creditsCount", { credits: order.credits })}
						</dd>
					</div>
					<div className="border-border/70 bg-muted/25 rounded-xl border p-4">
						<dt className="text-muted-foreground text-xs font-medium">
							{t("summary.total")}
						</dt>
						<dd className="text-foreground mt-1 text-lg font-bold tabular-nums">
							{formattedTotal}
						</dd>
					</div>
				</dl>

				{canManageBilling ? null : (
					<p className="text-muted-foreground text-xs" role="status">
						{impersonated
							? t("notices.impersonated")
							: t("notices.noPurchasePermission")}
					</p>
				)}

				<div className="border-border/60 flex flex-wrap items-center justify-end gap-2.5 border-t pt-5">
					{order.status === "pending" && canManageBilling ? (
						<>
							<Button
								disabled={isPending}
								onClick={() => onRunAction("cancel")}
								size="sm"
								type="button"
								variant="outline"
							>
								{isCanceling ? (
									<Loader2
										aria-hidden="true"
										className="size-3.5 animate-spin"
									/>
								) : (
									<XCircle aria-hidden="true" className="size-3.5" />
								)}
								{isCanceling
									? t("actions.canceling")
									: t("actions.cancelCheckout")}
							</Button>
							<Button
								disabled={isPending}
								onClick={() => onRunAction("pay")}
								size="sm"
								type="button"
							>
								{isPaying ? (
									<Loader2
										aria-hidden="true"
										className="size-3.5 animate-spin"
									/>
								) : (
									<CheckCircle2 aria-hidden="true" className="size-3.5" />
								)}
								{isPaying
									? t("actions.confirmingPayment")
									: t("actions.completePayment", { total: formattedTotal })}
							</Button>
						</>
					) : (
						<Button asChild size="sm" variant="outline">
							<Link href="/settings/workspace/billing">
								{t("returnToBilling")}
							</Link>
						</Button>
					)}
				</div>
			</SettingsSectionContent>
		</SettingsSection>
	);
}

function MockCheckoutContent() {
	const t = useTranslations("WorkspaceSettings.mockCheckout");
	const router = useRouter();
	const searchParams = useSearchParams();
	const orderId = searchParams.get("orderId");
	const {
		activeOrgId,
		hasPermission,
		isLoading: orgLoading,
		isPermissionsPending,
		session,
	} = useCurrentOrganization();
	const impersonated = Boolean(getSessionImpersonatedBy(session));
	const canReadBilling = hasPermission("billing:read");
	const canManageBilling = !impersonated && hasPermission("billing:manage");
	const orderQuery = useBillingOrder(activeOrgId, orderId, {
		enabled: canReadBilling,
	});
	const mockAction = useMockBillingOrderAction(activeOrgId);
	const isPaying =
		mockAction.isPending && mockAction.variables?.action === "pay";
	const isCanceling =
		mockAction.isPending && mockAction.variables?.action === "cancel";

	const runAction = async (action: "cancel" | "pay") => {
		if (
			!(orderId && canManageBilling) ||
			mockAction.isPending ||
			mockAction.isSuccess
		) {
			return;
		}
		try {
			await mockAction.mutateAsync({ action, orderId });
			const state = action === "pay" ? "success" : "canceled";
			router.push(
				`/settings/workspace/billing?checkout=${state}&orderId=${encodeURIComponent(orderId)}`
			);
		} catch (error) {
			toast.error(
				error instanceof Error ? error.message : t("errors.actionFailed")
			);
		}
	};

	const renderBody = () => {
		if (!orderId) {
			return (
				<CheckoutNotice
					message={t("errors.missingOrderId")}
					tone="destructive"
				/>
			);
		}
		if (orgLoading || isPermissionsPending) {
			return <Skeleton className="h-56 w-full rounded-2xl" />;
		}
		if (!(activeOrgId && canReadBilling)) {
			return <CheckoutNotice message={t("errors.noReadPermission")} />;
		}
		if (orderQuery.isPending) {
			return <Skeleton className="h-56 w-full rounded-2xl" />;
		}
		if (orderQuery.isError || !orderQuery.data) {
			return (
				<CheckoutNotice
					message={orderQuery.error?.message ?? t("errors.orderNotFound")}
					tone="destructive"
				/>
			);
		}
		if (orderQuery.data.provider !== "mock") {
			return <CheckoutNotice message={t("errors.mockOnly")} />;
		}
		return (
			<MockCheckoutOrderSection
				canManageBilling={canManageBilling}
				impersonated={impersonated}
				isCanceling={isCanceling}
				isPaying={isPaying}
				isPending={mockAction.isPending || mockAction.isSuccess}
				onRunAction={(action) => void runAction(action)}
				order={orderQuery.data}
			/>
		);
	};

	return <MockCheckoutShell>{renderBody()}</MockCheckoutShell>;
}

export default function MockCheckoutPage() {
	return (
		<Suspense
			fallback={
				<MockCheckoutShell>
					<Skeleton className="h-56 w-full rounded-2xl" />
				</MockCheckoutShell>
			}
		>
			<MockCheckoutContent />
		</Suspense>
	);
}
