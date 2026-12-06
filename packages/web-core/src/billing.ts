export type BillingOrderStatus =
	| "canceled"
	| "disputed"
	| "paid"
	| "partially_refunded"
	| "pending"
	| "refunded";

export const BILLING_ORDER_STATUS_META: Record<
	BillingOrderStatus,
	{
		label: string;
		variant: "destructive" | "outline" | "secondary" | "success" | "warning";
	}
> = {
	canceled: { label: "Canceled", variant: "outline" },
	disputed: { label: "Disputed", variant: "destructive" },
	paid: { label: "Paid", variant: "success" },
	partially_refunded: { label: "Partially refunded", variant: "warning" },
	pending: { label: "Pending", variant: "secondary" },
	refunded: { label: "Refunded", variant: "warning" },
};
