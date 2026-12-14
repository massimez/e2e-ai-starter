import {
	type BillingPackPriceRow,
	type BillingPackRow,
	billingOrder,
	billingPack,
	billingPackPrice,
	user,
} from "@workspace/db/schema";
import { and, asc, count, desc, eq, gt, type SQL } from "drizzle-orm";
import { buildPaginationMeta } from "../../http/responses";
import { AppError, NotFoundError } from "../../lib/errors";
import {
	type BillingServiceContext,
	formatAdminPack,
	groupPricesByPackId,
	insertPackPricesInTx,
	rethrowPackConflict,
	TENANT_ORDER_COLUMNS,
} from "./helpers";
import type {
	CreateBillingPackBody,
	ListAdminBillingOrdersQuery,
	ListBillingOrdersQuery,
	UpdateBillingPackBody,
} from "./schema";

async function createAdminPack(
	database: BillingServiceContext["database"],
	input: CreateBillingPackBody
) {
	try {
		return await database.transaction(async (tx) => {
			const [created] = await tx
				.insert(billingPack)
				.values({
					active: input.active,
					credits: input.credits,
					description: input.description,
					name: input.name,
					slug: input.slug,
					sortOrder: input.sortOrder,
				})
				.returning();
			if (!created) {
				throw new AppError("Failed to create billing pack", 500);
			}
			const insertedPrices = await insertPackPricesInTx(
				tx,
				created.id,
				input.prices
			);
			return formatAdminPack(created, insertedPrices);
		});
	} catch (error) {
		rethrowPackConflict(error);
	}
}

async function getOrganizationOrder(
	database: BillingServiceContext["database"],
	organizationId: string,
	orderId: string
) {
	const [order] = await database
		.select(TENANT_ORDER_COLUMNS)
		.from(billingOrder)
		.where(
			and(
				eq(billingOrder.id, orderId),
				eq(billingOrder.organizationId, organizationId)
			)
		)
		.limit(1);
	if (!order) {
		throw new NotFoundError("Billing order");
	}
	return order;
}

async function listAdminOrders(
	database: BillingServiceContext["database"],
	query: ListAdminBillingOrdersQuery
) {
	const filters: SQL[] = [];
	if (query.status) {
		filters.push(eq(billingOrder.status, query.status));
	}
	if (query.organizationId) {
		filters.push(eq(billingOrder.organizationId, query.organizationId));
	}
	if (query.hasShortfall === true) {
		filters.push(gt(billingOrder.unrecoveredShortfallCredits, 0));
	} else if (query.hasShortfall === false) {
		filters.push(eq(billingOrder.unrecoveredShortfallCredits, 0));
	}

	const whereClause = filters.length > 0 ? and(...filters) : undefined;
	const offset = (query.page - 1) * query.limit;

	const [items, totalRows] = await Promise.all([
		database
			.select({
				...TENANT_ORDER_COLUMNS,
				actorEmail: user.email,
				actorId: billingOrder.actorId,
				organizationId: billingOrder.organizationId,
				organizationName: billingOrder.organizationNameSnapshot,
				providerPaymentIntentId: billingOrder.providerPaymentIntentId,
			})
			.from(billingOrder)
			.leftJoin(user, eq(user.id, billingOrder.actorId))
			.where(whereClause)
			.orderBy(desc(billingOrder.createdAt), desc(billingOrder.id))
			.limit(query.limit)
			.offset(offset),
		database.select({ total: count() }).from(billingOrder).where(whereClause),
	]);

	const total = totalRows[0]?.total ?? 0;
	return {
		items,
		pagination: buildPaginationMeta({
			itemCount: items.length,
			limit: query.limit,
			offset,
			page: query.page,
			total,
		}),
	};
}

async function listAdminPacks(database: BillingServiceContext["database"]) {
	const [packs, priceRows] = await Promise.all([
		database
			.select()
			.from(billingPack)
			.orderBy(asc(billingPack.sortOrder), asc(billingPack.createdAt)),
		database
			.select()
			.from(billingPackPrice)
			.orderBy(asc(billingPackPrice.currency)),
	]);
	const pricesByPack = groupPricesByPackId(priceRows);
	return packs.map((pack) =>
		formatAdminPack(pack, pricesByPack.get(pack.id) ?? [])
	);
}

async function listOrganizationOrders(
	database: BillingServiceContext["database"],
	organizationId: string,
	query: ListBillingOrdersQuery
) {
	const offset = (query.page - 1) * query.limit;
	const whereClause = eq(billingOrder.organizationId, organizationId);

	const [items, totalRows] = await Promise.all([
		database
			.select(TENANT_ORDER_COLUMNS)
			.from(billingOrder)
			.where(whereClause)
			.orderBy(desc(billingOrder.createdAt), desc(billingOrder.id))
			.limit(query.limit)
			.offset(offset),
		database.select({ total: count() }).from(billingOrder).where(whereClause),
	]);

	const total = totalRows[0]?.total ?? 0;
	return {
		items,
		pagination: buildPaginationMeta({
			itemCount: items.length,
			limit: query.limit,
			offset,
			page: query.page,
			total,
		}),
	};
}

async function updateAdminPack(
	database: BillingServiceContext["database"],
	packId: string,
	input: UpdateBillingPackBody
) {
	const { prices, ...packPatch } = input;
	try {
		return await database.transaction(async (tx) => {
			let updated: BillingPackRow | undefined;
			if (Object.keys(packPatch).length > 0) {
				[updated] = await tx
					.update(billingPack)
					.set(packPatch)
					.where(eq(billingPack.id, packId))
					.returning();
			} else {
				[updated] = await tx
					.select()
					.from(billingPack)
					.where(eq(billingPack.id, packId))
					.for("update")
					.limit(1);
			}
			if (!updated) {
				throw new NotFoundError("Credit pack");
			}

			let currentPrices: BillingPackPriceRow[];
			if (prices) {
				await tx
					.delete(billingPackPrice)
					.where(eq(billingPackPrice.packId, packId));
				currentPrices = await insertPackPricesInTx(tx, packId, prices);
			} else {
				currentPrices = await tx
					.select()
					.from(billingPackPrice)
					.where(eq(billingPackPrice.packId, packId))
					.orderBy(asc(billingPackPrice.currency));
			}
			return formatAdminPack(updated, currentPrices);
		});
	} catch (error) {
		rethrowPackConflict(error);
	}
}

export function createOrderAndPackOperations(ctx: BillingServiceContext) {
	const { database } = ctx;

	return {
		createAdminPack: createAdminPack.bind(null, database),

		getOrganizationOrder: getOrganizationOrder.bind(null, database),

		listAdminOrders: listAdminOrders.bind(null, database),

		listAdminPacks: listAdminPacks.bind(null, database),

		listOrganizationOrders: listOrganizationOrders.bind(null, database),

		updateAdminPack: updateAdminPack.bind(null, database),
	};
}
