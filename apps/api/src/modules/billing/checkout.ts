import {
	type BillingOrderRow,
	type BillingPackPriceRow,
	type BillingPackRow,
	type BillingProviderName,
	billingOrder,
	billingPack,
	billingPackPrice,
	organization,
	workspaceWallet,
} from "@workspace/db/schema";
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { AppError, ConflictError, NotFoundError } from "../../lib/errors";
import { MAX_WALLET_BALANCE } from "../wallet/service";
import {
	type BillingServiceContext,
	isPaidSessionSnapshot,
	selectCheckoutPriceAndProvider,
	validateProviderCheckoutUrl,
} from "./helpers";
import { type BillingProvider, providerSupportsCurrency } from "./provider";
import type { OrderSettlement } from "./settlement";

async function findOrCreatePendingOrder(
	ctx: BillingServiceContext,
	params: {
		actorId: string;
		operationId: string;
		orgRow: { id: string; name: string };
		pack: BillingPackRow;
		price: BillingPackPriceRow;
		providerName: BillingProviderName;
	}
): Promise<BillingOrderRow> {
	const { database } = ctx;
	const [inserted] = await database
		.insert(billingOrder)
		.values({
			actorId: params.actorId,
			amountMinor: params.price.amountMinor,
			credits: params.pack.credits,
			currency: params.price.currency,
			operationId: params.operationId,
			organizationId: params.orgRow.id,
			organizationNameSnapshot: params.orgRow.name,
			packId: params.pack.id,
			packName: params.pack.name,
			packSlug: params.pack.slug,
			provider: params.providerName,
			status: "pending",
		})
		.onConflictDoNothing()
		.returning();
	if (inserted) {
		return inserted;
	}

	const [existing] = await database
		.select()
		.from(billingOrder)
		.where(
			and(
				eq(billingOrder.organizationId, params.orgRow.id),
				eq(billingOrder.operationId, params.operationId)
			)
		)
		.limit(1);
	if (!existing) {
		throw new AppError("Failed to create billing order", 500);
	}
	if (
		existing.packId !== params.pack.id ||
		existing.currency !== params.price.currency ||
		existing.amountMinor !== params.price.amountMinor ||
		existing.credits !== params.pack.credits
	) {
		throw new ConflictError(
			"This idempotency key was already used for a different credit pack, price, or currency"
		);
	}
	if (existing.provider !== params.providerName) {
		throw new ConflictError(
			"This checkout request belongs to a different billing provider"
		);
	}
	if (existing.status !== "pending") {
		throw new ConflictError(
			"This checkout request was already completed or canceled"
		);
	}
	return existing;
}

async function tryReuseExistingSession(
	settlement: OrderSettlement,
	activeProvider: BillingProvider,
	order: BillingOrderRow
): Promise<string | null> {
	if (!(order.providerSessionId && activeProvider.retrieveCheckoutSession)) {
		return null;
	}
	const existingSession = await activeProvider.retrieveCheckoutSession(
		order.providerSessionId
	);
	if (existingSession.status === "open" && existingSession.checkoutUrl) {
		return validateProviderCheckoutUrl(
			activeProvider,
			existingSession.checkoutUrl
		);
	}
	if (
		existingSession.status === "complete" ||
		existingSession.status === "paid"
	) {
		if (isPaidSessionSnapshot(existingSession)) {
			await settlement.reconcilePendingOrderFromSession({
				activeProvider,
				order,
				session: existingSession,
			});
		}
		throw new ConflictError("This checkout request was already completed");
	}
	if (existingSession.status === "expired") {
		await settlement.reconcilePendingOrderFromSession({
			activeProvider,
			order,
			session: existingSession,
		});
		throw new ConflictError(
			"This checkout session expired. Please start a new checkout."
		);
	}
	return null;
}

