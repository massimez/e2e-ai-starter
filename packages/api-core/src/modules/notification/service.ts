import { lookup } from "node:dns/promises";
import { encryptSecretValue } from "@workspace/shared/crypto";
import { resolveSafePushEndpoint } from "@workspace/shared/network";
import {
	type OrganizationRoleName,
	parseMemberRoles,
	roleAllows,
	SYSTEM_ROLE_SLUGS,
} from "@workspace/shared/permissions";
import {
	NOTIFICATION_CATEGORIES,
	NOTIFICATION_CHANNELS,
	type NotificationJobData,
} from "@workspace/shared/queues";
import type { JobsOptions } from "bullmq";
import { env } from "../../env";
import { ValidationError } from "../../lib/errors";
import { enqueueNotification, enqueueNotificationsBulk } from "./queue";
import {
	drizzleNotificationRepository,
	type NotificationRepository,
} from "./repository";
import type {
	ListNotificationsQuery,
	PushSubscriptionInput,
	UpdatePreferenceInput,
} from "./schema";

export const pushEndpointResolver = {
	lookup: (hostname: string) => lookup(hostname, { all: true, verbatim: true }),
};

async function assertSafePushEndpoint(endpoint: string): Promise<void> {
	const resolved = await resolveSafePushEndpoint(
		endpoint,
		pushEndpointResolver.lookup
	);
	if (!resolved.ok) {
		throw new ValidationError(resolved.reason, {
			...(resolved.cause === undefined ? {} : { cause: resolved.cause }),
			code: resolved.code,
			field: "endpoint",
		});
	}
}

const EXPECTED_PREFERENCE_COUNT =
	NOTIFICATION_CATEGORIES.length * NOTIFICATION_CHANNELS.length;

function roleJsonAllows(
	rawPermissionJson: string,
	resource: string,
	action: string
): boolean {
	try {
		const parsed = JSON.parse(rawPermissionJson) as Record<
			string,
			readonly string[] | undefined
		>;
		return Boolean(parsed[resource]?.includes(action));
	} catch {
		return false;
	}
}

async function deletePushSubscription(
	repository: NotificationRepository,
	userId: string,
	endpoint: string
) {
	await repository.deletePushSubscription(userId, endpoint);
	return { success: true };
}

async function hasPushSubscription(
	repository: NotificationRepository,
	userId: string,
	endpoint: string
) {
	return await repository.hasPushSubscription(userId, endpoint);
}

async function getPreferences(
	repository: NotificationRepository,
	userId: string
) {
	const existing = await repository.findPreferences(userId);
	if (existing.length >= EXPECTED_PREFERENCE_COUNT) {
		return existing;
	}

	const existingKeys = new Set(
		existing.map((pref) => `${pref.category}:${pref.channel}`)
	);
	const missingDefaults = NOTIFICATION_CATEGORIES.flatMap((category) =>
		NOTIFICATION_CHANNELS.filter(
			(channel) => !existingKeys.has(`${category}:${channel}`)
		).map((channel) => ({
			category,
			channel,
			enabled: true,
			userId,
		}))
	);

	if (missingDefaults.length === 0) {
		return existing;
	}

	await repository.insertMissingPreferences(missingDefaults);
	return await repository.findPreferences(userId);
}

async function getUnreadCount(
	repository: NotificationRepository,
	userId: string
): Promise<number> {
	return await repository.countUnread(userId);
}

async function getUserNotifications(
	repository: NotificationRepository,
	userId: string,
	query: ListNotificationsQuery
) {
	const isUnreadOnly = query.unreadOnly === "true";

	const [{ items, total }, unreadCount] = await Promise.all([
		repository.listUserNotifications({
			limit: query.limit,
			offset: query.offset,
			unreadOnly: isUnreadOnly,
			userId,
		}),
		isUnreadOnly ? Promise.resolve(null) : repository.countUnread(userId),
	]);

	return {
		items,
		pagination: {
			hasMore: query.offset + items.length < total,
			limit: query.limit,
			offset: query.offset,
			total,
		},
		unreadCount: unreadCount ?? total,
	};
}

