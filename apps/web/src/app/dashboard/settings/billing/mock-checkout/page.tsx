"use client";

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
import { ArrowLeft, CheckCircle2, Loader2, XCircle } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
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

function MockCheckoutShell({ children }: { children: ReactNode }) {
	return (
		<SettingsPage
			action={
				<Button asChild size="sm" variant="outline">
					<Link href="/settings/workspace/billing">
						<ArrowLeft aria-hidden="true" className="size-3.5" />
						Back to Billing
					</Link>
				</Button>
			}
			description="Simulate payment completion or cancellation locally without a live charge."
			title="Mock Checkout"
			titleAccessory={
				<Badge appearance="outline" size="sm" variant="warning">
					Dev simulator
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
					<Link href="/settings/workspace/billing">Return to Billing</Link>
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
	const statusMeta = BILLING_ORDER_STATUS_META[order.status];
	const formattedTotal = formatCurrencyMinor(order.amountMinor, order.currency);

	return (
		<SettingsSection>
			<SettingsSectionHeader
				action={
					<Badge appearance="outline" size="sm" variant={statusMeta.variant}>
						{statusMeta.label}
					</Badge>
				}
				description="Review the pack and complete or cancel this test checkout."
				title="Order Summary"
			/>
			<SettingsSectionContent className="space-y-6">
				<dl className="grid gap-4 sm:grid-cols-3">
					<div className="border-border/70 bg-muted/25 rounded-xl border p-4">
						<dt className="text-muted-foreground text-xs font-medium">Pack</dt>
						<dd className="text-foreground mt-1 text-lg font-semibold">
							{order.packName}
						</dd>
					</div>
					<div className="border-border/70 bg-muted/25 rounded-xl border p-4">
						<dt className="text-muted-foreground text-xs font-medium">
							Credits
						</dt>
						<dd className="text-foreground mt-1 text-lg font-semibold tabular-nums">
							{order.credits.toLocaleString()} credits
						</dd>
					</div>
					<div className="border-border/70 bg-muted/25 rounded-xl border p-4">
						<dt className="text-muted-foreground text-xs font-medium">Total</dt>
						<dd className="text-foreground mt-1 text-lg font-bold tabular-nums">
							{formattedTotal}
						</dd>
					</div>
				</dl>

				{canManageBilling ? null : (
					<p className="text-muted-foreground text-xs" role="status">
						{impersonated
							? "Mock checkout actions are disabled during impersonation."
							: "You do not have permission to complete workspace purchases."}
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
								{isCanceling ? "Canceling…" : "Cancel Checkout"}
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
									? "Confirming payment…"
									: `Complete Payment (${formattedTotal})`}
							</Button>
						</>
					) : (
						<Button asChild size="sm" variant="outline">
							<Link href="/settings/workspace/billing">Return to Billing</Link>
						</Button>
					)}
				</div>
			</SettingsSectionContent>
		</SettingsSection>
	);
}

function MockCheckoutContent() {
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
				error instanceof Error ? error.message : "Mock checkout action failed"
			);
		}
	};

	const renderBody = () => {
		if (!orderId) {
			return <CheckoutNotice message="Missing order ID." tone="destructive" />;
		}
		if (orgLoading || isPermissionsPending) {
			return <Skeleton className="h-56 w-full rounded-2xl" />;
		}
		if (!(activeOrgId && canReadBilling)) {
			return (
				<CheckoutNotice message="You do not have permission to view workspace billing orders." />
			);
		}
		if (orderQuery.isPending) {
			return <Skeleton className="h-56 w-full rounded-2xl" />;
		}
		if (orderQuery.isError || !orderQuery.data) {
			return (
				<CheckoutNotice
					message={orderQuery.error?.message ?? "Order not found."}
					tone="destructive"
				/>
			);
		}
		if (orderQuery.data.provider !== "mock") {
			return (
				<CheckoutNotice message="Mock checkout is only available for mock billing orders." />
			);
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
