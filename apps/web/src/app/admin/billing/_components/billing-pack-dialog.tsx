"use client";

import { getCurrencyMinorUnitDigits } from "@workspace/shared/currency";
import { Button } from "@workspace/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@workspace/ui/components/dialog";
import { Input } from "@workspace/ui/components/input";
import { Label } from "@workspace/ui/components/label";
import { Plus, Trash2 } from "lucide-react";
import { useId, useState } from "react";
import { toast } from "sonner";
import {
	type AdminBillingPack,
	type AdminBillingPackPriceInput,
	useCreateAdminBillingPack,
	useUpdateAdminBillingPack,
} from "@/lib/admin-hooks";

const PACK_SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u;
const CURRENCY_REGEX = /^[a-z]{3}$/u;
const PROVIDER_NAME_REGEX = /^[a-z0-9][a-z0-9_-]{1,31}$/u;
const PRICE_DECIMAL_REGEX = /^(?<whole>\d+)(?:\.(?<fraction>\d+))?$/u;
const MAX_PACK_CREDITS = 1_000_000;
const MAX_AMOUNT_MINOR = 1_000_000_000;
const MAX_PRICES_PER_PACK = 20;
const MAX_SORT_ORDER = 10_000;

interface PriceRowDraft {
	currency: string;
	key: string;
	price: string;
	providerPriceIds: string;
}

function formatProviderPriceIds(map: Record<string, string>): string {
	return Object.entries(map)
		.map(([provider, id]) => `${provider}=${id}`)
		.join(", ");
}

function buildInitialPriceRows(pack: AdminBillingPack | null): PriceRowDraft[] {
	if (!pack || pack.prices.length === 0) {
		return [
			{
				currency: "usd",
				key: "default-usd",
				price: "40.00",
				providerPriceIds: "",
			},
		];
	}
	return pack.prices.map((price) => {
		const digits = getCurrencyMinorUnitDigits(price.currency);
		return {
			currency: price.currency,
			key: price.id,
			price: (price.amountMinor / 10 ** digits).toFixed(digits),
			providerPriceIds: formatProviderPriceIds(price.providerPriceIds),
		};
	});
}

function parseMajorToMinor(raw: string, currency: string): number | null {
	const match = PRICE_DECIMAL_REGEX.exec(raw.trim());
	if (!match?.groups) {
		return null;
	}
	const digits = getCurrencyMinorUnitDigits(currency);
	const fraction = match.groups.fraction ?? "";
	if (fraction.length > digits) {
		return null;
	}
	const whole = Number.parseInt(match.groups.whole ?? "0", 10);
	const paddedFraction =
		digits > 0 ? Number.parseInt(fraction.padEnd(digits, "0"), 10) : 0;
	const minor = whole * 10 ** digits + paddedFraction;
	return Number.isSafeInteger(minor) && minor >= 1 && minor <= MAX_AMOUNT_MINOR
		? minor
		: null;
}

function parseProviderPriceIds(raw: string): {
	error?: string;
	value: Record<string, string>;
} {
	const trimmed = raw.trim();
	if (!trimmed) {
		return { value: {} };
	}
	const result: Record<string, string> = {};
	for (const segment of trimmed.split(",")) {
		const part = segment.trim();
		if (!part) {
			continue;
		}
		const eqIndex = part.indexOf("=");
		if (eqIndex <= 0) {
			return {
				error:
					"Provider price IDs must use provider=price_id format (e.g. stripe=price_123).",
				value: {},
			};
		}
		const provider = part.slice(0, eqIndex).trim().toLowerCase();
		const id = part.slice(eqIndex + 1).trim();
		if (
			!(PROVIDER_NAME_REGEX.test(provider) && id.length > 0 && id.length <= 128)
		) {
			return {
				error: `Invalid provider price mapping "${part}". Use provider=id (max 128 chars).`,
				value: {},
			};
		}
		result[provider] = id;
	}
	return { value: result };
}

function parsePriceRows(rows: readonly PriceRowDraft[]): {
	error?: string;
	prices: AdminBillingPackPriceInput[];
} {
	if (rows.length === 0) {
		return { error: "Add at least one currency price.", prices: [] };
	}
	const seen = new Set<string>();
	const prices: AdminBillingPackPriceInput[] = [];
	for (const row of rows) {
		const currency = row.currency.trim().toLowerCase();
		if (!CURRENCY_REGEX.test(currency)) {
			return {
				error:
					"Each price currency must be a 3-letter ISO code (e.g. usd, rub).",
				prices: [],
			};
		}
		if (seen.has(currency)) {
			return {
				error: `Duplicate currency "${currency.toUpperCase()}" in prices list.`,
				prices: [],
			};
		}
		seen.add(currency);

		const amountMinor = parseMajorToMinor(row.price, currency);
		if (amountMinor === null) {
			const digits = getCurrencyMinorUnitDigits(currency);
			const precisionHint =
				digits === 0 ? "whole numbers only" : `up to ${digits} decimal places`;
			return {
				error: `Invalid amount for ${currency.toUpperCase()} (${precisionHint}, must be > 0).`,
				prices: [],
			};
		}

		const providerIds = parseProviderPriceIds(row.providerPriceIds);
		if (providerIds.error) {
			return { error: providerIds.error, prices: [] };
		}

		prices.push({
			amountMinor,
			currency,
			providerPriceIds: providerIds.value,
		});
	}
	return { prices };
}

