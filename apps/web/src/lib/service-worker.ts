export function registerServiceWorker(): Promise<ServiceWorkerRegistration> {
	return navigator.serviceWorker.register("/sw.js", {
		scope: "/",
		updateViaCache: "none",
	});
}
