"use client";

import { formatCurrencyMinor } from "@workspace/shared/currency";
import { Badge } from "@workspace/ui/components/badge";
import { Button } from "@workspace/ui/components/button";
import { Label } from "@workspace/ui/components/label";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@workspace/ui/components/select";
import {
	SettingsPage,
	SettingsSection,
	SettingsSectionHeader,
} from "@workspace/ui/components/settings-shell";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@workspace/ui/components/table";
import { BILLING_ORDER_STATUS_META } from "@workspace/web-core/billing";
import { formatDateTime } from "@workspace/web-core/format";
import { AlertTriangle, Pencil, Plus, RefreshCw } from "lucide-react";
import dynamic from "next/dynamic";
import { useId, useState } from "react";
import {
	AdminTableFrame,
	runAdminAction,
} from "@/app/(backoffice)/_components/admin-table-frame";
import {
	type AdminBillingOrderQueryFilters,
	type AdminBillingPack,
	useAdminBillingOrders,
	useAdminBillingPacks,
	useUpdateAdminBillingPack,
} from "@/lib/admin-hooks";

const BillingPackDialog = dynamic(
	() =>
		import("./_components/billing-pack-dialog").then(
			(mod) => mod.BillingPackDialog
		),
	{ ssr: false }
);

const PAGE_LIMIT = 25;

function BillingOrdersSection({
	orders,
	ordersQuery,
	setPage,
	setShortfallFilter,
	setStatusFilter,
	shortfallFilter,
	shortfallFilterId,
	statusFilter,
	statusFilterId,
}: {
	orders: NonNullable<
		ReturnType<typeof useAdminBillingOrders>["data"]
	>["items"];
	ordersQuery: ReturnType<typeof useAdminBillingOrders>;
	setPage: React.Dispatch<React.SetStateAction<number>>;
	setShortfallFilter: React.Dispatch<
		React.SetStateAction<NonNullable<"all" | "true" | "false" | undefined>>
	>;
	setStatusFilter: React.Dispatch<
		React.SetStateAction<
			NonNullable<
				| "all"
				| "pending"
				| "paid"
				| "canceled"
				| "refunded"
				| "partially_refunded"
				| "disputed"
				| undefined
			>
		>
	>;
	shortfallFilter: NonNullable<"all" | "true" | "false" | undefined>;
	shortfallFilterId: string;
	statusFilter: NonNullable<
		| "all"
		| "pending"
		| "paid"
		| "canceled"
		| "refunded"
		| "partially_refunded"
		| "disputed"
		| undefined
	>;
	statusFilterId: string;
}) {
	return (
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
				description="Cross-tenant purchase history, refunds, disputes, and unrecovered credit shortfalls."
				title="Billing Orders"
			/>

			<div className="border-border flex flex-wrap items-end gap-4 border-b p-4">
				<div className="w-48 space-y-1.5">
					<Label htmlFor={statusFilterId}>Status</Label>
					<Select
						onValueChange={(value) => {
							setStatusFilter(
								value as NonNullable<AdminBillingOrderQueryFilters["status"]>
							);
							setPage(1);
						}}
						value={statusFilter}
					>
						<SelectTrigger id={statusFilterId}>
							<SelectValue />
						</SelectTrigger>
						<SelectContent>
							<SelectItem value="all">All statuses</SelectItem>
							{Object.entries(BILLING_ORDER_STATUS_META).map(
								([value, meta]) => (
									<SelectItem key={value} value={value}>
										{meta.label}
									</SelectItem>
								)
							)}
						</SelectContent>
					</Select>
				</div>

				<div className="w-48 space-y-1.5">
					<Label htmlFor={shortfallFilterId}>Clawback Shortfall</Label>
					<Select
						onValueChange={(value) => {
							setShortfallFilter(
								value as NonNullable<
									AdminBillingOrderQueryFilters["hasShortfall"]
								>
							);
							setPage(1);
						}}
						value={shortfallFilter}
					>
						<SelectTrigger id={shortfallFilterId}>
							<SelectValue />
						</SelectTrigger>
						<SelectContent>
							<SelectItem value="all">All orders</SelectItem>
							<SelectItem value="true">Shortfall &gt; 0 only</SelectItem>
							<SelectItem value="false">No shortfall</SelectItem>
						</SelectContent>
					</Select>
				</div>
			</div>

			<AdminTableFrame
				emptyMessage="No billing orders match the current filters."
				error={ordersQuery.error}
				errorFallback="Failed to load billing orders."
				isEmpty={orders.length === 0}
				isError={ordersQuery.isError}
				isPending={ordersQuery.isPending}
				itemLabel="orders"
				onPageChange={setPage}
				onRetry={() => void ordersQuery.refetch()}
				pagination={ordersQuery.data?.pagination}
			>
				<Table>
					<TableHeader>
						<TableRow>
							<TableHead>Workspace</TableHead>
							<TableHead>Pack</TableHead>
							<TableHead>Amount</TableHead>
							<TableHead>Status</TableHead>
							<TableHead>Refund / Shortfall</TableHead>
							<TableHead>Provider</TableHead>
							<TableHead>Created</TableHead>
						</TableRow>
					</TableHeader>
					<TableBody>
						{orders.map((order) => {
							const meta = BILLING_ORDER_STATUS_META[order.status];
							return (
								<TableRow key={order.id}>
									<TableCell>
										<div className="font-medium">{order.organizationName}</div>
										<div className="text-muted-foreground text-xs">
											{order.actorEmail ?? order.actorId ?? "Deleted user"}
										</div>
									</TableCell>
									<TableCell>
										<div>{order.packName}</div>
										<div className="text-muted-foreground text-xs tabular-nums">
											{order.credits.toLocaleString()} credits
										</div>
									</TableCell>
									<TableCell className="tabular-nums">
										{formatCurrencyMinor(order.amountMinor, order.currency)}
									</TableCell>
									<TableCell>
										<Badge
											appearance="outline"
											size="sm"
											variant={meta.variant}
										>
											{meta.label}
										</Badge>
									</TableCell>
									<TableCell className="text-xs tabular-nums">
										{order.refundedCredits > 0 ? (
											<div className="space-y-0.5">
												<div>
													Clawed back:{" "}
													{order.clawedBackCredits.toLocaleString()}
												</div>
												{order.unrecoveredShortfallCredits > 0 ? (
													<Badge
														appearance="outline"
														className="gap-1"
														size="sm"
														variant="destructive"
													>
														<AlertTriangle
															aria-hidden="true"
															className="size-3"
														/>
														Shortfall:{" "}
														{order.unrecoveredShortfallCredits.toLocaleString()}
													</Badge>
												) : null}
											</div>
										) : (
											<span className="text-muted-foreground">—</span>
										)}
									</TableCell>
									<TableCell className="capitalize">{order.provider}</TableCell>
									<TableCell className="text-muted-foreground text-xs">
										{formatDateTime(order.createdAt)}
									</TableCell>
								</TableRow>
							);
						})}
					</TableBody>
				</Table>
			</AdminTableFrame>
		</SettingsSection>
	);
}