function parsePackFormData(
	data: FormData,
	priceRows: readonly PriceRowDraft[]
) {
	const slug = String(data.get("slug") ?? "")
		.trim()
		.toLowerCase();
	const name = String(data.get("name") ?? "").trim();
	const description = String(data.get("description") ?? "").trim();
	const credits = Number(data.get("credits"));
	const sortOrder = Number(data.get("sortOrder") ?? 0);
	const active = data.get("active") === "on";

	if (!(name && PACK_SLUG_REGEX.test(slug) && slug.length >= 2)) {
		return {
			error:
				"Name is required and slug must use lowercase letters, numbers, and hyphens (min 2 chars).",
		} as const;
	}
	if (!Number.isInteger(credits) || credits < 1 || credits > MAX_PACK_CREDITS) {
		return {
			error: `Credits must be a whole number between 1 and ${MAX_PACK_CREDITS.toLocaleString()}.`,
		} as const;
	}
	if (
		!Number.isInteger(sortOrder) ||
		sortOrder < 0 ||
		sortOrder > MAX_SORT_ORDER
	) {
		return {
			error: `Sort order must be a whole number between 0 and ${MAX_SORT_ORDER.toLocaleString()}.`,
		} as const;
	}

	const parsedPrices = parsePriceRows(priceRows);
	if (parsedPrices.error) {
		return { error: parsedPrices.error } as const;
	}

	return {
		payload: {
			active,
			credits,
			description,
			name,
			prices: parsedPrices.prices,
			slug,
			sortOrder,
		},
	} as const;
}

function BillingPackPrices({
	formId,
	priceRows,
	setPriceRows,
	updateRow,
}: {
	formId: string;
	priceRows: PriceRowDraft[];
	setPriceRows: React.Dispatch<React.SetStateAction<PriceRowDraft[]>>;
	updateRow: (
		key: string,
		field: keyof Omit<PriceRowDraft, "key">,
		value: string
	) => void;
}) {
	return (
		<div className="space-y-2 pt-1">
			<div className="flex items-center justify-between">
				<p className="text-sm leading-none font-medium">Currency Prices</p>
				<Button
					disabled={priceRows.length >= MAX_PRICES_PER_PACK}
					onClick={() =>
						setPriceRows((rows) =>
							rows.length >= MAX_PRICES_PER_PACK
								? rows
								: [
										...rows,
										{
											currency: "",
											key: crypto.randomUUID(),
											price: "",
											providerPriceIds: "",
										},
									]
						)
					}
					size="sm"
					type="button"
					variant="outline"
				>
					<Plus aria-hidden="true" className="mr-1 size-3.5" />
					Add currency
				</Button>
			</div>

			<div className="space-y-2">
				{priceRows.map((row, index) => (
					<div
						className="grid items-end gap-2 sm:grid-cols-[5.5rem_7rem_1fr_auto]"
						key={row.key}
					>
						<div className="space-y-1">
							<Label
								className="text-xs"
								htmlFor={`${formId}-currency-${row.key}`}
							>
								Currency
							</Label>
							<Input
								id={`${formId}-currency-${row.key}`}
								maxLength={3}
								minLength={3}
								onChange={(e) => updateRow(row.key, "currency", e.target.value)}
								placeholder="usd"
								required
								value={row.currency}
							/>
						</div>
						<div className="space-y-1">
							<Label
								className="text-xs"
								htmlFor={`${formId}-amount-${row.key}`}
							>
								Amount
							</Label>
							<Input
								id={`${formId}-amount-${row.key}`}
								inputMode="decimal"
								onChange={(e) => updateRow(row.key, "price", e.target.value)}
								placeholder="40.00"
								required
								value={row.price}
							/>
						</div>
						<div className="space-y-1">
							<Label
								className="text-xs"
								htmlFor={`${formId}-provider-ids-${row.key}`}
							>
								Provider price IDs (optional)
							</Label>
							<Input
								id={`${formId}-provider-ids-${row.key}`}
								onChange={(e) =>
									updateRow(row.key, "providerPriceIds", e.target.value)
								}
								placeholder="stripe=price_..."
								value={row.providerPriceIds}
							/>
						</div>
						<Button
							aria-label={`Remove price row ${index + 1}`}
							disabled={priceRows.length <= 1}
							onClick={() =>
								setPriceRows((rows) =>
									rows.filter((item) => item.key !== row.key)
								)
							}
							size="icon"
							type="button"
							variant="ghost"
						>
							<Trash2 aria-hidden="true" className="size-4" />
						</Button>
					</div>
				))}
			</div>
		</div>
	);
}

