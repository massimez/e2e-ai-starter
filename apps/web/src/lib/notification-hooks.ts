"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
	NotificationCategory,
	NotificationChannel,
} from "@workspace/shared/queues";
import { client, parseApiResponse } from "@workspace/web-core/api-client";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { publicWebEnv } from "@/public-env";
import { useSession } from "./auth-client";
import {
	getRegisteredBrowserPushEndpoint,
	subscribeBrowserPush,
	unsubscribeBrowserPush,
} from "./browser-push";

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

function notificationPrefsQueryKey(userId: string | undefined) {
	return ["notifications", "preferences", userId ?? "anon"] as const;
}

export interface NotificationPreferencesOptions {
	messages?: {
		updateError?: string;
	};
	showToasts?: boolean;
}

function useUpdateNotificationPreference(
	queryClient: ReturnType<typeof useQueryClient>,
	queryKey: ReturnType<typeof notificationPrefsQueryKey>,
	setPendingKeys: React.Dispatch<React.SetStateAction<ReadonlySet<string>>>,
	showToasts: boolean,
	updateErrorMessage: string
) {
	return useMutation({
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
				queryKey,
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
}

export function useNotificationPreferences(
	options: NotificationPreferencesOptions = {}
) {
	const showToasts = options.showToasts ?? true;
	const updateErrorMessage =
		options.messages?.updateError ?? "Failed to update notification preference";
	const queryClient = useQueryClient();
	const session = useSession();
	const userId = session.data?.user?.id;
	const queryKey = notificationPrefsQueryKey(userId);
	const [pendingKeys, setPendingKeys] = useState<ReadonlySet<string>>(
		() => new Set()
	);

	const query = useQuery({
		enabled: Boolean(userId),
		queryFn: async () => {
			const res = await client.api.notifications.preferences.$get();
			return parseApiResponse<NotificationPreferenceRecord[]>(res);
		},
		queryKey,
	});

	const updateMutation = useUpdateNotificationPreference(
		queryClient,
		queryKey,
		setPendingKeys,
		showToasts,
		updateErrorMessage
	);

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

function usePushRegistration(
	userId: string | undefined,
	isSessionPending: boolean
) {
	const [pushSupport, setPushSupport] = useState<PushSupportState>("checking");
	const [permission, setPermission] =
		useState<NotificationPermission>("default");
	const [registration, setRegistration] = useState<{
		endpoint: string;
		userId: string;
	} | null>(null);
	const activeEndpoint =
		registration?.userId === userId ? (registration?.endpoint ?? null) : null;

	useEffect(() => {
		if (isSessionPending) {
			return;
		}

		let cancelled = false;
		const refreshPushStatus = async () => {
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

			const endpoint = userId
				? await getRegisteredBrowserPushEndpoint().catch(() => {
						console.warn("Could not check browser push registration");
						return null;
					})
				: null;
			if (!cancelled) {
				setRegistration(endpoint && userId ? { endpoint, userId } : null);
				setPushSupport("ready");
			}
		};

		void refreshPushStatus();
		return () => {
			cancelled = true;
		};
	}, [isSessionPending, userId]);
	return {
		activeEndpoint,
		permission,
		pushSupport: isSessionPending ? ("checking" as const) : pushSupport,
		setPermission,
		setRegistration,
	};
}

async function enableBrowserPush({
	messages,
	showToasts,
	userId,
	runPushAction,
	setPermission,
	setRegistration,
}: {
	messages?: PushNotificationMessages;
	showToasts: boolean;
	userId?: string;
	runPushAction: (
		action: () => Promise<void>,
		fallbackError: string
	) => Promise<void>;
	setPermission: (permission: NotificationPermission) => void;
	setRegistration: (registration: { endpoint: string; userId: string }) => void;
}) {
	if (!userId) {
		return;
	}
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
		setRegistration({ endpoint, userId });
		if (showToasts) {
			toast.success(
				messages?.enabled ??
					"Browser push notifications enabled for this device"
			);
		}
	}, messages?.enableFailed ?? "Failed to enable browser push notifications");
}

export function usePushNotifications(options: PushNotificationsOptions = {}) {
	const { messages, showToasts = true } = options;
	const { data, isPending } = useSession();
	const userId = data?.user.id;
	const {
		activeEndpoint,
		permission,
		pushSupport,
		setPermission,
		setRegistration,
	} = usePushRegistration(userId, isPending);
	const [isPushBusy, setIsPushBusy] = useState(false);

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

	const enablePush = () =>
		enableBrowserPush({
			messages,
			showToasts,
			userId,
			runPushAction,
			setPermission,
			setRegistration,
		});

	const disablePush = async () => {
		await runPushAction(async () => {
			await unsubscribeBrowserPush(activeEndpoint);
			setRegistration(null);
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
