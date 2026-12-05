import { randomBytes, scrypt } from "node:crypto";
import {
	NOTIFICATION_CATEGORIES,
	NOTIFICATION_CHANNELS,
} from "@workspace/shared/queues";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { closeDb, db } from "./index";
import {
	account,
	billingPack,
	billingPackPrice,
	member,
	notificationPreference,
	organization,
	organizationStorageLimits,
	user,
} from "./schema";
import { seedCustomData } from "./seed-custom";

const BETTER_AUTH_SCRYPT_CONFIG = {
	N: 16_384,
	dkLen: 64,
	p: 1,
	r: 16,
} as const;

/** Matches Better Auth's `@better-auth/utils/password` scrypt hash format (`saltHex:keyHex`). */
async function hashBetterAuthPassword(password: string): Promise<string> {
	const salt = randomBytes(16).toString("hex");
	const derivedKey = await new Promise<Buffer>((resolve, reject) => {
		scrypt(
			password.normalize("NFKC"),
			salt,
			BETTER_AUTH_SCRYPT_CONFIG.dkLen,
			{
				N: BETTER_AUTH_SCRYPT_CONFIG.N,
				maxmem:
					128 * BETTER_AUTH_SCRYPT_CONFIG.N * BETTER_AUTH_SCRYPT_CONFIG.r * 2,
				p: BETTER_AUTH_SCRYPT_CONFIG.p,
				r: BETTER_AUTH_SCRYPT_CONFIG.r,
			},
			(error, key) => {
				if (error) {
					reject(error);
					return;
				}
				resolve(key);
			}
		);
	});
	return `${salt}:${derivedKey.toString("hex")}`;
}

type SeedTx = Parameters<Parameters<typeof db.transaction>[0]>[0];

async function seedCredentialUser(
	tx: SeedTx,
	params: {
		accountId: string;
		email: string;
		firstName: string;
		id: string;
		lastName: string;
		name: string;
		passwordHash: string | undefined;
		role: "admin" | "user";
	}
): Promise<string> {
	await tx
		.insert(user)
		.values({
			email: params.email,
			emailVerified: true,
			firstName: params.firstName,
			id: params.id,
			lastName: params.lastName,
			locale: "en",
			name: params.name,
			role: params.role,
		})
		.onConflictDoNothing();

	const [resolved] = await tx
		.select({ id: user.id })
		.from(user)
		.where(eq(user.email, params.email))
		.limit(1);
	const activeUserId = resolved?.id ?? params.id;

	if (params.passwordHash && activeUserId === params.id) {
		await tx
			.insert(account)
			.values({
				accountId: activeUserId,
				id: params.accountId,
				password: params.passwordHash,
				providerId: "credential",
				userId: activeUserId,
			})
			.onConflictDoNothing();
	}

	return activeUserId;
}

const starterPacks = [
	{
		active: true,
		credits: 100,
		description: "Ideal for trying out executive workspace summaries.",
		name: "Starter Pack",
		prices: [{ amountMinor: 1000, currency: "usd" }],
		slug: "starter-100",
		sortOrder: 10,
	},
	{
		active: true,
		credits: 500,
		description: "Best value for active teams running regular briefs.",
		name: "Growth Pack",
		prices: [{ amountMinor: 4000, currency: "usd" }],
		slug: "growth-500",
		sortOrder: 20,
	},
	{
		active: true,
		credits: 2000,
		description: "High-volume workspace AI credit bundle.",
		name: "Scale Pack",
		prices: [{ amountMinor: 14_000, currency: "usd" }],
		slug: "scale-2000",
		sortOrder: 30,
	},
] as const;

async function seedStarterPacks(tx: SeedTx) {
	await tx
		.insert(billingPack)
		.values(starterPacks.map(({ prices: _prices, ...packRow }) => packRow))
		.onConflictDoNothing({ target: billingPack.slug });

	const existingPacks = await tx
		.select({ id: billingPack.id, slug: billingPack.slug })
		.from(billingPack)
		.where(
			inArray(
				billingPack.slug,
				starterPacks.map((pack) => pack.slug)
			)
		);
	const packIdBySlug = new Map(
		existingPacks.map((pack) => [pack.slug, pack.id])
	);
	const priceRows = starterPacks.flatMap((pack) => {
		const packId = packIdBySlug.get(pack.slug);
		if (!packId) {
			return [];
		}
		return pack.prices.map((price) => ({
			amountMinor: price.amountMinor,
			currency: price.currency,
			packId,
			providerPriceIds: {},
		}));
	});
	if (priceRows.length > 0) {
		await tx
			.insert(billingPackPrice)
			.values(priceRows)
			.onConflictDoNothing({
				target: [billingPackPrice.packId, billingPackPrice.currency],
			});
	}
}

