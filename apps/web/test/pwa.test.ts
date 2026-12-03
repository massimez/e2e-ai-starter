import { expect, mock, spyOn, test } from "bun:test";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { PHASE_TEST } from "next/constants";
import nextConfig from "../next.config";
import manifest from "../src/app/manifest";
import {
	getRegisteredBrowserPushEndpoint,
	unsubscribeBrowserPush,
} from "../src/lib/browser-push";
import { registerServiceWorker } from "../src/lib/service-worker";

const origin = "https://app.example";
const workerSource = readFileSync(
	new URL("../public/sw.js", import.meta.url),
	"utf8"
);
const offlineHtmlSource = readFileSync(
	new URL("../public/offline.html", import.meta.url),
	"utf8"
);
const PNG_SIGNATURE = Buffer.from("89504e470d0a1a0a", "hex");
const CACHE_NAME_PATTERN = /^[a-z][a-z0-9-]*-offline-v\d+$/u;
const CACHE_VERSION_SUFFIX_PATTERN = /v\d+$/u;
const SCRIPT_TAG_PATTERN = /<script\b/iu;

function readPngDimensions(path: URL): string {
	const file = readFileSync(path);
	expect(file.subarray(0, 8)).toEqual(PNG_SIGNATURE);
	return `${file.readUInt32BE(16)}x${file.readUInt32BE(20)}`;
}

function loadWorker() {
	const listeners = new Map<string, (event: Record<string, unknown>) => void>();
	const requestOptions = mock((_init: RequestInit) => undefined);
	class WorkerRequest extends Request {
		constructor(url: URL, init: RequestInit) {
			super(url, init);
			requestOptions(init);
		}
	}
	const offlinePage = new Response("Offline page");
	const add = mock((_request: Request) => Promise.resolve());
	const open = mock((_name: string) => Promise.resolve({ add }));
	const match = mock((_url: string, _options: CacheQueryOptions) =>
		Promise.resolve<Response | undefined>(offlinePage)
	);
	const remove = mock((_name: string) => Promise.resolve(true));
	const keys = mock(() => Promise.resolve<string[]>([]));
	const fetch = mock((_request: Partial<Request>) =>
		Promise.resolve(new Response())
	);
	const openWindow = mock((_url: string) => Promise.resolve());
	const showNotification = mock(
		(_title: string, _options: NotificationOptions) => Promise.resolve()
	);
	const navigate = mock((_url: string) => Promise.resolve(null));
	const focus = mock(() => Promise.resolve());

	runInNewContext(workerSource, {
		URL,
		Request: WorkerRequest,
		Response,
		caches: { delete: remove, keys, match, open },
		console: { error: mock() },
		fetch,
		self: {
			addEventListener: (
				name: string,
				handler: (event: Record<string, unknown>) => void
			) => listeners.set(name, handler),
			clients: {
				matchAll: mock(() =>
					Promise.resolve([{ focus, navigate, url: origin }])
				),
				openWindow,
			},
			location: { origin },
			registration: { showNotification },
		},
	});

	function dispatch(name: string, details: Record<string, unknown> = {}) {
		const result = mock((_value: Promise<unknown>) => undefined);
		listeners.get(name)?.({
			...details,
			respondWith: result,
			waitUntil: result,
		});
		return result.mock.calls[0]?.[0];
	}

	function navigation(path: string, overrides: Partial<Request> = {}) {
		return dispatch("fetch", {
			request: {
				destination: "document",
				method: "GET",
				mode: "navigate",
				url: new URL(path, origin).href,
				...overrides,
			},
		});
	}

	return {
		add,
		dispatch,
		fetch,
		focus,
		keys,
		match,
		navigate,
		navigation,
		open,
		openWindow,
		remove,
		requestOptions,
		showNotification,
	};
}

test("manifest has a stable launch identity and correctly sized public PNG icons", () => {
	const result = manifest();
	expect(result).toMatchObject({
		display: "standalone",
		id: "/",
		scope: "/",
		start_url: "/dashboard",
	});
	expect(result.icons?.map((icon) => icon.sizes)).toEqual([
		"192x192",
		"512x512",
		"512x512",
	]);
	expect(result.icons?.some((icon) => icon.purpose === "maskable")).toBe(true);

	for (const icon of result.icons ?? []) {
		expect(icon.sizes).toBe(
			readPngDimensions(new URL(`../public${icon.src}`, import.meta.url))
		);
	}
	expect(
		readPngDimensions(new URL("../src/app/apple-icon.png", import.meta.url))
	).toBe("180x180");
});

