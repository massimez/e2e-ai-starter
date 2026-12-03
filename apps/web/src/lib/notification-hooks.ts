"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
	NotificationCategory,
	NotificationChannel,
} from "@workspace/shared/queues";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { publicWebEnv } from "@/env";
import { client, parseApiResponse } from "./api-client";
import { registerServiceWorker } from "./service-worker";

export interface NotificationPreferenceRecord {
	category: NotificationCategory;
	channel: NotificationChannel;
	enabled: boolean;
	id: string;
	userId: string;
}

export type PushSupportState =
	| "checking"
	| "unsupported"
	| "unconfigured"
	| "ready";

const NOTIFICATION_PREFS_QUERY_KEY = ["notifications", "preferences"] as const;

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

async function subscribeBrowserPush(
	vapidPublicKey: string,
	incompleteSubscriptionError = "Browser returned an incomplete push subscription"
): Promise<string> {
	await registerServiceWorker();
	const registration = await navigator.serviceWorker.ready;

	const existing = await registration.pushManager.getSubscription();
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

async function unsubscribeBrowserPush(
	fallbackEndpoint: string | null
): Promise<void> {
	const registration = await navigator.serviceWorker.getRegistration("/");
	const subscription = await registration?.pushManager.getSubscription();
	const endpoint = subscription?.endpoint ?? fallbackEndpoint;

	if (endpoint) {
		const res = await client.api.notifications.push.unsubscribe.$delete({
			json: { endpoint },
		});
		await parseApiResponse(res);
	}

	if (subscription) {
		await subscription.unsubscribe();
	}
}

export interface NotificationPreferencesOptions {
	messages?: {
		updateError?: string;
	};
	showToasts?: boolean;
}

export function useNotificationPreferences(
	options: NotificationPreferencesOptions = {}
) {
	const showToasts = options.showToasts ?? true;
	const updateErrorMessage =
		options.messages?.updateError ?? "Failed to update notification preference";
	const queryClient = useQueryClient();
	const [pendingKeys, setPendingKeys] = useState<ReadonlySet<string>>(
		() => new Set()
	);

	const query = useQuery({
		queryFn: async () => {
			const res = await client.api.notifications.preferences.$get();
			return parseApiResponse<NotificationPreferenceRecord[]>(res);
		},
		queryKey: NOTIFICATION_PREFS_QUERY_KEY,
	});

	const updateMutation = useMutation({
		mutationFn: async (input: {
			category: NotificationCategory;
			channel: NotificationChannel;
			enabled: boolean;
		}) => {
			const res = await client.api.notifications.preferences.$patch({
				json: input,
			});
			return parseApiResponse<NotificationPreferenceRecord>(res);
		},
		onError: (mutationError) => {
			if (showToasts) {
				toast.error(
					mutationError instanceof Error
						? mutationError.message
						: updateErrorMessage
				);
			}
		},
		onSettled: (_data, _error, variables) => {
			const key = `${variables.category}:${variables.channel}`;
			setPendingKeys((current) => {
				if (!current.has(key)) {
					return current;
				}
				const next = new Set(current);
				next.delete(key);
				return next;
			});
		},
		onSuccess: (updatedPref) => {
			queryClient.setQueryData<NotificationPreferenceRecord[]>(
				NOTIFICATION_PREFS_QUERY_KEY,
				(current = []) => {
					const exists = current.some(
						(item) =>
							item.category === updatedPref.category &&
							item.channel === updatedPref.channel
					);
					if (!exists) {
						return [...current, updatedPref];
					}
					return current.map((item) =>
						item.category === updatedPref.category &&
						item.channel === updatedPref.channel
							? updatedPref
							: item
					);
				}
			);
		},
	});

	const togglePreference = (
		category: NotificationCategory,
		channel: NotificationChannel,
		nextEnabled: boolean
	) => {
		const key = `${category}:${channel}`;
		setPendingKeys((current) => {
			const next = new Set(current);
			next.add(key);
			return next;
		});
		updateMutation.mutate({
			category,
			channel,
			enabled: nextEnabled,
		});
	};

	return {
		error: query.error,
		isError: query.isError,
		isLoading: query.isLoading,
		pendingKeys,
		preferences: query.data ?? [],
		togglePreference,
	};
}

export interface PushNotificationMessages {
	disabled?: string;
	disableFailed?: string;
	enabled?: string;
	enableFailed?: string;
	incompleteSubscription?: string;
	permissionRequired?: string;
	vapidNotConfigured?: string;
}

export interface PushNotificationsOptions {
	messages?: PushNotificationMessages;
	showToasts?: boolean;
}

export function usePushNotifications(options: PushNotificationsOptions = {}) {
	const { messages, showToasts = true } = options;
	const [pushSupport, setPushSupport] = useState<PushSupportState>("checking");
	const [permission, setPermission] =
		useState<NotificationPermission>("default");
	const [activeEndpoint, setActiveEndpoint] = useState<string | null>(null);
	const [isPushBusy, setIsPushBusy] = useState(false);

	const refreshPushStatus = useCallback(async () => {
		const supportsPush =
			typeof window !== "undefined" &&
			"serviceWorker" in navigator &&
			"PushManager" in window &&
			"Notification" in window;

		if (!supportsPush) {
			setPushSupport("unsupported");
			return;
		}

		setPermission(Notification.permission);

		if (!publicWebEnv.vapidPublicKey) {
			setPushSupport("unconfigured");
			return;
		}

		try {
			const registration = await navigator.serviceWorker.getRegistration("/");
			const subscription = registration
				? await registration.pushManager.getSubscription()
				: null;
			setActiveEndpoint(subscription?.endpoint ?? null);
		} catch {
			setActiveEndpoint(null);
		} finally {
			setPushSupport("ready");
		}
	}, []);

	useEffect(() => {
		void refreshPushStatus();
	}, [refreshPushStatus]);

	const runPushAction = async (
		action: () => Promise<void>,
		fallbackError: string
	) => {
		try {
			setIsPushBusy(true);
			await action();
		} catch (pushError) {
			if (showToasts) {
				toast.error(
					pushError instanceof Error ? pushError.message : fallbackError
				);
			}
		} finally {
			setIsPushBusy(false);
		}
	};

	const enablePush = async () => {
		const { vapidPublicKey } = publicWebEnv;
		if (!vapidPublicKey) {
			if (showToasts) {
				toast.error(
					messages?.vapidNotConfigured ??
						"VAPID public key is not configured for this environment"
				);
			}
			return;
		}

		await runPushAction(async () => {
			let currentPermission = Notification.permission;
			if (currentPermission === "default") {
				currentPermission = await Notification.requestPermission();
				setPermission(currentPermission);
			}

			if (currentPermission !== "granted") {
				if (showToasts) {
					toast.error(
						messages?.permissionRequired ??
							"Notification permission is required to enable browser push alerts"
					);
				}
				return;
			}

			const endpoint = await subscribeBrowserPush(
				vapidPublicKey,
				messages?.incompleteSubscription
			);
			setActiveEndpoint(endpoint);
			if (showToasts) {
				toast.success(
					messages?.enabled ??
						"Browser push notifications enabled for this device"
				);
			}
		}, messages?.enableFailed ?? "Failed to enable browser push notifications");
	};

	const disablePush = async () => {
		await runPushAction(async () => {
			await unsubscribeBrowserPush(activeEndpoint);
			setActiveEndpoint(null);
			if (showToasts) {
				toast.success(
					messages?.disabled ??
						"Browser push notifications disabled for this device"
				);
			}
		}, messages?.disableFailed ??
			"Failed to disable browser push notifications");
	};

	return {
		activeEndpoint,
		disablePush,
		enablePush,
		isPushBusy,
		permission,
		pushSupport,
	};
}
