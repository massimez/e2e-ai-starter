"use client";

import { formatBytes } from "@workspace/shared/storage";
import { Button } from "@workspace/ui/components/button";
import { Input } from "@workspace/ui/components/input";
import { Label } from "@workspace/ui/components/label";
import { Skeleton } from "@workspace/ui/components/skeleton";
import { formatDateTime } from "@workspace/web-core/format";
import { Coins, HardDrive } from "lucide-react";
import { type FormEvent, useId, useState } from "react";
import { toast } from "sonner";
import { runAdminAction } from "@/app/(backoffice)/_components/admin-table-frame";
import {
	type AdminPlatformSettingsResponse,
	useAdminPlatformSettings,
	useUpdateAdminPlatformSettings,
} from "@/lib/admin-hooks";

const MB = 1024 * 1024;
const GB = 1024 * MB;

const STORAGE_PRESETS = [
	{ bytes: 1 * GB, label: "1 GB" },
	{ bytes: 5 * GB, label: "5 GB" },
	{ bytes: 10 * GB, label: "10 GB" },
	{ bytes: 50 * GB, label: "50 GB" },
] as const;

interface SettingsFormState {
	briefCost: string;
	cooldownHours: string;
	lowBalance: string;
	monthlyLimit: string;
	storageMb: string;
}

function parseNullableInt(raw: string, max: number): number | null | "invalid" {
	const trimmed = raw.trim();
	if (!trimmed) {
		return null;
	}
	const value = Number(trimmed);
	return Number.isInteger(value) && value >= 0 && value <= max
		? value
		: "invalid";
}

function parseRequiredInt(
	raw: string,
	min: number,
	max: number
): number | "invalid" {
	const value = Number(raw.trim());
	return Number.isInteger(value) && value >= min && value <= max
		? value
		: "invalid";
}

function parseSettingsPayload(state: SettingsFormState) {
	const workspaceBriefCreditCost = parseRequiredInt(
		state.briefCost,
		1,
		100_000
	);
	const defaultMonthlySpendLimit = parseNullableInt(
		state.monthlyLimit,
		1_000_000
	);
	const defaultLowBalanceThreshold = parseNullableInt(
		state.lowBalance,
		1_000_000
	);
	const lowBalanceCooldownHours = parseRequiredInt(state.cooldownHours, 1, 720);
	const storageMb = parseRequiredInt(state.storageMb, 10, 10 * 1024 * 1024);

	if (
		workspaceBriefCreditCost === "invalid" ||
		defaultMonthlySpendLimit === "invalid" ||
		defaultLowBalanceThreshold === "invalid" ||
		lowBalanceCooldownHours === "invalid" ||
		storageMb === "invalid"
	) {
		return null;
	}

	return {
		defaultLowBalanceThreshold,
		defaultMonthlySpendLimit,
		defaultStorageLimitBytes: storageMb * MB,
		lowBalanceCooldownHours,
		workspaceBriefCreditCost,
	};
}

function AiPricingSection({
	formId,
	onChange,
	state,
}: {
	formId: string;
	onChange: (patch: Partial<SettingsFormState>) => void;
	state: SettingsFormState;
}) {
	return (
		<section className="border-border space-y-4 rounded-lg border p-5">
			<div className="flex items-center gap-2">
				<Coins aria-hidden="true" className="text-muted-foreground size-4" />
				<h2 className="font-medium">AI Pricing &amp; Spend Defaults</h2>
			</div>
			<p className="text-muted-foreground text-xs">
				Applied to all workspaces unless overridden on an individual
				organization.
			</p>
			<div className="grid gap-4 sm:grid-cols-2">
				<div className="space-y-1.5">
					<Label htmlFor={`${formId}-brief-cost`}>
						Workspace Brief cost (credits)
					</Label>
					<Input
						id={`${formId}-brief-cost`}
						min={1}
						onChange={(e) => onChange({ briefCost: e.target.value })}
						required
						type="number"
						value={state.briefCost}
					/>
				</div>
				<div className="space-y-1.5">
					<Label htmlFor={`${formId}-cooldown`}>
						Low-balance alert cooldown (hours)
					</Label>
					<Input
						id={`${formId}-cooldown`}
						max={720}
						min={1}
						onChange={(e) => onChange({ cooldownHours: e.target.value })}
						required
						type="number"
						value={state.cooldownHours}
					/>
				</div>
				<div className="space-y-1.5">
					<Label htmlFor={`${formId}-monthly`}>
						Default monthly spend limit (credits)
					</Label>
					<Input
						id={`${formId}-monthly`}
						min={0}
						onChange={(e) => onChange({ monthlyLimit: e.target.value })}
						placeholder="Unlimited"
						type="number"
						value={state.monthlyLimit}
					/>
				</div>
				<div className="space-y-1.5">
					<Label htmlFor={`${formId}-low-balance`}>
						Default low-balance threshold (credits)
					</Label>
					<Input
						id={`${formId}-low-balance`}
						min={0}
						onChange={(e) => onChange({ lowBalance: e.target.value })}
						placeholder="Alerts disabled"
						type="number"
						value={state.lowBalance}
					/>
				</div>
			</div>
		</section>
	);
}

