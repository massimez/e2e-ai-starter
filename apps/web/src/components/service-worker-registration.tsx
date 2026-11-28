"use client";

import { useEffect } from "react";
import { registerServiceWorker } from "@/lib/service-worker";

export function ServiceWorkerRegistration() {
	useEffect(() => {
		if (
			process.env.NODE_ENV !== "production" ||
			!window.isSecureContext ||
			!("serviceWorker" in navigator)
		) {
			return;
		}

		registerServiceWorker().catch((error: unknown) => {
			console.error("Failed to register the app service worker", error);
		});
	}, []);

	return null;
}
