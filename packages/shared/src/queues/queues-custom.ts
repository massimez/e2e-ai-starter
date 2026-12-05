/**
 * Project-owned BullMQ queue contracts and notification categories.
 *
 * Define custom queue names, Zod job schemas, and notification categories
 * here so `packages/shared/src/queues/queues.ts` stays clean for upstream merges.
 * Everything exported here is re-exported by `@workspace/shared/queues`.
 */
export const CUSTOM_NOTIFICATION_CATEGORIES = [] as const;
