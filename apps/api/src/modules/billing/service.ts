import { type Database, db } from "@workspace/db";
import type { NotificationJobData } from "@workspace/shared/queues";
import { env } from "../../env";
import { type AuditLogWriter, persistAuditLog } from "../../lib/audit";
import { enqueueNotification } from "../notification/queue";
import { createCheckoutOperations } from "./checkout";
import type { BillingServiceContext } from "./helpers";
import {
	type BillingProvider,
	createBillingProviderRegistry,
} from "./provider";
import { createBillingProvidersFromEnv } from "./providers";
import { createOrderAndPackOperations } from "./queries";
import { createOrderSettlement } from "./settlement";
import { createWebhookAndSyncOperations } from "./webhooks";

export {
	resolveTargetRefundedCredits,
	selectCheckoutPriceAndProvider,
} from "./helpers";

interface BillingServiceDeps {
	appOrigin?: string;
	database?: Database;
	notify?: (data: NotificationJobData) => Promise<unknown>;
	providers?: readonly BillingProvider[];
	writeAuditLog?: AuditLogWriter;
}

export function createBillingService(deps: BillingServiceDeps = {}) {
	const appOrigin = deps.appOrigin ?? env.BILLING_APP_ORIGIN;
	const providers =
		deps.providers ?? createBillingProvidersFromEnv({ appOrigin });
	const ctx: BillingServiceContext = {
		appOrigin,
		catalogProviders: providers.map((provider) => ({
			checkoutHosts: [...provider.allowedCheckoutHosts],
			isMock: Boolean(provider.isMock),
			label: provider.label,
			name: provider.name,
			supportedCurrencies:
				provider.supportedCurrencies === "*"
					? ("*" as const)
					: [...provider.supportedCurrencies],
		})),
		database: deps.database ?? db,
		hasMockProvider: providers.some((provider) => provider.isMock),
		notify: deps.notify ?? enqueueNotification,
		providers,
		registry: createBillingProviderRegistry(providers),
		writeAuditLog: deps.writeAuditLog ?? persistAuditLog,
	};

	const settlement = createOrderSettlement(ctx);
	const checkout = createCheckoutOperations(ctx, settlement);
	const webhooks = createWebhookAndSyncOperations(ctx, settlement);
	const queries = createOrderAndPackOperations(ctx);

	return {
		applyRefundOrDispute: settlement.applyRefundOrDispute,
		createAdminPack: queries.createAdminPack,
		createCheckout: checkout.createCheckout,
		fulfillOrder: settlement.fulfillOrder,
		getCatalog: checkout.getCatalog,
		getOrganizationOrder: queries.getOrganizationOrder,
		handleProviderWebhook: webhooks.handleProviderWebhook,
		listAdminOrders: queries.listAdminOrders,
		listAdminPacks: queries.listAdminPacks,
		listOrganizationOrders: queries.listOrganizationOrders,
		runMockOrderAction: webhooks.runMockOrderAction,
		syncOrganizationOrder: webhooks.syncOrganizationOrder,
		updateAdminPack: queries.updateAdminPack,
	};
}

export const billingService = createBillingService();
