import { env } from "../../../env";
import type { BillingProvider } from "../provider";
import { createMockBillingProvider } from "./mock";
import { createStripeBillingProvider } from "./stripe";

/**
 * Builds the active billing provider list from API environment variables.
 * To add a new payment gateway (e.g. YooKassa for RUB):
 * 1. Create `providers/<name>.ts` implementing `BillingProvider`.
 * 2. Add `<name>` to `KNOWN_BILLING_PROVIDERS` in `apps/api/src/env.ts`.
 * 3. Register its factory branch below.
 */
export function createBillingProvidersFromEnv(options?: {
	appOrigin?: string;
	enabledProviders?: readonly string[];
}): BillingProvider[] {
	const appOrigin = options?.appOrigin ?? env.BILLING_APP_ORIGIN;
	const enabled = options?.enabledProviders ?? env.BILLING_ENABLED_PROVIDERS;
	const providers: BillingProvider[] = [];

	for (const name of enabled) {
		if (
			name === "stripe" &&
			env.STRIPE_SECRET_KEY &&
			env.STRIPE_WEBHOOK_SECRET
		) {
			providers.push(
				createStripeBillingProvider({
					secretKey: env.STRIPE_SECRET_KEY,
					supportedCurrencies: env.BILLING_STRIPE_CURRENCIES_LIST,
					webhookSecret: env.STRIPE_WEBHOOK_SECRET,
				})
			);
		} else if (name === "mock" && env.NODE_ENV !== "production") {
			providers.push(createMockBillingProvider(appOrigin));
		}
	}

	return providers;
}

export { createMockBillingProvider } from "./mock";
export {
	computeStripeSignatureHeader,
	createStripeBillingProvider,
	verifyStripeWebhookSignature,
} from "./stripe";