async function claimOrderProviderSession(
	ctx: BillingServiceContext,
	settlement: OrderSettlement,
	order: BillingOrderRow,
	activeProvider: BillingProvider,
	providerSessionId: string,
	fallbackCheckoutUrl: string
): Promise<string> {
	const { database } = ctx;
	if (order.providerSessionId === providerSessionId) {
		return fallbackCheckoutUrl;
	}
	const [claimed] = await database
		.update(billingOrder)
		.set({ providerSessionId })
		.where(
			and(
				eq(billingOrder.id, order.id),
				eq(billingOrder.status, "pending"),
				isNull(billingOrder.providerSessionId)
			)
		)
		.returning({ providerSessionId: billingOrder.providerSessionId });
	if (claimed) {
		return fallbackCheckoutUrl;
	}
	const [latestOrder] = await database
		.select()
		.from(billingOrder)
		.where(eq(billingOrder.id, order.id))
		.limit(1);
	if (latestOrder?.status !== "pending") {
		throw new ConflictError(
			"This checkout request was already completed or canceled"
		);
	}
	if (latestOrder.providerSessionId === providerSessionId) {
		return fallbackCheckoutUrl;
	}
	if (latestOrder.providerSessionId) {
		const winningUrl = await tryReuseExistingSession(
			settlement,
			activeProvider,
			latestOrder
		);
		if (winningUrl) {
			return winningUrl;
		}
		throw new ConflictError(
			"Another checkout session is already active for this request"
		);
	}
	throw new AppError("Failed to claim checkout session", 500);
}

async function resolveCheckoutUrlForOrder(
	ctx: BillingServiceContext,
	settlement: OrderSettlement,
	params: {
		activeProvider: BillingProvider;
		actorEmail?: string | null;
		order: BillingOrderRow;
		organizationId: string;
		pack: BillingPackRow;
		price: BillingPackPriceRow;
	}
): Promise<string> {
	const { appOrigin } = ctx;
	const reusedUrl = await tryReuseExistingSession(
		settlement,
		params.activeProvider,
		params.order
	);
	if (reusedUrl) {
		return reusedUrl;
	}
	if (
		params.order.providerSessionId &&
		params.activeProvider.retrieveCheckoutSession
	) {
		throw new AppError(
			"Unable to resume existing checkout session",
			502,
			"BILLING_PROVIDER_ERROR"
		);
	}

	const successUrl = `${appOrigin}/settings/workspace/billing?checkout=success&orderId=${encodeURIComponent(params.order.id)}`;
	const cancelUrl = `${appOrigin}/settings/workspace/billing?checkout=canceled&orderId=${encodeURIComponent(params.order.id)}`;

	const session = await params.activeProvider.createCheckoutSession({
		actorEmail: params.actorEmail,
		amountMinor: params.order.amountMinor,
		cancelUrl,
		credits: params.order.credits,
		currency: params.order.currency,
		orderId: params.order.id,
		organizationId: params.organizationId,
		packDescription: params.pack.description,
		packId: params.pack.id,
		packName: params.order.packName,
		providerPriceId:
			params.price.providerPriceIds[params.activeProvider.name] ?? null,
		successUrl,
	});
	const safeCheckoutUrl = validateProviderCheckoutUrl(
		params.activeProvider,
		session.checkoutUrl
	);
	return await claimOrderProviderSession(
		ctx,
		settlement,
		params.order,
		params.activeProvider,
		session.providerSessionId,
		safeCheckoutUrl
	);
}

async function loadCheckoutDetails(
	database: BillingServiceContext["database"],
	params: { operationId: string; organizationId: string; packId: string }
) {
	const [[orgSummary], packWithPrices] = await Promise.all([
		database
			.select({
				id: organization.id,
				name: organization.name,
				pendingCredits: sql<string>`(
					select coalesce(sum(${billingOrder.credits}), 0)::bigint
					from ${billingOrder}
					where ${billingOrder.organizationId} = ${organization.id}
						and ${billingOrder.status} = 'pending'
						and ${billingOrder.operationId} <> ${params.operationId}
				)`,
				walletBalance: workspaceWallet.balance,
			})
			.from(organization)
			.leftJoin(
				workspaceWallet,
				eq(workspaceWallet.organizationId, organization.id)
			)
			.where(eq(organization.id, params.organizationId))
			.limit(1),
		database
			.select({
				pack: billingPack,
				price: billingPackPrice,
			})
			.from(billingPack)
			.leftJoin(billingPackPrice, eq(billingPackPrice.packId, billingPack.id))
			.where(
				and(eq(billingPack.id, params.packId), eq(billingPack.active, true))
			)
			.orderBy(asc(billingPackPrice.currency)),
	]);

	if (!orgSummary) {
		throw new NotFoundError("Organization");
	}
	const pack = packWithPrices[0]?.pack;
	if (!pack) {
		throw new NotFoundError("Active credit pack");
	}

	const packPrices: BillingPackPriceRow[] = [];
	for (const row of packWithPrices) {
		if (row.price) {
			packPrices.push(row.price);
		}
	}
	return { orgSummary, pack, packPrices };
}

