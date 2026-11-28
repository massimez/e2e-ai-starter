const OFFLINE_PAGE = "/offline.html";
const OFFLINE_CACHE_PREFIX = "e2e-ai-starter-offline-";
// Bump this when offline.html changes so installed browsers fetch the new page.
const OFFLINE_CACHE = OFFLINE_CACHE_PREFIX + "v1";
const NON_PAGE_PATH = /^\/(?:api|_next)(?:\/|$)/u;

self.addEventListener("install", (event) => {
	event.waitUntil(
		caches
			.open(OFFLINE_CACHE)
			.then((cache) =>
				cache.add(
					new Request(new URL(OFFLINE_PAGE, self.location.origin), {
						cache: "reload",
						credentials: "omit",
						redirect: "error",
					})
				)
			)
			.catch((error) => {
				console.error("Failed to cache the offline page", error);
			})
	);
});

self.addEventListener("activate", (event) => {
	event.waitUntil(
		caches
			.keys()
			.then((names) =>
				Promise.all(
					names
						.filter(
							(name) =>
								name.startsWith(OFFLINE_CACHE_PREFIX) && name !== OFFLINE_CACHE
						)
						.map((name) => caches.delete(name))
				)
			)
			.catch((error) => {
				console.error("Failed to clean up offline caches", error);
			})
	);
});

self.addEventListener("fetch", (event) => {
	const { request } = event;
	if (
		request.method !== "GET" ||
		request.mode !== "navigate" ||
		request.destination !== "document"
	) {
		return;
	}

	const url = new URL(request.url);
	if (url.origin !== self.location.origin || NON_PAGE_PATH.test(url.pathname)) {
		return;
	}

	event.respondWith(
		fetch(request).catch(async () => {
			const offlinePage = await caches
				.match(OFFLINE_PAGE, { cacheName: OFFLINE_CACHE })
				.catch((error) => {
					console.error("Failed to read the offline page", error);
				});
			return (
				offlinePage ??
				new Response("You are offline. Reconnect and reload this page.", {
					headers: { "Content-Type": "text/plain; charset=utf-8" },
					status: 503,
				})
			);
		})
	);
});

function getNotificationUrl(path) {
	const origin = self.location.origin;
	const fallback = new URL("/dashboard", origin).href;
	if (typeof path !== "string" || !path.startsWith("/")) {
		return fallback;
	}

	try {
		const url = new URL(path, origin);
		return url.origin === origin ? url.href : fallback;
	} catch {
		return fallback;
	}
}

self.addEventListener("push", (event) => {
	let payload = {
		body: "You have a new workspace notification.",
		data: { url: "/dashboard" },
		title: "Notification",
	};

	if (event.data) {
		try {
			const parsed = event.data.json();
			if (parsed && typeof parsed === "object") {
				payload = {
					body: typeof parsed.body === "string" ? parsed.body : payload.body,
					data:
						parsed.data && typeof parsed.data === "object" ? parsed.data : {},
					title:
						typeof parsed.title === "string" ? parsed.title : payload.title,
				};
			}
		} catch {
			payload.body = event.data.text() || payload.body;
		}
	}

	event.waitUntil(
		self.registration.showNotification(payload.title, {
			body: payload.body,
			data: payload.data,
		})
	);
});

self.addEventListener("notificationclick", (event) => {
	event.notification.close();
	const url = getNotificationUrl(event.notification.data?.url);

	event.waitUntil(
		self.clients
			.matchAll({ includeUncontrolled: true, type: "window" })
			.then((clientList) => {
				for (const client of clientList) {
					if (
						"focus" in client &&
						new URL(client.url).origin === self.location.origin
					) {
						return client
							.navigate(url)
							.then((navigated) => {
								if (navigated) {
									return navigated.focus();
								}
								return client.focus();
							})
							.catch(() => self.clients.openWindow(url));
					}
				}
				return self.clients.openWindow(url);
			})
	);
});