function BillingPackForm({
	onClose,
	pack,
}: {
	onClose: () => void;
	pack: AdminBillingPack | null;
}) {
	const formId = useId();
	const [formError, setFormError] = useState<string | null>(null);
	const [priceRows, setPriceRows] = useState<PriceRowDraft[]>(() =>
		buildInitialPriceRows(pack)
	);
	const createPack = useCreateAdminBillingPack();
	const updatePack = useUpdateAdminBillingPack();
	const isSaving = createPack.isPending || updatePack.isPending;
	const idleSubmitLabel = pack ? "Save changes" : "Create pack";
	const submitLabel = isSaving ? "Saving…" : idleSubmitLabel;

	const updateRow = (
		key: string,
		field: keyof Omit<PriceRowDraft, "key">,
		value: string
	) => {
		setPriceRows((rows) =>
			rows.map((row) => (row.key === key ? { ...row, [field]: value } : row))
		);
	};

	const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		const parsed = parsePackFormData(
			new FormData(event.currentTarget),
			priceRows
		);
		if (parsed.error || !parsed.payload) {
			setFormError(parsed.error ?? "Invalid credit pack form values.");
			return;
		}
		setFormError(null);
		const { payload } = parsed;

		try {
			if (pack) {
				await updatePack.mutateAsync({ ...payload, packId: pack.id });
				toast.success(`Updated credit pack "${payload.name}".`);
			} else {
				await createPack.mutateAsync(payload);
				toast.success(`Created credit pack "${payload.name}".`);
			}
			onClose();
		} catch (error) {
			setFormError(
				error instanceof Error ? error.message : "Failed to save credit pack"
			);
		}
	};

	return (
		<form className="space-y-3" onSubmit={(event) => void handleSubmit(event)}>
			<div className="grid gap-3 sm:grid-cols-2">
				<div className="space-y-1">
					<Label htmlFor={`${formId}-name`}>Name</Label>
					<Input
						defaultValue={pack?.name ?? ""}
						id={`${formId}-name`}
						maxLength={80}
						name="name"
						placeholder="Growth Pack"
						required
					/>
				</div>
				<div className="space-y-1">
					<Label htmlFor={`${formId}-slug`}>Slug</Label>
					<Input
						defaultValue={pack?.slug ?? ""}
						id={`${formId}-slug`}
						maxLength={64}
						name="slug"
						placeholder="growth-500"
						required
					/>
				</div>
			</div>

			<div className="space-y-1">
				<Label htmlFor={`${formId}-description`}>Description</Label>
				<Input
					defaultValue={pack?.description ?? ""}
					id={`${formId}-description`}
					maxLength={240}
					name="description"
					placeholder="Short summary shown on the billing page"
				/>
			</div>

			<div className="grid gap-3 sm:grid-cols-2">
				<div className="space-y-1">
					<Label htmlFor={`${formId}-credits`}>Credits</Label>
					<Input
						defaultValue={pack?.credits ?? 500}
						id={`${formId}-credits`}
						max={MAX_PACK_CREDITS}
						min={1}
						name="credits"
						required
						step={1}
						type="number"
					/>
				</div>
				<div className="space-y-1">
					<Label htmlFor={`${formId}-sort`}>Sort order</Label>
					<Input
						defaultValue={pack?.sortOrder ?? 0}
						id={`${formId}-sort`}
						max={MAX_SORT_ORDER}
						min={0}
						name="sortOrder"
						step={1}
						type="number"
					/>
				</div>
			</div>

			<BillingPackPrices
				formId={formId}
				priceRows={priceRows}
				setPriceRows={setPriceRows}
				updateRow={updateRow}
			/>

			<label className="flex items-center gap-2 pt-1 text-sm">
				<input
					defaultChecked={pack?.active ?? true}
					name="active"
					type="checkbox"
				/>
				<span>Active (available for self-serve purchase)</span>
			</label>

			{formError ? (
				<p className="text-destructive text-xs" role="alert">
					{formError}
				</p>
			) : null}

			<DialogFooter className="pt-2">
				<Button
					disabled={isSaving}
					onClick={onClose}
					type="button"
					variant="outline"
				>
					Cancel
				</Button>
				<Button disabled={isSaving} type="submit">
					{submitLabel}
				</Button>
			</DialogFooter>
		</form>
	);
}

export function BillingPackDialog({
	onOpenChange,
	open,
	pack,
}: {
	onOpenChange: (open: boolean) => void;
	open: boolean;
	pack: AdminBillingPack | null;
}) {
	return (
		<Dialog onOpenChange={onOpenChange} open={open}>
			<DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-xl">
				<DialogHeader>
					<DialogTitle>
						{pack ? "Edit Credit Pack" : "Create Credit Pack"}
					</DialogTitle>
					<DialogDescription>
						Add one or more currency prices (e.g. USD, RUB). Provider price IDs
						are optional (format: <code>stripe=price_...</code>).
					</DialogDescription>
				</DialogHeader>
				<BillingPackForm
					key={pack?.id ?? "new"}
					onClose={() => onOpenChange(false)}
					pack={pack}
				/>
			</DialogContent>
		</Dialog>
	);
}
