import { runRagReindexScript } from "../apps/api/src/modules/knowledge/reindex";

function parseArgs(argv: readonly string[]): {
	force: boolean;
	organizationId?: string;
} {
	let force = false;
	let organizationId: string | undefined;

	for (let i = 0; i < argv.length; i += 1) {
		const arg = argv[i];
		if (arg === "--force") {
			force = true;
		} else if (arg === "--drop-legacy-index") {
			throw new Error(
				"Legacy index cleanup requires a verified migration and is no longer part of reindexing."
			);
		} else if (arg === "--org") {
			const value = argv[i + 1]?.trim();
			if (!value || value.startsWith("-") || organizationId) {
				throw new Error("Pass --org once with a workspace ID");
			}
			organizationId = value;
			i += 1;
		} else {
			throw new Error(`Unknown reindex option: ${arg}`);
		}
	}

	return { force, organizationId };
}

const options = parseArgs(process.argv.slice(2));
const result = await runRagReindexScript(options);
console.info("Scheduled RAG reindex:", result);
