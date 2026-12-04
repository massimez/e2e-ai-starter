import type { BillingProvider } from "../provider";

/**
 * Dev/test-only mock billing provider. Supports any currency configured on packs
 * (`supportedCurrencies: "*"`) so local testing works for USD, EUR, RUB, etc.
 */
export function createMockBillingProvider(appOrigin: string): BillingProvider {
	return {
		allowedCheckoutHosts: [],
		createCheckoutSession(input) {
			const providerSessionId = `mock_cs_${input.orderId}`;
			const checkoutUrl = `${appOrigin}/settings/workspace/billing/mock-checkout?orderId=${encodeURIComponent(input.orderId)}`;
			return Promise.resolve({ checkoutUrl, providerSessionId });
		},
		isMock: true,
		label: "Mock Checkout (Dev)",
		name: "mock",
		supportedCurrencies: "*",
		supportsAsyncFulfillment: false,
		verifyWebhook() {
			throw new Error(
				"Mock billing provider does not accept external webhooks"
			);
		},
	};
}