function CreditPacksSection({
	handleToggleActive,
	packs,
	packsQuery,
	setDialogOpen,
	setEditingPack,
	updatePack,
}: {
	handleToggleActive: (pack: AdminBillingPack) => Promise<void>;
	packs: AdminBillingPack[];
	packsQuery: ReturnType<typeof useAdminBillingPacks>;
	setDialogOpen: React.Dispatch<React.SetStateAction<boolean>>;
	setEditingPack: (value: AdminBillingPack | null) => void;
	updatePack: Pick<ReturnType<typeof useUpdateAdminBillingPack>, "isPending">;
}) {
	return (
		<SettingsSection>
			<SettingsSectionHeader
				action={
					<Button
						onClick={() => {
							setEditingPack(null);
							setDialogOpen(true);
						}}
						size="sm"
						type="button"
					>
						<Plus aria-hidden="true" className="mr-1.5 size-3.5" />
						New Pack
					</Button>
				}
				description="Active packs appear on each workspace's Billing page."
				title="Credit Packs"
			/>
			<AdminTableFrame
				emptyMessage="No credit packs configured yet."
				error={packsQuery.error}
				errorFallback="Failed to load credit packs."
				isEmpty={packs.length === 0}
				isError={packsQuery.isError}
				isPending={packsQuery.isPending}
				itemLabel="packs"
				onRetry={() => void packsQuery.refetch()}
			>
				<Table>
					<TableHeader>
						<TableRow>
							<TableHead>Pack</TableHead>
							<TableHead>Credits</TableHead>
							<TableHead>Prices</TableHead>
							<TableHead>Status</TableHead>
							<TableHead className="text-right">Actions</TableHead>
						</TableRow>
					</TableHeader>
					<TableBody>
						{packs.map((pack) => (
							<TableRow key={pack.id}>
								<TableCell>
									<div className="font-medium">{pack.name}</div>
									<div className="text-muted-foreground font-mono text-xs">
										{pack.slug}
									</div>
								</TableCell>
								<TableCell className="tabular-nums">
									{pack.credits.toLocaleString()}
								</TableCell>
								<TableCell>
									<div className="flex flex-wrap gap-1.5">
										{pack.prices.map((price) => {
											const providerKeys = Object.keys(price.providerPriceIds);
											return (
												<Badge
													className="tabular-nums"
													key={price.id}
													variant="secondary"
												>
													{formatCurrencyMinor(
														price.amountMinor,
														price.currency
													)}
													{providerKeys.length > 0
														? ` · ${providerKeys.join(", ")}`
														: ""}
												</Badge>
											);
										})}
									</div>
								</TableCell>
								<TableCell>
									<Badge
										appearance="outline"
										size="sm"
										variant={pack.active ? "success" : "outline"}
									>
										{pack.active ? "Active" : "Inactive"}
									</Badge>
								</TableCell>
								<TableCell className="text-right">
									<div className="flex justify-end gap-1.5">
										<Button
											aria-label={
												pack.active
													? `Deactivate ${pack.name}`
													: `Activate ${pack.name}`
											}
											disabled={updatePack.isPending}
											onClick={() => void handleToggleActive(pack)}
											size="sm"
											type="button"
											variant="ghost"
										>
											{pack.active ? "Deactivate" : "Activate"}
										</Button>
										<Button
											aria-label={`Edit ${pack.name}`}
											onClick={() => {
												setEditingPack(pack);
												setDialogOpen(true);
											}}
											size="sm"
											type="button"
											variant="outline"
										>
											<Pencil aria-hidden="true" className="mr-1.5 size-3" />
											Edit
										</Button>
									</div>
								</TableCell>
							</TableRow>
						))}
					</TableBody>
				</Table>
			</AdminTableFrame>
		</SettingsSection>
	);
}

