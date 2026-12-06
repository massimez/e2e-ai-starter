import { db } from "@workspace/db";
import * as schema from "@workspace/db/schema";
import { APP_CONFIG } from "@workspace/shared/config";
import {
	DEFAULT_LOCALE,
	LOCALE_COOKIE,
	localeSchema,
} from "@workspace/shared/locales";
import {
	logDebug,
	logError,
	logInfo,
	logWarning,
} from "@workspace/shared/logger";
import { ac, roles } from "@workspace/shared/permissions";
import { type BetterAuthPlugin, betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { admin, emailOTP, organization, twoFactor } from "better-auth/plugins";
import { eq } from "drizzle-orm";
import { env } from "../../env";
import {
	enqueueEmail,
	enqueueWorkspaceInvitationEmail,
} from "../../modules/email/queue";
import { resolveRecipientLocale } from "../../modules/email/recipient-locale";
import { runTenantCleanupHooks } from "../hooks";
import { redis } from "../redis/client";
import { createAuthCaptchaPlugin } from "./captcha";
import { createOrganizationLifecycleHooks } from "./organization-lifecycle";
import {
	authSecondaryKey,
	incrementFallbackCounter,
} from "./secondary-storage";

const orgLifecycle = createOrganizationLifecycleHooks(undefined, {
	onBeforeOrganizationDelete: async (organizationId) => {
		const members = await db
			.select({ userId: schema.member.userId })
			.from(schema.member)
			.where(eq(schema.member.organizationId, organizationId));
		const userIds = members.map((row) => row.userId);
		await runTenantCleanupHooks({
			deleteOrganizationKnowledge: true,
			organizationId,
			userIds,
		});
	},
	onMembershipLost: async ({ organizationId, userId }) => {
		await runTenantCleanupHooks({
			organizationId,
			userIds: [userId],
		});
	},
});

const captchaPlugin = createAuthCaptchaPlugin({
	allowedHostnames: env.TURNSTILE_ALLOWED_HOSTNAMES_LIST,
	secretKey: env.TURNSTILE_SECRET_KEY,
});

const disableBetterAuthAdminRoutesPlugin: BetterAuthPlugin = {
	hooks: {
		before: [
			{
				handler: createAuthMiddleware(() => {
					throw new APIError("FORBIDDEN", {
						message:
							"Direct Better Auth admin endpoints are disabled. Use /api/admin/* instead.",
					});
				}),
				matcher: (ctx) =>
					ctx.path === "/admin" || Boolean(ctx.path?.startsWith("/admin/")),
			},
		],
	},
	id: "disable-better-auth-admin-routes",
};

const disableEmailOtpSignInPlugin: BetterAuthPlugin = {
	hooks: {
		before: [
			{
				handler: createAuthMiddleware((ctx) => {
					if (ctx.path === "/sign-in/email-otp") {
						throw new APIError("FORBIDDEN", {
							message: "Passwordless email OTP sign-in is disabled.",
						});
					}
					if (
						ctx.path === "/email-otp/send-verification-otp" &&
						typeof ctx.body === "object" &&
						ctx.body !== null &&
						(ctx.body as { type?: unknown }).type === "sign-in"
					) {
						throw new APIError("FORBIDDEN", {
							message: "Passwordless email OTP sign-in is disabled.",
						});
					}
					return Promise.resolve();
				}),
				matcher: (ctx) =>
					ctx.path === "/sign-in/email-otp" ||
					ctx.path === "/email-otp/send-verification-otp",
			},
		],
	},
	id: "disable-email-otp-signin",
};

const BETTER_AUTH_PREFIX_REGEX = /^\[better-auth\]\s*/iu;

async function resolveUserEmailLocale(user: {
	email: string;
	locale?: unknown;
}) {
	const parsed = localeSchema.safeParse(user.locale);
	if (parsed.success) {
		return parsed.data;
	}
	return await resolveRecipientLocale(user.email);
}

function mapBetterAuthLogLevel(
	level: typeof env.LOG_LEVEL
): "debug" | "info" | "warn" | "error" {
	if (!level || level === "silent") {
		return "info";
	}
	return level;
}

async function runSecondaryStorageOp<T>(
	op: string,
	key: string,
	fallback: T | (() => T),
	fn: (scopedKey: string) => Promise<T>
): Promise<T> {
	try {
		return await fn(authSecondaryKey(key));
	} catch (error) {
		logError(`AuthSecondaryStorage:${op}`, error, {
			keyPrefix: key.slice(0, 12),
		});
		return typeof fallback === "function" ? (fallback as () => T)() : fallback;
	}
}

const GET_AND_DELETE_LUA = `
local value = redis.call("GET", KEYS[1])
if value then
	redis.call("DEL", KEYS[1])
end
return value
`;

const INCREMENT_WITH_TTL_LUA = `
local count = redis.call("INCR", KEYS[1])
if count == 1 and tonumber(ARGV[1]) and tonumber(ARGV[1]) > 0 then
	redis.call("EXPIRE", KEYS[1], tonumber(ARGV[1]))
end
return count
`;

export const auth = betterAuth({
	account: {
		encryptOAuthTokens: true,
	},
	advanced: {
		ipAddress: {
			ipAddressHeaders: ["x-resolved-client-ip"],
		},
	},
	baseURL: env.BETTER_AUTH_URL,
	logger: {
		disabled:
			env.LOG_LEVEL === "silent" || (env.NODE_ENV === "test" && !env.LOG_LEVEL),
		level: mapBetterAuthLogLevel(env.LOG_LEVEL),
		log(level, message, ...args) {
			const cleanMessage = message.replace(BETTER_AUTH_PREFIX_REGEX, "");
			const firstError = args.find((arg) => arg instanceof Error);
			const extraArgs = args.filter((arg) => !(arg instanceof Error));
			const metadata =
				extraArgs.length > 0 ? { details: extraArgs } : undefined;

			switch (level) {
				case "debug":
					logDebug("BetterAuth", cleanMessage, metadata);
					break;
				case "info":
					logInfo("BetterAuth", cleanMessage, metadata);
					break;
				case "warn":
					logWarning("BetterAuth", cleanMessage, metadata);
					break;
				case "error":
					logError("BetterAuth", firstError ?? cleanMessage, {
						...(firstError ? { message: cleanMessage } : {}),
						...metadata,
					});
					break;
				default:
					logInfo("BetterAuth", cleanMessage, metadata);
					break;
			}
		},
	},
	database: drizzleAdapter(db, {
		provider: "pg",
		schema: {
			account: schema.account,
			invitation: schema.invitation,
			member: schema.member,
			organization: schema.organization,
			organizationRole: schema.organizationRole,
			session: schema.session,
			twoFactor: schema.twoFactor,
			user: schema.user,
			verification: schema.verification,
		},
	}),
	databaseHooks: {
		session: orgLifecycle.sessionDatabaseHooks,
		user: {
			create: {
				before: (user, ctx) => {
					const cookieLocale = localeSchema.safeParse(
						ctx?.getCookie(LOCALE_COOKIE)
					).data;
					const existingLocale = localeSchema.safeParse(user.locale).data;
					const resolvedLocale =
						existingLocale && existingLocale !== DEFAULT_LOCALE
							? existingLocale
							: (cookieLocale ?? DEFAULT_LOCALE);
					if (resolvedLocale !== user.locale) {
						return Promise.resolve({
							data: { ...user, locale: resolvedLocale },
						});
					}
					return Promise.resolve(undefined);
				},
				after: async (createdUser) => {
					if (!createdUser.emailVerified) {
						return;
					}
					try {
						await enqueueEmail({
							locale: await resolveUserEmailLocale(createdUser),
							payload: { name: createdUser.name },
							subject: `Welcome to ${APP_CONFIG.name}!`,
							template: "welcome",
							to: createdUser.email,
						});
					} catch (error) {
						logError("Auth:WelcomeEmail", error, { userId: createdUser.id });
					}
				},
			},
			update: {
				before: (user) => {
					if (!("locale" in user) || user.locale === undefined) {
						return Promise.resolve(undefined);
					}
					if (localeSchema.safeParse(user.locale).success) {
						return Promise.resolve(undefined);
					}
					const { locale: _invalidLocale, ...rest } = user;
					return Promise.resolve({ data: rest });
				},
			},
		},
	},
	hooks: {
		after: orgLifecycle.after,
		before: orgLifecycle.before,
	},
	emailAndPassword: {
		enabled: true,
		requireEmailVerification: true,
		revokeSessionsOnPasswordReset: true,
		async sendResetPassword({ url, user }) {
			await enqueueEmail({
				locale: await resolveUserEmailLocale(user),
				payload: {
					name: user.name,
					url,
				},
				subject: "Reset your password",
				template: "reset-password",
				to: user.email,
			});
		},
	},
	emailVerification: {
		afterEmailVerification: async (verifiedUser) => {
			try {
				await enqueueEmail({
					locale: await resolveUserEmailLocale(verifiedUser),
					payload: { name: verifiedUser.name },
					subject: `Welcome to ${APP_CONFIG.name}!`,
					template: "welcome",
					to: verifiedUser.email,
				});
			} catch (error) {
				logError("Auth:WelcomeEmail", error, { userId: verifiedUser.id });
			}
		},
	},
	plugins: [
		admin(),
		twoFactor({
			issuer: APP_CONFIG.name,
		}),
		organization({
			ac,
			allowUserToCreateOrganization: true,
			dynamicAccessControl: {
				enabled: true,
			},
			organizationHooks: orgLifecycle.organizationHooks,
			organizationLimit: 5,
			roles,
			async sendInvitationEmail(data) {
				await enqueueWorkspaceInvitationEmail({
					corsOrigins: env.CORS_ORIGINS,
					email: data.email,
					invitationId: data.id,
					inviterName: data.inviter.user.name,
					organizationName: data.organization.name,
					role: data.role,
				});
			},
		}),
		emailOTP({
			disableSignUp: true,
			sendVerificationOnSignUp: true,
			storeOTP: "hashed",
			async sendVerificationOTP({ email, otp, type }, ctx) {
				if (type === "sign-in") {
					throw new APIError("FORBIDDEN", {
						message: "Passwordless email OTP sign-in is disabled.",
					});
				}
				await enqueueEmail({
					locale: await resolveRecipientLocale(
						email,
						ctx?.getCookie(LOCALE_COOKIE)
					),
					payload: { code: otp, type },
					subject: "Your Verification Code",
					template: "verification-otp",
					to: email,
				});
			},
		}),
		disableBetterAuthAdminRoutesPlugin,
		disableEmailOtpSignInPlugin,
		...(captchaPlugin ? [captchaPlugin] : []),
	],
	secondaryStorage: {
		delete: (key) =>
			runSecondaryStorageOp("delete", key, undefined, async (scopedKey) => {
				await redis.del(scopedKey);
			}),
		get: (key) =>
			runSecondaryStorageOp("get", key, null, (scopedKey) =>
				redis.get(scopedKey)
			),
		getAndDelete: (key) =>
			runSecondaryStorageOp("getAndDelete", key, null, async (scopedKey) => {
				const result = await redis.eval(GET_AND_DELETE_LUA, 1, scopedKey);
				return result ?? null;
			}),
		increment: (key, ttl) =>
			runSecondaryStorageOp(
				"increment",
				key,
				() => incrementFallbackCounter(authSecondaryKey(key), ttl),
				async (scopedKey) => {
					const raw = await redis.eval(
						INCREMENT_WITH_TTL_LUA,
						1,
						scopedKey,
						String(Math.max(0, Math.ceil(ttl)))
					);
					return typeof raw === "number" ? raw : Number(raw ?? 1);
				}
			),
		set: (key, value, ttl) =>
			runSecondaryStorageOp("set", key, undefined, async (scopedKey) => {
				const ttlSeconds =
					typeof ttl === "number" && Number.isFinite(ttl) ? Math.floor(ttl) : 0;
				if (ttlSeconds > 0) {
					await redis.set(scopedKey, value, "EX", ttlSeconds);
				} else {
					await redis.set(scopedKey, value);
				}
			}),
	},
	secret: env.BETTER_AUTH_SECRET,
	session: {
		cookieCache: {
			enabled: false,
		},
		expiresIn: env.SESSION_EXPIRES_IN_SECONDS,
		storeSessionInDatabase: true,
		updateAge: env.SESSION_UPDATE_AGE_SECONDS,
	},
	socialProviders: {
		...(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET
			? {
					google: {
						clientId: env.GOOGLE_CLIENT_ID,
						clientSecret: env.GOOGLE_CLIENT_SECRET,
						mapProfileToUser: (profile) => ({
							firstName: profile.given_name,
							lastName: profile.family_name,
						}),
					},
				}
			: {}),
	},
	trustedOrigins: Array.from(
		new Set([...env.CORS_ORIGINS, ...env.ADMIN_ORIGINS])
	),
	user: {
		additionalFields: {
			firstName: {
				required: false,
				type: "string",
			},
			lastName: {
				required: false,
				type: "string",
			},
			locale: {
				defaultValue: DEFAULT_LOCALE,
				required: false,
				type: "string",
				validator: {
					input: localeSchema,
				},
			},
		},
	},
});

export type Session = typeof auth.$Infer.Session;
export type User = (typeof auth.$Infer.Session)["user"];
export type Organization = typeof auth.$Infer.Organization;
