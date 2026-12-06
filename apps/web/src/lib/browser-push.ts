import { client, parseApiResponse } from "@workspace/web-core/api-client";
import { registerServiceWorker } from "./service-worker";

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
	const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
	const base64 = (base64String + padding)
		.replaceAll("-", "+")
		.replaceAll("_", "/");
	const rawData = window.atob(base64);
	const output = new Uint8Array(new ArrayBuffer(rawData.length));
	for (const [index, char] of Array.from(rawData).entries()) {
		output[index] = char.charCodeAt(0);
	}
	return output;
}

export async function subscribeBrowserPush(
	vapidPublicKey: string,
	incompleteSubscriptionError = "Browser returned an incomplete push subscription"
): Promise<string> {
	await registerServiceWorker();
	const registration = await navigator.serviceWorker.ready;

	let existing = await registration.pushManager.getSubscription();
	if (existing && !(await isBrowserPushRegistered(existing.endpoint))) {
		if (!(await existing.unsubscribe())) {
			throw new Error(
				"Could not replace the previous browser push subscription"
			);
		}
		existing = null;
	}
	const subscription =
		existing ??
		(await registration.pushManager.subscribe({
			applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
			userVisibleOnly: true,
		}));

	const subJson = subscription.toJSON();
	if (!(subJson.endpoint && subJson.keys?.auth && subJson.keys?.p256dh)) {
		throw new Error(incompleteSubscriptionError);
	}

	const res = await client.api.notifications.push.subscribe.$post({
		json: {
			endpoint: subJson.endpoint,
			keys: {
				auth: subJson.keys.auth,
				p256dh: subJson.keys.p256dh,
			},
			userAgent: navigator.userAgent,
		},
	});
	await parseApiResponse(res);

	return subscription.endpoint;
}

async function isBrowserPushRegistered(endpoint: string): Promise<boolean> {
	const res = await client.api.notifications.push.status.$post({
		json: { endpoint },
	});
	const { subscribed } = await parseApiResponse<{ subscribed: boolean }>(res);
	return subscribed;
}

export async function getRegisteredBrowserPushEndpoint(): Promise<
	string | null
> {
	const worker = await navigator.serviceWorker.getRegistration("/");
	const subscription = await worker?.pushManager.getSubscription();
	return subscription && (await isBrowserPushRegistered(subscription.endpoint))
		? subscription.endpoint
		: null;
}

export async function unsubscribeBrowserPush(
	fallbackEndpoint: string | null = null
): Promise<void> {
	if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) {
		return;
	}
	const registration = await navigator.serviceWorker.getRegistration("/");
	const subscription = await registration?.pushManager.getSubscription();
	const endpoint = subscription?.endpoint ?? fallbackEndpoint;

	try {
		if (subscription && !(await subscription.unsubscribe())) {
			throw new Error(
				"Could not unsubscribe this browser from push notifications"
			);
		}
		const notifications = await registration?.getNotifications();
		for (const notification of notifications ?? []) {
			notification.close();
		}
	} finally {
		if (endpoint) {
			const res = await client.api.notifications.push.unsubscribe.$delete({
				json: { endpoint },
			});
			await parseApiResponse(res);
		}
	}
}
