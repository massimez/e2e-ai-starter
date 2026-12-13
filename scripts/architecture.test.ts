import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import {
	checkPackageBoundaries,
	SOURCE_FILE,
} from "./agent-hooks/post-edit-boundary-guard";

const moduleRoute =
	/^(?:packages\/api-core|apps\/api)\/src\/modules\/(?<feature>[^/]+)\/route\.ts$/u;
const expectedScope: Record<string, string> = {
	admin: "Admin",
	auth: "Public",
	health: "Public",
	notification: "Account",
	organization: "Account",
};
const root = resolve(import.meta.dir, "..");
const workspaces = ["apps", "packages"].flatMap((parent) =>
	readdirSync(join(root, parent), { withFileTypes: true })
		.filter((entry) => entry.isDirectory())
		.map((entry) => join(parent, entry.name))
);

test("workspace source files respect the starter package boundaries", () => {
	const problems: string[] = [];
	for (const workspace of workspaces) {
		const files = readdirSync(join(root, workspace, "src"), {
			recursive: true,
			encoding: "utf8",
		}).map((name) => join(workspace, "src", name));
		files.push(
			...readdirSync(join(root, workspace)).map((name) => join(workspace, name))
		);
		for (const file of files) {
			if (!SOURCE_FILE.test(file)) {
				continue;
			}
			const source = readFileSync(join(root, file), "utf8");
			const problem = checkPackageBoundaries(file, source);
			// Top-level feature routers default to tenant scope. Review explicit exceptions here.
			const feature = moduleRoute.exec(file.replaceAll("\\", "/"))?.groups
				?.feature;
			if (feature) {
				const factory = `create${expectedScope[feature] ?? "Tenant"}Router(`;
				if (!source.includes(factory)) {
					problems.push(`${file} must use ${factory})`);
				}
			}
			if (problem) {
				problems.push(`${file}: ${problem.reason}`);
			}
		}
	}
	expect(problems).toEqual([]);
});

function validateGraph(
	graph: Map<string, string[]>,
	name: string,
	parents: string[] = []
) {
	if (parents.includes(name)) {
		throw new Error(`Workspace cycle: ${[...parents, name].join(" -> ")}`);
	}
	for (const dependency of graph.get(name) ?? []) {
		validateGraph(graph, dependency, [...parents, name]);
	}
}

test("workspace dependencies including development dependencies are acyclic", () => {
	const graph = new Map<string, string[]>();
	for (const workspace of workspaces) {
		const manifest = JSON.parse(
			readFileSync(join(root, workspace, "package.json"), "utf8")
		);
		const deps = Object.keys({
			...manifest.dependencies,
			...manifest.devDependencies,
			...manifest.optionalDependencies,
			...manifest.peerDependencies,
		});
		graph.set(
			manifest.name,
			deps.filter((dep) => dep.startsWith("@workspace/"))
		);
	}
	for (const name of graph.keys()) {
		validateGraph(graph, name);
	}
});

test.each([
	["packages/api-core/src/example.ts", 'import "@workspace/ai-core";'],
	["apps/web/src/page.tsx", 'const api = require("@workspace/api-core");'],
	["packages/shared/src/config.ts", 'export { app } from "@workspace/web";'],
])("rejects forbidden dependencies in %s", (file, source) => {
	expect(checkPackageBoundaries(file, source)).not.toBeNull();
});
