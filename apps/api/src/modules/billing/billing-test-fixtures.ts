import { ValidationError } from "../../lib/errors";
import type { BillingProvider } from "./provider";

export function createSampleRubProvider(): BillingProvider {
	return {
		allowedCheckoutHosts: ["pay.rub-gateway.example"],
		createCheckoutSession(input) {
			return Promise.resolve({
				checkoutUrl: `https://pay.rub-gateway.example/checkout/${input.orderId}`,
				providerSessionId: `rub_cs_${input.orderId}`,
			});
		},
		label: "Ruble Gateway (RUB)",
		name: "yookassa",
		supportedCurrencies: ["rub"],
		supportsAsyncFulfillment: true,
		verifyWebhook({ headers, rawBody }) {
			if (headers.get("signature") !== "valid_rub_sig") {
				throw new ValidationError("Invalid RUB gateway signature");
			}
			const parsed = JSON.parse(rawBody) as {
				amountMinor: number;
				eventId: string;
				orderId: string;
				sessionId: string;
			};
			return {
				amountTotalMinor: parsed.amountMinor,
				currency: "rub",
				orderId: parsed.orderId,
				providerEventId: parsed.eventId,
				providerSessionId: parsed.sessionId,
				type: "checkout.completed",
			};
		},
	};
}
