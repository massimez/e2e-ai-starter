import { fileURLToPath } from "node:url";
import { hasDatabaseSslOrLocal } from "@workspace/shared/network";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { createDbConnection } from "./index";

const migrationsFolder = fileURLToPath(
	new URL("../migrations", import.meta.url)
);

async function main(): Promise<void> {
	const databaseUrl = process.env.DATABASE_URL?.trim();
	if (!databaseUrl) {
		throw new Error("DATABASE_URL environment variable is required");
	}

	const databaseSsl = process.env.DATABASE_SSL?.trim().toLowerCase() === "true";
	if (
		process.env.NODE_ENV === "production" &&
		!hasDatabaseSslOrLocal(databaseUrl, databaseSsl)
	) {
		throw new Error(
			"DATABASE_SSL=true or sslmode=require is required for remote PostgreSQL hosts in production"
		);
	}

	const { close, db } = createDbConnection(databaseUrl, { max: 1 });
	try {
		await migrate(db, { migrationsFolder });
		console.log("Database migrations completed.");
	} finally {
		await close();
	}
}

await main();