async function seedDemoOrganization(tx: SeedTx, activeDemoUserId: string) {
	const demoOrgId = "org_demo_acme";
	const demoMemberId = "mem_demo_admin";
	await tx
		.insert(organization)
		.values({
			id: demoOrgId,
			name: "Acme Corporation",
			slug: "acme-corp",
		})
		.onConflictDoNothing();

	const [resolvedOrg] = await tx
		.select({ id: organization.id })
		.from(organization)
		.where(eq(organization.slug, "acme-corp"))
		.limit(1);
	const activeDemoOrgId = resolvedOrg?.id ?? demoOrgId;

	await tx
		.insert(member)
		.values({
			id: demoMemberId,
			organizationId: activeDemoOrgId,
			role: "owner",
			userId: activeDemoUserId,
		})
		.onConflictDoNothing();

	await tx
		.update(user)
		.set({ defaultOrganizationId: activeDemoOrgId })
		.where(
			and(eq(user.id, activeDemoUserId), isNull(user.defaultOrganizationId))
		);

	await tx
		.insert(organizationStorageLimits)
		.values({
			currentUsage: 0,
			organizationId: activeDemoOrgId,
			storageLimit: 1024 * 1024 * 1024, // 1GB
		})
		.onConflictDoNothing();

	const prefRows = NOTIFICATION_CATEGORIES.flatMap((category) =>
		NOTIFICATION_CHANNELS.map((channel) => ({
			category,
			channel,
			enabled: true,
			userId: activeDemoUserId,
		}))
	);

	await tx
		.insert(notificationPreference)
		.values(prefRows)
		.onConflictDoNothing();
}

async function seedDemoData(demoPasswordHash: string | undefined) {
	const demoUserId = "usr_demo_admin";
	const demoAccountId = "acc_demo_admin";
	const backofficeUserId = "usr_demo_backoffice";
	const backofficeAccountId = "acc_demo_backoffice";
	await db.transaction(async (tx) => {
		const activeDemoUserId = await seedCredentialUser(tx, {
			accountId: demoAccountId,
			email: "admin@acme.example",
			firstName: "Acme",
			id: demoUserId,
			lastName: "Admin",
			name: "Acme Admin",
			passwordHash: demoPasswordHash,
			role: "user",
		});

		// Dedicated Platform Backoffice operator (user.role = "admin", not a tenant workspace user)
		await seedCredentialUser(tx, {
			accountId: backofficeAccountId,
			email: "superadmin@acme.example",
			firstName: "Platform",
			id: backofficeUserId,
			lastName: "Operator",
			name: "Platform Operator",
			passwordHash: demoPasswordHash,
			role: "admin",
		});

		await seedDemoOrganization(tx, activeDemoUserId);

		await seedStarterPacks(tx);
	});
}

async function seed() {
	if (
		process.env.NODE_ENV === "production" &&
		process.env.ALLOW_SEED !== "true"
	) {
		console.error(
			"Refusing to run database seed in production without ALLOW_SEED=true"
		);
		process.exit(1);
	}

	console.log("Seeding database...");

	try {
		const explicitDemoPassword = process.env.SEED_DEMO_PASSWORD?.trim();
		const demoPassword =
			explicitDemoPassword ||
			(process.env.NODE_ENV === "production" ? undefined : "Password123!");
		const demoPasswordHash = demoPassword
			? await hashBetterAuthPassword(demoPassword)
			: undefined;
		await seedDemoData(demoPasswordHash);
		await db.transaction(async (tx) => {
			await seedCustomData(tx);
		});

		console.log(
			demoPassword
				? "Demo tenant user seeded: admin@acme.example (user.role=user, org owner)"
				: "Demo tenant user seeded: admin@acme.example (usr_demo_admin)"
		);
		console.log(
			demoPassword
				? "Demo backoffice operator seeded: superadmin@acme.example (user.role=admin, /admin access)"
				: "Demo backoffice operator seeded: superadmin@acme.example (usr_demo_backoffice)"
		);
		console.log("Organization seeded: Acme Corporation (org_demo_acme)");
		console.log("Storage quota allocated: 1 GB for Acme Corporation");
		console.log(
			"Notification preferences initialized for system/security/team/project/billing"
		);
		console.log("Seeding completed successfully.");
	} catch (error) {
		console.error("Seeding failed:", error);
		process.exitCode = 1;
	} finally {
		await closeDb();
	}
}

seed();
