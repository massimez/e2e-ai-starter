import type { db } from "./index";

export type SeedTx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Project-owned database seed hook.
 *
 * Add custom idempotent seed data here so `packages/db/src/seed.ts` stays
 * untouched for clean upstream starter-kit merges.
 */
export async function seedCustomData(_tx: SeedTx): Promise<void> {
	// Example:
	// await tx.insert(myCustomTable).values(...).onConflictDoNothing();
}
