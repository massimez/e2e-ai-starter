import { Badge } from "@workspace/ui/components/badge";
import { Button } from "@workspace/ui/components/button";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@workspace/ui/components/table";
import { ExternalLink, RefreshCw } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { BILLING_ORDER_STATUS_META, isSafeHttpsUrl } from "@/lib/billing-hooks";
import {
	type BillingOrderListItem,
	type BillingOrdersPagination,
	formatLocalizedCurrency,
	formatLocalizedDateTime,
	getBillingStatusLabel,
} from "./billing-formatters";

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

export function PurchaseHistoryTable({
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
	pagination: BillingOrdersPagination | undefined;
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
