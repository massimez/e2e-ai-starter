import { describe, expect, test } from "bun:test";
import { runShutdownSteps } from "@workspace/shared/lifecycle";
import { createApp } from "./app";
import { composeModules, defineModule } from "./module";

describe("API module primitives", () => {
	test("preserves routed module prefix and Hono sub-app types for mounting", async () => {
		const pingModule = defineModule({
			name: "ping",
			prefix: "/ping",
			routes: createApp().get("/", (c) => c.json({ ok: true })),
		});

		const app = createApp()
			.basePath("/api")
			.route(pingModule.prefix, pingModule.routes);
		const response = await app.request("/api/ping");
		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ ok: true });
	});

	test("runs hooks and startup in module registration order", async () => {
		const events: string[] = [];
		const composed = composeModules([
			defineModule({
				name: "first",
				registerHooks: () => {
					events.push("hooks:first");
				},
				onStart: async () => {
					await Promise.resolve();
					events.push("start:first");
				},
			}),
			defineModule({
				name: "second",
				registerHooks: () => {
					events.push("hooks:second");
				},
				onStart: () => {
					events.push("start:second");
				},
			}),
		]);

		composed.registerHooks();
		await composed.start();

		expect(events).toEqual([
			"hooks:first",
			"hooks:second",
			"start:first",
			"start:second",
		]);
	});

	test("compiles ordered shutdown phases across beforeStop, stop, drain, close, and afterClose", async () => {
		const events: string[] = [];
		const composed = composeModules([
			defineModule({
				name: "core",
				shutdown: {
					close: () => {
						events.push("close:core");
					},
				},
			}),
			defineModule({
				name: "knowledge",
				shutdown: {
					stop: () => {
						events.push("stop:knowledge");
					},
					drain: () => {
						events.push("drain:knowledge");
					},
				},
			}),
		]);

		const steps = composed.buildShutdownSteps({
			beforeStop: {
				http: () => {
					events.push("stop:http");
				},
			},
			afterClose: {
				database: () => {
					events.push("close:database");
				},
			},
		});

		expect(steps).toHaveLength(4);
		await runShutdownSteps(...steps);
		expect(events).toEqual([
			"stop:http",
			"stop:knowledge",
			"drain:knowledge",
			"close:core",
			"close:database",
		]);
	});

	test("fails fast on duplicate module names at composition time", () => {
		expect(() =>
			composeModules([
				defineModule({ name: "ai" }),
				defineModule({ name: "ai" }),
			])
		).toThrow('Duplicate API module name: "ai"');
	});
});