function StorageQuotaSection({
	formId,
	onChange,
	storageMb,
}: {
	formId: string;
	onChange: (patch: Partial<SettingsFormState>) => void;
	storageMb: string;
}) {
	return (
		<section className="border-border space-y-4 rounded-lg border p-5">
			<div className="flex items-center justify-between gap-2">
				<div className="flex items-center gap-2">
					<HardDrive
						aria-hidden="true"
						className="text-muted-foreground size-4"
					/>
					<h2 className="font-medium">Default Storage Quota</h2>
				</div>
				<span className="text-muted-foreground font-mono text-xs">
					{formatBytes(Math.max(0, Number(storageMb) || 0) * MB)}
				</span>
			</div>
			<p className="text-muted-foreground text-xs">
				Fallback quota for organizations without a custom storage limit.
			</p>
			<div className="flex flex-wrap gap-1.5">
				{STORAGE_PRESETS.map((preset) => (
					<Button
						key={preset.label}
						onClick={() => onChange({ storageMb: String(preset.bytes / MB) })}
						size="sm"
						type="button"
						variant="outline"
					>
						{preset.label}
					</Button>
				))}
			</div>
			<div className="max-w-xs space-y-1.5">
				<Label htmlFor={`${formId}-storage-mb`}>
					Default workspace quota (MB)
				</Label>
				<Input
					id={`${formId}-storage-mb`}
					min={10}
					onChange={(e) => onChange({ storageMb: e.target.value })}
					required
					type="number"
					value={storageMb}
				/>
			</div>
		</section>
	);
}

function PlatformSettingsForm({
	settings,
}: {
	settings: AdminPlatformSettingsResponse;
}) {
	const formId = useId();
	const updateSettings = useUpdateAdminPlatformSettings();
	const [state, setState] = useState<SettingsFormState>({
		briefCost: String(settings.workspaceBriefCreditCost),
		cooldownHours: String(settings.lowBalanceCooldownHours),
		lowBalance:
			settings.defaultLowBalanceThreshold === null
				? ""
				: String(settings.defaultLowBalanceThreshold),
		monthlyLimit:
			settings.defaultMonthlySpendLimit === null
				? ""
				: String(settings.defaultMonthlySpendLimit),
		storageMb: String(Math.round(settings.defaultStorageLimitBytes / MB)),
	});

	const handleChange = (patch: Partial<SettingsFormState>) => {
		setState((prev) => ({ ...prev, ...patch }));
	};

	const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		const payload = parseSettingsPayload(state);
		if (!payload) {
			toast.error("Please enter valid whole numbers within allowed ranges.");
			return;
		}
		await runAdminAction(() => updateSettings.mutateAsync(payload), {
			errorFallback: "Failed to save global settings",
			successMessage: "Global platform settings saved.",
		});
	};

	return (
		<form className="space-y-6" onSubmit={(event) => void handleSubmit(event)}>
			<fieldset className="space-y-6" disabled={updateSettings.isPending}>
				<AiPricingSection
					formId={formId}
					onChange={handleChange}
					state={state}
				/>
				<StorageQuotaSection
					formId={formId}
					onChange={handleChange}
					storageMb={state.storageMb}
				/>
			</fieldset>
			<div className="flex flex-wrap items-center justify-between gap-3">
				<p className="text-muted-foreground text-xs">
					{settings.updatedAt
						? `Last updated ${formatDateTime(settings.updatedAt)}`
						: "Using default values (not yet customized)."}
				</p>
				<Button disabled={updateSettings.isPending} type="submit">
					{updateSettings.isPending ? "Saving…" : "Save settings"}
				</Button>
			</div>
		</form>
	);
}

export default function AdminSettingsPage() {
	const settingsQuery = useAdminPlatformSettings();

	let body = (
		<p className="text-destructive text-sm" role="alert">
			Failed to load global settings.
		</p>
	);
	if (settingsQuery.isLoading) {
		body = (
			<div className="space-y-4">
				<Skeleton className="h-44 w-full rounded-lg" />
				<Skeleton className="h-32 w-full rounded-lg" />
			</div>
		);
	} else if (settingsQuery.data) {
		body = (
			<PlatformSettingsForm
				key={settingsQuery.data.updatedAt ?? "default"}
				settings={settingsQuery.data}
			/>
		);
	}

	return (
		<div className="space-y-6">
			<div>
				<h1 className="text-2xl font-semibold tracking-tight">
					Global Settings
				</h1>
				<p className="text-muted-foreground text-sm">
					Configure platform-wide AI pricing, spend defaults, and default
					workspace storage quotas.
				</p>
			</div>
			{body}
		</div>
	);
}
