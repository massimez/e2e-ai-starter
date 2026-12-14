"use client";

import { Button } from "@workspace/ui/components/button";
import { Input } from "@workspace/ui/components/input";
import { Label } from "@workspace/ui/components/label";
import { Skeleton } from "@workspace/ui/components/skeleton";
import { type FormEvent, useId, useState } from "react";
import { toast } from "sonner";
import { runAdminAction } from "@/app/(backoffice)/_components/admin-table-frame";
import {
	useAdminOrganizationAiUsage,
	useUpdateAdminWalletLimits,
} from "@/lib/admin-hooks";

const MAX_LIMIT = 1_000_000;

function parseNullableLimit(raw: string): number | null | "invalid" {
	const trimmed = raw.trim();
	if (!trimmed) {
		return null;
	}
	const parsed = Number(trimmed);
	if (!Number.isInteger(parsed) || parsed < 0 || parsed > MAX_LIMIT) {
		return "invalid";
	}
	return parsed;
}

function LimitsEditor({
	limits,
	organizationId,
}: {
	limits: {
		lowBalanceThreshold: number | null;
		monthlySpendLimit: number | null;
		monthlySpent: number;
	};
	organizationId: string;
}) {
	const formId = useId();
	const updateLimits = useUpdateAdminWalletLimits(organizationId);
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
			toast.error(
				`Limits must be whole numbers between 0 and ${MAX_LIMIT.toLocaleString()}.`
			);
			return;
		}
		await runAdminAction(
			() =>
				updateLimits.mutateAsync({
					lowBalanceThreshold: parsedLow,
					monthlySpendLimit: parsedMonthly,
				}),
			{
				errorFallback: "Failed to update workspace spend limits",
				successMessage: "Workspace spend limits updated.",
			}
		);
	};

	return (
		<form className="space-y-3" onSubmit={(event) => void handleSubmit(event)}>
			<div className="flex items-center justify-between text-xs">
				<span className="text-muted-foreground">Current month spend</span>
				<span className="font-mono">
					{limits.monthlySpendLimit === null
						? `${limits.monthlySpent.toLocaleString()} credits (unlimited)`
						: `${limits.monthlySpent.toLocaleString()} / ${limits.monthlySpendLimit.toLocaleString()} credits`}
				</span>
			</div>
			<fieldset
				className="grid gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
				disabled={updateLimits.isPending}
			>
				<div className="space-y-1">
					<Label htmlFor={`${formId}-monthly`}>Monthly limit</Label>
					<Input
						id={`${formId}-monthly`}
						inputMode="numeric"
						min={0}
						onChange={(event) => setMonthlyLimit(event.target.value)}
						placeholder="Unlimited"
						type="number"
						value={monthlyLimit}
					/>
				</div>
				<div className="space-y-1">
					<Label htmlFor={`${formId}-low`}>Low-balance alert</Label>
					<Input
						id={`${formId}-low`}
						inputMode="numeric"
						min={0}
						onChange={(event) => setLowBalance(event.target.value)}
						placeholder="Disabled"
						type="number"
						value={lowBalance}
					/>
				</div>
				<Button size="sm" type="submit">
					{updateLimits.isPending ? "Saving…" : "Save limits"}
				</Button>
			</fieldset>
		</form>
	);
}

export function WalletUsageLimits({
	organizationId,
}: {
	organizationId: string;
}) {
	const usageQuery = useAdminOrganizationAiUsage(organizationId, 30);

	if (usageQuery.isLoading) {
		return <Skeleton className="h-32 w-full rounded-lg" />;
	}

	const { data } = usageQuery;
	if (!data) {
		return null;
	}

	return (
		<div className="border-border space-y-3 rounded-lg border p-4">
			<div className="flex items-center justify-between gap-2">
				<h3 className="font-medium">AI usage &amp; spend limits (30d)</h3>
				<span className="text-muted-foreground font-mono text-xs">
					{data.totals.requests.toLocaleString()} req ·{" "}
					{data.totals.totalTokens.toLocaleString()} tok ·{" "}
					{data.totals.credits.toLocaleString()} cr
				</span>
			</div>

			<LimitsEditor
				key={`${data.limits.monthlySpendLimit ?? "none"}:${data.limits.lowBalanceThreshold ?? "none"}`}
				limits={data.limits}
				organizationId={organizationId}
			/>

			{data.byModel.length > 0 ? (
				<div className="border-border overflow-x-auto rounded-md border">
					<table className="w-full text-xs">
						<thead className="bg-muted/40 text-muted-foreground">
							<tr>
								<th className="px-2.5 py-1.5 text-left font-medium">Model</th>
								<th className="px-2.5 py-1.5 text-right font-medium">Req</th>
								<th className="px-2.5 py-1.5 text-right font-medium">Tokens</th>
								<th className="px-2.5 py-1.5 text-right font-medium">
									Credits
								</th>
							</tr>
						</thead>
						<tbody className="divide-border divide-y">
							{data.byModel.map((row) => (
								<tr key={row.model}>
									<td className="px-2.5 py-1.5 font-mono">{row.model}</td>
									<td className="px-2.5 py-1.5 text-right tabular-nums">
										{row.requests.toLocaleString()}
									</td>
									<td className="px-2.5 py-1.5 text-right tabular-nums">
										{row.totalTokens.toLocaleString()}
									</td>
									<td className="px-2.5 py-1.5 text-right tabular-nums">
										{row.credits.toLocaleString()}
									</td>
								</tr>
							))}
						</tbody>
					</table>
				</div>
			) : null}
		</div>
	);
}
