"use client";

import { formatBytes } from "@workspace/shared/storage";
import { Badge } from "@workspace/ui/components/badge";
import { Button } from "@workspace/ui/components/button";
import {
	SettingsPage,
	SettingsSection,
	SettingsSectionHeader,
} from "@workspace/ui/components/settings-shell";
import { Skeleton } from "@workspace/ui/components/skeleton";
import { StatCard, StatSummary } from "@workspace/ui/components/stat-summary";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@workspace/ui/components/table";
import { DashboardTile } from "@workspace/web-core/components/dashboard-tile";
import { formatDateTime } from "@workspace/web-core/format";
import {
	Activity,
	ArrowUpRight,
	Building2,
	CreditCard,
	RefreshCw,
	ScrollText,
	Users,
} from "lucide-react";
import Link from "next/link";
import {
	type AdminOverviewResponse,
	useAdminOverview,
} from "@/lib/admin-hooks";

function MetricsGrid({
	metrics,
}: {
	metrics: AdminOverviewResponse["metrics"] | undefined;
}) {
	const storagePercent =
		metrics && metrics.totalStorageLimitBytes > 0
			? (metrics.totalStorageUsedBytes / metrics.totalStorageLimitBytes) * 100
			: undefined;

	return (
		<StatSummary>
			<StatCard
				helper={
					metrics &&
					`${metrics.verifiedUsers.toLocaleString()} verified · ${metrics.twoFactorAdoptionPercent}% 2FA · ${metrics.platformAdmins.toLocaleString()} admins`
				}
				isLoading={!metrics}
				label="Total users"
				value={metrics?.totalUsers.toLocaleString() ?? "—"}
			/>
			<StatCard
				helper={
					metrics &&
					`${metrics.activeSessions.toLocaleString()} active sessions · ${metrics.bannedUsers.toLocaleString()} banned users`
				}
				isLoading={!metrics}
				label="Organizations"
				value={metrics?.totalOrganizations.toLocaleString() ?? "—"}
			/>
			<StatCard
				helper={
					metrics &&
					`${formatBytes(metrics.totalStorageLimitBytes)} allocated · ${metrics.committedFiles.toLocaleString()} files`
				}
				isLoading={!metrics}
				label="Storage used"
				utilization={storagePercent}
				value={metrics ? formatBytes(metrics.totalStorageUsedBytes) : "—"}
			/>
			<StatCard
				helper={
					metrics && (
						<span
							className={
								metrics.securityEvents24h > 0
									? "font-medium text-amber-700 dark:text-amber-400"
									: undefined
							}
						>
							{metrics.securityEvents24h.toLocaleString()} security{" "}
							{metrics.securityEvents24h === 1 ? "denial" : "denials"}
						</span>
					)
				}
				isLoading={!metrics}
				label="Audit events (24h)"
				value={metrics?.auditEvents24h.toLocaleString() ?? "—"}
			/>
		</StatSummary>
	);
}

function RecentEventsTable({
	events,
}: {
	events: AdminOverviewResponse["recentEvents"] | undefined;
}) {
	if (!events) {
		return (
			<div className="space-y-2 p-4">
				<Skeleton className="h-9 w-full" />
				<Skeleton className="h-9 w-full" />
				<Skeleton className="h-9 w-full" />
			</div>
		);
	}

	if (events.length === 0) {
		return (
			<p className="text-muted-foreground p-6 text-center text-sm">
				No recent audit events recorded yet.
			</p>
		);
	}

	return (
		<div className="overflow-x-auto">
			<Table>
				<TableHeader>
					<TableRow>
						<TableHead>Time</TableHead>
						<TableHead>Tenant</TableHead>
						<TableHead>Actor</TableHead>
						<TableHead>Action</TableHead>
						<TableHead>Status</TableHead>
					</TableRow>
				</TableHeader>
				<TableBody>
					{events.map((entry) => {
						const status = entry.details?.status;
						return (
							<TableRow key={entry.id}>
								<TableCell className="text-muted-foreground font-mono text-xs whitespace-nowrap">
									{formatDateTime(entry.createdAt)}
								</TableCell>
								<TableCell>
									<Badge
										className="text-[11px]"
										variant={entry.organizationId ? "outline" : "secondary"}
									>
										{entry.organizationName || entry.organizationId || "Global"}
									</Badge>
								</TableCell>
								<TableCell className="max-w-48 truncate text-xs">
									{entry.actorEmail ||
										entry.actorName ||
										entry.userId ||
										"System"}
								</TableCell>
								<TableCell>
									<Badge
										className="font-mono text-xs"
										variant={
											entry.action.startsWith("security.")
												? "destructive"
												: "secondary"
										}
									>
										{entry.action}
									</Badge>
								</TableCell>
								<TableCell>
									<Badge
										variant={
											typeof status === "number" && status >= 400
												? "destructive"
												: "outline"
										}
									>
										{status ?? "—"}
									</Badge>
								</TableCell>
							</TableRow>
						);
					})}
				</TableBody>
			</Table>
		</div>
	);
}