async function markAllAsRead(
	repository: NotificationRepository,
	userId: string
) {
	await repository.markAllAsRead(userId, new Date());
	return { success: true };
}

async function markAsRead(
	repository: NotificationRepository,
	userId: string,
	notificationId: string
) {
	return await repository.markAsRead(userId, notificationId, new Date());
}

async function savePushSubscription(
	repository: NotificationRepository,
	userId: string,
	input: PushSubscriptionInput
) {
	await assertSafePushEndpoint(input.endpoint);
	const encryptedInput: PushSubscriptionInput = {
		...input,
		keys: {
			auth: encryptSecretValue(input.keys.auth, env.ENCRYPTION_SECRET),
			p256dh: encryptSecretValue(input.keys.p256dh, env.ENCRYPTION_SECRET),
		},
	};
	return await repository.upsertPushSubscription({
		input: encryptedInput,
		updatedAt: new Date(),
		userId,
	});
}

export interface SendNotificationOptions {
	/** Optional deduplication key; falls back to `payload.idempotencyKey`. */
	readonly dedupeKey?: string;
	/** Optional TTL in ms after which the same `dedupeKey` may be sent again. */
	readonly dedupeTtlMs?: number;
	readonly jobsOptions?: JobsOptions;
}

export interface SendNotificationResult {
	readonly deduplicated: boolean;
	readonly enqueued: boolean;
}

function resolveDedupeKey(
	explicitKey: string | undefined,
	idempotencyKey: string | undefined
): string | undefined {
	const trimmed = (explicitKey ?? idempotencyKey)?.trim();
	return trimmed ? trimmed : undefined;
}

function computeDedupeExpiry(
	ttlMs: number | undefined,
	now: Date
): Date | null {
	if (ttlMs === undefined || ttlMs <= 0) {
		return null;
	}
	return new Date(now.getTime() + ttlMs);
}

async function releaseClaimsSafely(
	repository: NotificationRepository,
	claims: ReadonlyArray<{ dedupeKey: string; userId: string }>
): Promise<void> {
	if (claims.length === 0) {
		return;
	}
	try {
		await repository.releaseDedupeEntries(claims);
	} catch {
		// Best-effort rollback so the original enqueue error is never masked.
	}
}

async function hasBeenSent(
	repository: NotificationRepository,
	userId: string,
	dedupeKey: string
): Promise<boolean> {
	const key = dedupeKey.trim();
	if (!key) {
		return false;
	}
	return await repository.hasBeenSent(userId, key);
}

async function findSentDedupeKeys(
	repository: NotificationRepository,
	userId: string,
	dedupeKeys: readonly string[]
): Promise<Set<string>> {
	const cleaned = dedupeKeys
		.map((key) => key.trim())
		.filter((key) => key.length > 0);
	if (cleaned.length === 0) {
		return new Set();
	}
	return await repository.findSentDedupeKeys(userId, cleaned);
}

async function sendNotification(
	repository: NotificationRepository,
	payload: NotificationJobData,
	options: SendNotificationOptions = {}
): Promise<SendNotificationResult> {
	const dedupeKey = resolveDedupeKey(options.dedupeKey, payload.idempotencyKey);
	let claimed: Array<{ dedupeKey: string; userId: string }> = [];

	if (dedupeKey) {
		const now = new Date();
		claimed = await repository.claimDedupeEntries(
			[
				{
					dedupeKey,
					expiresAt: computeDedupeExpiry(options.dedupeTtlMs, now),
					organizationId: payload.organizationId ?? null,
					userId: payload.userId,
				},
			],
			now
		);
		if (claimed.length === 0) {
			return { deduplicated: true, enqueued: false };
		}
	}

	try {
		await enqueueNotification(
			{
				...payload,
				...(dedupeKey
					? { idempotencyKey: payload.idempotencyKey ?? dedupeKey }
					: {}),
			},
			options.jobsOptions
		);
		return { deduplicated: false, enqueued: true };
	} catch (error) {
		await releaseClaimsSafely(repository, claimed);
		throw error;
	}
}

