"use client";

import { Button } from "@workspace/ui/components/button";
import { Input } from "@workspace/ui/components/input";
import { Label } from "@workspace/ui/components/label";
import {
	SettingsSection,
	SettingsSectionContent,
	SettingsSectionHeader,
} from "@workspace/ui/components/settings-shell";
import { Skeleton } from "@workspace/ui/components/skeleton";
import { ApiError } from "@workspace/web-core/api-client";
import { useFormatter, useTranslations } from "next-intl";
import { type FormEvent, useState } from "react";
import { toast } from "sonner";
import {
	useUpdateWalletLimits,
	useWorkspaceAiUsage,
	type WorkspaceAiUsage,
} from "@/lib/organization-hooks";

function parseNullableLimit(raw: string): number | null | "invalid" {
	const trimmed = raw.trim();
	if (!trimmed) {
		return null;
	}
	const parsed = Number(trimmed);
	if (!Number.isInteger(parsed) || parsed < 0 || parsed > 1_000_000) {
		return "invalid";
	}
	return parsed;
}

function UsageBreakdownTable({
	byModel,
}: {
	byModel: WorkspaceAiUsage["byModel"];
}) {
	const t = useTranslations("WorkspaceSettings.billing.usage");
	const format = useFormatter();

	if (byModel.length === 0) {
		return <p className="text-muted-foreground text-sm">{t("empty")}</p>;
	}

	return (
		<div className="border-border/70 overflow-x-auto rounded-lg border">
			<table className="w-full text-sm">
				<thead className="bg-muted/40 text-muted-foreground text-xs">
					<tr>
						<th className="px-3 py-2 text-start font-medium">
							{t("columns.model")}
						</th>
						<th className="px-3 py-2 text-end font-medium">
							{t("columns.requests")}
						</th>
						<th className="px-3 py-2 text-end font-medium">
							{t("columns.tokens")}
						</th>
						<th className="px-3 py-2 text-end font-medium">
							{t("columns.credits")}
						</th>
					</tr>
				</thead>
				<tbody className="divide-border/60 divide-y">
					{byModel.map((row) => (
						<tr key={row.model}>
							<td className="px-3 py-2 font-mono text-xs">{row.model}</td>
							<td className="px-3 py-2 text-end tabular-nums">
								{format.number(row.requests)}
							</td>
							<td className="px-3 py-2 text-end tabular-nums">
								{format.number(row.totalTokens)}
							</td>
							<td className="px-3 py-2 text-end tabular-nums">
								{format.number(row.credits)}
							</td>
						</tr>
					))}
				</tbody>
			</table>
		</div>
	);
}