test("offline fallback is pure HTML with retry and workspace actions", () => {
	expect(offlineHtmlSource).not.toMatch(SCRIPT_TAG_PATTERN);
	expect(offlineHtmlSource).toContain('href=""');
	expect(offlineHtmlSource).toContain('href="/dashboard"');
});

test("next.config sets strict caching and CSP headers for /sw.js and /offline.html", async () => {
	const rules = (await nextConfig(PHASE_TEST).headers?.()) ?? [];
	const swRule = rules.find((rule) => rule.source === "/sw.js");
	const offlineRule = rules.find((rule) => rule.source === "/offline.html");

	expect(swRule?.headers).toEqual(
		expect.arrayContaining([
			{
				key: "Cache-Control",
				value: "no-cache, no-store, must-revalidate",
			},
			{
				key: "Content-Type",
				value: "application/javascript; charset=utf-8",
			},
			{
				key: "Content-Security-Policy",
				value: "default-src 'none'; connect-src 'self'; script-src 'self'",
			},
			{ key: "X-Robots-Tag", value: "noindex, nofollow" },
		])
	);
	expect(offlineRule?.headers).toEqual(
		expect.arrayContaining([
			{
				key: "Content-Security-Policy",
				value:
					"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
			},
			{ key: "X-Robots-Tag", value: "noindex" },
		])
	);
});

test("registerServiceWorker registers /sw.js at root scope without HTTP cache", async () => {
	const registration = {} as ServiceWorkerRegistration;
	const register = mock(() => Promise.resolve(registration));
	const originalNavigator = globalThis.navigator;

	Object.defineProperty(globalThis, "navigator", {
		configurable: true,
		value: { serviceWorker: { register } },
	});

	try {
		expect(await registerServiceWorker()).toBe(registration);
		expect(register).toHaveBeenCalledWith("/sw.js", {
			scope: "/",
			updateViaCache: "none",
		});
	} finally {
		Object.defineProperty(globalThis, "navigator", {
			configurable: true,
			value: originalNavigator,
		});
	}
});

test("browser push status follows the account and sign-out can detach the browser", async () => {
	const endpoint = "https://fcm.googleapis.com/fcm/send/test";
	const close = mock();
	let detached = false;
	const subscription = {
		endpoint,
		unsubscribe: mock(() => {
			detached = true;
			return Promise.resolve(true);
		}),
	};
	const originalNavigator = Object.getOwnPropertyDescriptor(
		globalThis,
		"navigator"
	);
	Object.defineProperty(globalThis, "navigator", {
		configurable: true,
		value: {
			serviceWorker: {
				getRegistration: () =>
					Promise.resolve({
						getNotifications: () => Promise.resolve([{ close }]),
						pushManager: {
							getSubscription: () =>
								Promise.resolve(detached ? null : subscription),
						},
					}),
			},
		},
	});
	const owner = Response.json({ data: { subscribed: true }, success: true });
	const nextUser = Response.json({
		data: { subscribed: false },
		success: true,
	});
	const fetchSpy = spyOn(globalThis, "fetch")
		.mockResolvedValueOnce(owner)
		.mockResolvedValueOnce(nextUser)
		.mockResolvedValueOnce(Response.json({ success: true }));
	try {
		expect(await getRegisteredBrowserPushEndpoint()).toBe(endpoint);
		expect(await getRegisteredBrowserPushEndpoint()).toBeNull();
		await unsubscribeBrowserPush();
		expect(subscription.unsubscribe).toHaveBeenCalledTimes(1);
		expect(close).toHaveBeenCalledTimes(1);
		expect(fetchSpy.mock.calls[2]?.[1]).toMatchObject({
			body: JSON.stringify({ endpoint }),
			method: "DELETE",
		});
		expect(await getRegisteredBrowserPushEndpoint()).toBeNull();
		expect(fetchSpy).toHaveBeenCalledTimes(3);
	} finally {
		fetchSpy.mockRestore();
		if (originalNavigator) {
			Object.defineProperty(globalThis, "navigator", originalNavigator);
		}
	}
});