async function sendToOrganizationAdmins(
	repository: NotificationRepository,
	organizationId: string,
	payload: Omit<NotificationJobData, "userId">,
	options: Pick<SendNotificationOptions, "dedupeKey" | "dedupeTtlMs"> = {}
) {
	const { customRoles, members } =
		await repository.findOrganizationMembersAndRoles(organizationId);

	const eligibleSet = new Set<string>(
		SYSTEM_ROLE_SLUGS.filter((slug: OrganizationRoleName) =>
			roleAllows(slug, "notification", "manage")
		)
	);
	for (const customRole of customRoles) {
		if (roleJsonAllows(customRole.permission, "notification", "manage")) {
			eligibleSet.add(customRole.role.trim().toLowerCase());
		}
	}

	const adminUserIds = new Set<string>();
	for (const orgMember of members) {
		const memberRoles = parseMemberRoles(orgMember.role).map((role) =>
			role.trim().toLowerCase()
		);
		if (
			memberRoles.includes("owner") ||
			memberRoles.some((role) => eligibleSet.has(role))
		) {
			adminUserIds.add(orgMember.userId);
		}
	}

	const targetOrgId = payload.organizationId ?? organizationId;
	const dedupeKey = resolveDedupeKey(options.dedupeKey, payload.idempotencyKey);
	let recipientIds = Array.from(adminUserIds);
	let claimed: Array<{ dedupeKey: string; userId: string }> = [];

	if (dedupeKey && recipientIds.length > 0) {
		const now = new Date();
		const expiresAt = computeDedupeExpiry(options.dedupeTtlMs, now);
		claimed = await repository.claimDedupeEntries(
			recipientIds.map((userId) => ({
				dedupeKey,
				expiresAt,
				organizationId: targetOrgId,
				userId,
			})),
			now
		);
		recipientIds = claimed.map((entry) => entry.userId);
	}

	if (recipientIds.length === 0) {
		return;
	}

	try {
		await enqueueNotificationsBulk(
			recipientIds.map((userId) => ({
				data: {
					...payload,
					...(dedupeKey
						? { idempotencyKey: payload.idempotencyKey ?? dedupeKey }
						: {}),
					organizationId: targetOrgId,
					userId,
				},
			}))
		);
	} catch (error) {
		await releaseClaimsSafely(repository, claimed);
		throw error;
	}
}

async function updatePreference(
	repository: NotificationRepository,
	userId: string,
	input: UpdatePreferenceInput
) {
	return await repository.upsertPreference({
		category: input.category,
		channel: input.channel,
		enabled: input.enabled,
		updatedAt: new Date(),
		userId,
	});
}

/**
 * Builds the notification domain service backed by the given repository.
 */
export function createNotificationService(
	repository: NotificationRepository = drizzleNotificationRepository
) {
	return {
		deletePushSubscription: deletePushSubscription.bind(null, repository),

		findSentDedupeKeys: findSentDedupeKeys.bind(null, repository),

		getPreferences: getPreferences.bind(null, repository),

		getUnreadCount: getUnreadCount.bind(null, repository),

		getUserNotifications: getUserNotifications.bind(null, repository),

		hasBeenSent: hasBeenSent.bind(null, repository),

		hasPushSubscription: hasPushSubscription.bind(null, repository),

		markAllAsRead: markAllAsRead.bind(null, repository),

		markAsRead: markAsRead.bind(null, repository),

		savePushSubscription: savePushSubscription.bind(null, repository),

		sendNotification: sendNotification.bind(null, repository),

		sendToOrganizationAdmins: sendToOrganizationAdmins.bind(null, repository),

		updatePreference: updatePreference.bind(null, repository),
	};
}

export const notificationService = createNotificationService();
