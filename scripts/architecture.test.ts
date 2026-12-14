import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { type Expression, parse } from "@babel/parser";
import {
	checkPackageBoundaries,
	SOURCE_FILE,
} from "./agent-hooks/post-edit-boundary-guard";

const moduleRoute =
	/^(?:packages\/api-core|apps\/api)\/src\/modules\/(?<feature>[^/]+)\/route\.[cm]?[jt]sx?$/u;
function startsWithFactory(
	node: Expression | null | undefined,
	factory: string
): boolean {
	if (
		node?.type === "ArrowFunctionExpression" ||
		node?.type === "FunctionExpression"
	) {
		const { body } = node;
		return startsWithFactory(
			body.type === "BlockStatement"
				? body.body.find((item) => item.type === "ReturnStatement")?.argument
				: body,
			factory
		);
	}
	if (node?.type !== "CallExpression") {
		return false;
	}
	const { callee } = node;
	if (callee.type === "Identifier") {
		return callee.name === factory;
	}
	return (
		callee.type === "MemberExpression" &&
		callee.object.type !== "Super" &&
		startsWithFactory(callee.object, factory)
	);
}

function usesRouter(source: string, factory: string, jsx = false) {
	const { program } = parse(source, {
		sourceType: "module",
		plugins: jsx ? ["typescript", "jsx"] : ["typescript"],
	});
	return program.body.some((statement) => {
		if (
			statement.type !== "ExportNamedDeclaration" &&
			statement.type !== "ExportDefaultDeclaration"
		) {
			return false;
		}
		const { declaration } = statement;
		if (declaration?.type === "VariableDeclaration") {
			return declaration.declarations.some((item) =>
				startsWithFactory(item.init, factory)
			);
		}
		if (declaration?.type === "FunctionDeclaration") {
			return startsWithFactory(
				declaration.body.body.find((item) => item.type === "ReturnStatement")
					?.argument,
				factory
			);
		}
		return (
			declaration?.type === "CallExpression" &&
			startsWithFactory(declaration, factory)
		);
	});
}

const expectedScope: Record<string, string> = {
	account: "Account",
	admin: "Admin",
	auth: "Public",
	billing: "Public",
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

test("billing keeps customer endpoints on a tenant router alongside public webhooks", () => {
	const source = readFileSync(
		join(root, "packages/api-core/src/modules/billing/route.ts"),
		"utf8"
	);
	const { program } = parse(source, {
		sourceType: "module",
		plugins: ["typescript"],
	});
	const variables = program.body.flatMap((statement) =>
		statement.type === "VariableDeclaration" ? statement.declarations : []
	);
	const tenant = variables.find(
		({ id }) => id.type === "Identifier" && id.name === "tenantBillingRoutes"
	);
	expect(startsWithFactory(tenant?.init, "createTenantRouter")).toBe(true);
});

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
				const scope =
					workspace.replaceAll("\\", "/") === "packages/api-core"
						? expectedScope[feature]
						: undefined;
				const factory = `create${scope ?? "Tenant"}Router`;
				if (!usesRouter(source, factory, file.endsWith("x"))) {
					problems.push(`${file} must use ${factory}()`);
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

test("comments and strings cannot supply a missing scoped router", () => {
	const source =
		"// createTenantRouter()\nexport const routes = createPublicRouter();";
	expect(usesRouter(source, "createTenantRouter")).toBe(false);
	expect(
		usesRouter(
			'const text = "routes = createTenantRouter()";',
			"createTenantRouter"
		)
	).toBe(false);
	expect(
		usesRouter(
			"export const build = () => createTenantRouter();",
			"createTenantRouter"
		)
	).toBe(true);
	expect(
		usesRouter(
			"export const routes = createTenantRouter ( );",
			"createTenantRouter"
		)
	).toBe(true);
});

test.each([
	"const note = `example\nreturn createTenantRouter()\n`;",
	"function unused() { return createTenantRouter(); }",
	"const unused = createTenantRouter();",
])("ignores unrelated router references in %s", (prefix) => {
	const source = `${prefix}\nexport const routes = createPublicRouter();`;
	expect(usesRouter(source, "createTenantRouter")).toBe(false);
});