export default function AdminBillingPage() {
	const statusFilterId = useId();
	const shortfallFilterId = useId();
	const [dialogOpen, setDialogOpen] = useState(false);
	const [editingPack, setEditingPack] = useState<AdminBillingPack | null>(null);
	const [page, setPage] = useState(1);
	const [statusFilter, setStatusFilter] =
		useState<NonNullable<AdminBillingOrderQueryFilters["status"]>>("all");
	const [shortfallFilter, setShortfallFilter] =
		useState<NonNullable<AdminBillingOrderQueryFilters["hasShortfall"]>>("all");

	const packsQuery = useAdminBillingPacks();
	const updatePack = useUpdateAdminBillingPack();
	const ordersQuery = useAdminBillingOrders({
		hasShortfall: shortfallFilter,
		limit: PAGE_LIMIT,
		page,
		status: statusFilter,
	});

	const packs = packsQuery.data ?? [];
	const orders = ordersQuery.data?.items ?? [];

	const handleToggleActive = async (pack: AdminBillingPack) => {
		await runAdminAction(
			() => updatePack.mutateAsync({ active: !pack.active, packId: pack.id }),
			{
				errorFallback: "Failed to update pack status",
				successMessage: pack.active
					? `Deactivated "${pack.name}".`
					: `Activated "${pack.name}".`,
			}
		);
	};

	return (
		<SettingsPage
			description="Manage self-serve credit packs and monitor cross-tenant billing orders, refunds, and clawback shortfalls."
			title="Billing"
		>
			<CreditPacksSection
				handleToggleActive={handleToggleActive}
				packs={packs}
				packsQuery={packsQuery}
				setDialogOpen={setDialogOpen}
				setEditingPack={setEditingPack}
				updatePack={updatePack}
			/>

			<BillingOrdersSection
				orders={orders}
				ordersQuery={ordersQuery}
				setPage={setPage}
				setShortfallFilter={setShortfallFilter}
				setStatusFilter={setStatusFilter}
				shortfallFilter={shortfallFilter}
				shortfallFilterId={shortfallFilterId}
				statusFilter={statusFilter}
				statusFilterId={statusFilterId}
			/>

			{dialogOpen ? (
				<BillingPackDialog
					onOpenChange={setDialogOpen}
					open={dialogOpen}
					pack={editingPack}
				/>
			) : null}
		</SettingsPage>
	);
}