export default function AdminOverviewPage() {
	const overviewQuery = useAdminOverview();
	const { data, error, isError, isFetching } = overviewQuery;
	const showResults = !isError || Boolean(data);

	return (
		<SettingsPage
			description="Internal operator console scoped to platform administrators (user.role = admin). Tenant workspace owners and admins cannot access these routes."
			title="Platform Backoffice"
		>
			<section aria-label="Platform metrics" className="space-y-3">
				<div className="flex items-center justify-between gap-2">
					<h2 className="text-sm font-semibold">Live Platform Snapshot</h2>
					<Button
						disabled={isFetching}
						onClick={() => void overviewQuery.refetch()}
						size="sm"
						type="button"
						variant="outline"
					>
						<RefreshCw
							aria-hidden="true"
							className={`mr-1.5 size-3.5 ${isFetching ? "animate-spin" : ""}`}
						/>
						{isError ? "Try again" : "Refresh"}
					</Button>
				</div>

				{isError ? (
					<p className="text-destructive text-sm" role="alert">
						{error.message}
						{data
							? ` Showing the snapshot from ${formatDateTime(data.generatedAt)}.`
							: null}
					</p>
				) : null}
				{showResults ? <MetricsGrid metrics={data?.metrics} /> : null}
			</section>

			<section aria-label="Backoffice sections">
				<h2 className="sr-only">Backoffice sections</h2>
				<div className="grid grid-cols-1 gap-5 md:grid-cols-2">
					<DashboardTile
						badge="Support"
						description="Search accounts, enforce bans, manage platform admin roles, and revoke active sessions."
						href="/users"
						icon={Users}
						title="Users & Access"
					/>
					<DashboardTile
						badge="Tenants"
						description="Inspect customer workspaces, member rosters, pending invitations, and adjust per-organization S3 storage quotas."
						href="/organizations"
						icon={Building2}
						title="Organizations & Quotas"
					/>
					<DashboardTile
						badge="Billing"
						description="Manage self-serve multi-currency credit packs and monitor cross-tenant purchases, refunds, disputes, and shortfalls."
						href="/billing"
						icon={CreditCard}
						title="Billing & Credit Packs"
					/>
					<DashboardTile
						badge="ISO 27001"
						description="Inspect cross-tenant and global append-only audit logs, security denials, and export CSV/JSON evidence."
						href="/audit"
						icon={ScrollText}
						title="System Audit Logs"
					/>
					<DashboardTile
						badge="Ops"
						className="md:col-span-2"
						description="Verify PostgreSQL, Redis, and S3 health, monitor BullMQ queue depths, and trigger on-demand retention and storage cleanup sweeps."
						href="/system"
						icon={Activity}
						title="System & Queues"
					/>
				</div>
			</section>

			<SettingsSection>
				<SettingsSectionHeader
					action={
						<Button asChild size="sm" variant="outline">
							<Link href="/audit">
								View all logs
								<ArrowUpRight aria-hidden="true" className="ml-1 size-3.5" />
							</Link>
						</Button>
					}
					description="Latest 8 entries from the append-only platform audit trail."
					title="Recent Activity"
				/>

				{showResults ? <RecentEventsTable events={data?.recentEvents} /> : null}
			</SettingsSection>
		</SettingsPage>
	);
}