function SpendLimitsForm({
	activeOrgId,
	canManageBilling,
	limits,
}: {
	activeOrgId: string | undefined;
	canManageBilling: boolean;
	limits: WorkspaceAiUsage["limits"];
}) {
	const t = useTranslations("WorkspaceSettings.billing.usage");
	const format = useFormatter();
	const updateLimits = useUpdateWalletLimits(activeOrgId);
	const [monthlyLimit, setMonthlyLimit] = useState(
		limits.monthlySpendLimit === null ? "" : String(limits.monthlySpendLimit)
	);
	const [lowBalance, setLowBalance] = useState(
		limits.lowBalanceThreshold === null
			? ""
			: String(limits.lowBalanceThreshold)
	);

	const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		const parsedMonthly = parseNullableLimit(monthlyLimit);
		const parsedLow = parseNullableLimit(lowBalance);
		if (parsedMonthly === "invalid" || parsedLow === "invalid") {
			toast.error(t("invalidLimit"));
			return;
		}
		try {
			await updateLimits.mutateAsync({
				lowBalanceThreshold: parsedLow,
				monthlySpendLimit: parsedMonthly,
			});
			toast.success(t("limitsSaved"));
		} catch (error) {
			toast.error(
				error instanceof ApiError ? error.message : t("limitsSaveFailed")
			);
		}
	};

	const spentRatio =
		limits.monthlySpendLimit && limits.monthlySpendLimit > 0
			? Math.min(100, (limits.monthlySpent / limits.monthlySpendLimit) * 100)
			: null;

	return (
		<form className="space-y-4" onSubmit={handleSubmit}>
			<div className="flex flex-wrap items-center justify-between gap-2 text-sm">
				<span className="text-muted-foreground">{t("monthlySpendLabel")}</span>
				<span className="font-medium tabular-nums">
					{limits.monthlySpendLimit === null
						? t("monthlySpendUnlimited", {
								spent: format.number(limits.monthlySpent),
							})
						: t("monthlySpendWithCap", {
								limit: format.number(limits.monthlySpendLimit),
								spent: format.number(limits.monthlySpent),
							})}
				</span>
			</div>
			{spentRatio === null ? null : (
				<div
					aria-label={t("monthlySpendLabel")}
					aria-valuemax={100}
					aria-valuemin={0}
					aria-valuenow={Math.round(spentRatio)}
					className="bg-muted h-2 w-full overflow-hidden rounded-full"
					role="progressbar"
				>
					<div
						className="bg-primary h-full transition-all"
						style={{ width: `${spentRatio}%` }}
					/>
				</div>
			)}
			<div className="grid gap-4 sm:grid-cols-2">
				<div className="space-y-1.5">
					<Label htmlFor="monthly-spend-limit">{t("monthlyLimitLabel")}</Label>
					<Input
						disabled={!canManageBilling || updateLimits.isPending}
						id="monthly-spend-limit"
						inputMode="numeric"
						min={0}
						onChange={(event) => setMonthlyLimit(event.target.value)}
						placeholder={t("unlimitedPlaceholder")}
						type="number"
						value={monthlyLimit}
					/>
				</div>
				<div className="space-y-1.5">
					<Label htmlFor="low-balance-threshold">{t("lowBalanceLabel")}</Label>
					<Input
						disabled={!canManageBilling || updateLimits.isPending}
						id="low-balance-threshold"
						inputMode="numeric"
						min={0}
						onChange={(event) => setLowBalance(event.target.value)}
						placeholder={t("disabledPlaceholder")}
						type="number"
						value={lowBalance}
					/>
				</div>
			</div>
			{canManageBilling ? (
				<div className="flex justify-end">
					<Button disabled={updateLimits.isPending} size="sm" type="submit">
						{updateLimits.isPending ? t("savingLimits") : t("saveLimits")}
					</Button>
				</div>
			) : null}
		</form>
	);
}

export function AiUsageSpendSection({
	activeOrgId,
	canManageBilling,
	enabled,
}: {
	activeOrgId: string | undefined;
	canManageBilling: boolean;
	enabled: boolean;
}) {
	const t = useTranslations("WorkspaceSettings.billing.usage");
	const format = useFormatter();
	const usageQuery = useWorkspaceAiUsage({ activeOrgId, days: 30, enabled });

	let content = (
		<p className="text-muted-foreground text-sm">{t("loadFailed")}</p>
	);
	if (usageQuery.isLoading) {
		content = <Skeleton className="h-36 w-full rounded-lg" />;
	} else if (usageQuery.data) {
		const { byModel, limits, totals } = usageQuery.data;
		const stats = [
			{ key: "requests", label: t("stats.requests"), value: totals.requests },
			{ key: "tokens", label: t("stats.tokens"), value: totals.totalTokens },
			{ key: "credits", label: t("stats.credits"), value: totals.credits },
		];
		content = (
			<>
				<div className="grid gap-3 sm:grid-cols-3">
					{stats.map((stat) => (
						<div
							className="border-border/70 rounded-lg border p-3"
							key={stat.key}
						>
							<p className="text-muted-foreground text-xs">{stat.label}</p>
							<p className="mt-1 text-lg font-semibold tabular-nums">
								{format.number(stat.value)}
							</p>
						</div>
					))}
				</div>
				<SpendLimitsForm
					activeOrgId={activeOrgId}
					canManageBilling={canManageBilling}
					key={`${limits.monthlySpendLimit ?? "none"}:${limits.lowBalanceThreshold ?? "none"}`}
					limits={limits}
				/>
				<UsageBreakdownTable byModel={byModel} />
			</>
		);
	}

	return (
		<SettingsSection>
			<SettingsSectionHeader
				description={t("description")}
				title={t("title")}
			/>
			<SettingsSectionContent className="space-y-6">
				{content}
			</SettingsSectionContent>
		</SettingsSection>
	);
}