async function createCheckout(
	ctx: BillingServiceContext,
	settlement: OrderSettlement,
	params: {
		actorEmail?: string | null;
		actorId: string;
		currency?: string;
		operationId: string;
		organizationId: string;
		packId: string;
		provider?: string;
	}
) {
	const { database, providers } = ctx;
	if (providers.length === 0) {
		throw new AppError(
			"Self-serve billing is not enabled on this environment.",
			503,
			"BILLING_DISABLED"
		);
	}

	const { orgSummary, pack, packPrices } = await loadCheckoutDetails(
		database,
		params
	);

	const { price, provider: activeProvider } = selectCheckoutPriceAndProvider({
		prices: packPrices,
		providers,
		requestedCurrency: params.currency,
		requestedProvider: params.provider,
	});

	const walletBalance = orgSummary.walletBalance ?? 0;
	const pendingCredits = Number(orgSummary.pendingCredits ?? 0);
	if (walletBalance + pendingCredits + pack.credits > MAX_WALLET_BALANCE) {
		throw new ConflictError(
			"This purchase would exceed the workspace wallet credit limit"
		);
	}

	const order = await findOrCreatePendingOrder(ctx, {
		actorId: params.actorId,
		operationId: params.operationId,
		orgRow: { id: orgSummary.id, name: orgSummary.name },
		pack,
		price,
		providerName: activeProvider.name,
	});

	const checkoutUrl = await resolveCheckoutUrlForOrder(ctx, settlement, {
		activeProvider,
		actorEmail: params.actorEmail,
		order,
		organizationId: orgSummary.id,
		pack,
		price,
	});

	return {
		amountMinor: order.amountMinor,
		checkoutUrl,
		currency: order.currency,
		orderId: order.id,
		provider: activeProvider.name,
		status: order.status,
	};
}

async function getCatalog(ctx: BillingServiceContext) {
	const { catalogProviders, database, hasMockProvider, providers } = ctx;
	if (providers.length === 0) {
		return {
			enabled: false,
			hasMockProvider: false,
			packs: [],
			providers: [],
		};
	}

	const rows = await database
		.select({
			amountMinor: billingPackPrice.amountMinor,
			credits: billingPack.credits,
			currency: billingPackPrice.currency,
			description: billingPack.description,
			id: billingPack.id,
			name: billingPack.name,
			slug: billingPack.slug,
			sortOrder: billingPack.sortOrder,
		})
		.from(billingPack)
		.innerJoin(billingPackPrice, eq(billingPackPrice.packId, billingPack.id))
		.where(eq(billingPack.active, true))
		.orderBy(
			asc(billingPack.sortOrder),
			asc(billingPack.createdAt),
			asc(billingPackPrice.currency)
		);

	const packMap = new Map<
		string,
		{
			credits: number;
			description: string;
			id: string;
			name: string;
			prices: Array<{
				amountMinor: number;
				currency: string;
				providers: string[];
			}>;
			slug: string;
			sortOrder: number;
		}
	>();

	for (const row of rows) {
		const supportedProviders = providers
			.filter((provider) => providerSupportsCurrency(provider, row.currency))
			.map((provider) => provider.name);
		if (supportedProviders.length === 0) {
			continue;
		}
		let pack = packMap.get(row.id);
		if (!pack) {
			pack = {
				credits: row.credits,
				description: row.description,
				id: row.id,
				name: row.name,
				prices: [],
				slug: row.slug,
				sortOrder: row.sortOrder,
			};
			packMap.set(row.id, pack);
		}
		pack.prices.push({
			amountMinor: row.amountMinor,
			currency: row.currency,
			providers: supportedProviders,
		});
	}

	return {
		enabled: true,
		hasMockProvider,
		packs: [...packMap.values()],
		providers: catalogProviders,
	};
}

export function createCheckoutOperations(
	ctx: BillingServiceContext,
	settlement: OrderSettlement
) {
	return {
		createCheckout: createCheckout.bind(null, ctx, settlement),
		getCatalog: getCatalog.bind(null, ctx),
	};
}