test("install precaches only the public fallback and activation removes only old app caches", async () => {
	const worker = loadWorker();
	await worker.dispatch("install");
	const cacheName = worker.open.mock.calls[0]?.[0] ?? "";
	expect(cacheName).toMatch(CACHE_NAME_PATTERN);
	const cachePrefix = cacheName.replace(CACHE_VERSION_SUFFIX_PATTERN, "");
	expect(worker.add).toHaveBeenCalledTimes(1);
	expect(worker.add.mock.calls[0]?.[0].url).toBe(`${origin}/offline.html`);
	expect(worker.requestOptions).toHaveBeenCalledWith({
		cache: "reload",
		credentials: "omit",
		redirect: "error",
	});

	worker.keys.mockResolvedValueOnce([
		cacheName,
		`${cachePrefix}old`,
		"unrelated",
	]);
	await worker.dispatch("activate");
	expect(worker.remove.mock.calls).toEqual([[`${cachePrefix}old`]]);
});

test("passes online responses through and serves a fallback only on network failure", async () => {
	const worker = loadWorker();
	const redirect = Response.redirect(origin);
	const unavailable = new Response(null, { status: 503 });
	worker.fetch
		.mockResolvedValueOnce(redirect)
		.mockResolvedValueOnce(unavailable);
	expect(await worker.navigation("/dashboard")).toBe(redirect);
	expect(await worker.navigation("/dashboard")).toBe(unavailable);
	expect(worker.match).not.toHaveBeenCalled();

	worker.fetch.mockRejectedValueOnce(new TypeError("offline"));
	const offline = await worker.navigation("/settings/account");
	expect(await (offline as Response).text()).toBe("Offline page");

	worker.fetch.mockRejectedValueOnce(new TypeError("offline"));
	worker.match.mockResolvedValueOnce(undefined);
	const evicted = await worker.navigation("/dashboard");
	expect((evicted as Response).status).toBe(503);
});

test("bypasses API, RSC, mutations, iframes, assets and other origins", () => {
	const worker = loadWorker();
	expect(worker.navigation("/api")).toBeUndefined();
	expect(worker.navigation("/api/storage/file/download")).toBeUndefined();
	expect(
		worker.navigation("/dashboard?_rsc=123", { mode: "cors" })
	).toBeUndefined();
	expect(worker.navigation("/dashboard", { method: "POST" })).toBeUndefined();
	expect(
		worker.navigation("/dashboard", { destination: "iframe" })
	).toBeUndefined();
	expect(worker.navigation("/_next/static/chunk.js")).toBeUndefined();
	expect(worker.navigation("https://other.example/dashboard")).toBeUndefined();
	expect(worker.fetch).not.toHaveBeenCalled();
	expect(worker.match).not.toHaveBeenCalled();
});

test("shows generic push alerts even with old account payloads or a failed offline cache", async () => {
	const worker = loadWorker();
	worker.add.mockRejectedValueOnce(new Error("cache storage unavailable"));
	await worker.dispatch("install");
	const data = { url: "/dashboard/ai" };
	await worker.dispatch("push", {
		data: {
			json: () => ({ body: "Private details", data, title: "Old account" }),
		},
	});
	await worker.dispatch("push", {});

	const generic = {
		body: "You have a new workspace notification.",
		data: { url: "/dashboard" },
	};
	expect(worker.showNotification.mock.calls).toEqual([
		["Notification", generic],
		["Notification", generic],
	]);

	const close = mock();
	await worker.dispatch("notificationclick", { notification: { close, data } });
	expect(worker.navigate).toHaveBeenLastCalledWith(`${origin}/dashboard/ai`);

	await worker.dispatch("notificationclick", {
		notification: { close, data: { url: "/\\other.example" } },
	});
	expect(worker.navigate).toHaveBeenLastCalledWith(`${origin}/dashboard`);
	expect(worker.focus).toHaveBeenCalledTimes(2);
	expect(worker.openWindow).not.toHaveBeenCalled();

	worker.navigate.mockRejectedValueOnce(new Error("tab closed"));
	await worker.dispatch("notificationclick", { notification: { close, data } });
	expect(worker.openWindow).toHaveBeenCalledWith(`${origin}/dashboard/ai`);
});
