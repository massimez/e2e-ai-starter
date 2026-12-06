import { createApiProxyHandler } from "@workspace/web-core/api-proxy";
import { getInternalApiUrl } from "@workspace/web-core/env";
import { publicAdminEnv } from "@/public-env";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const ADMIN_ALLOWED_PROXY_PREFIXES = [
	"/api/admin",
	"/api/auth/get-session",
	"/api/auth/sign-in/email",
	"/api/auth/sign-out",
	"/api/auth/two-factor",
	"/api/auth/forget-password/email-otp",
	"/api/auth/email-otp/request-password-reset",
	"/api/auth/email-otp/reset-password",
	"/api/auth/email-otp/verify-email",
	"/api/auth/email-otp/send-verification-otp",
	"/api/auth/change-password",
	"/api/auth/list-sessions",
	"/api/auth/revoke-session",
	"/api/auth/revoke-other-sessions",
	"/api/health",
] as const;

export const { DELETE, GET, HEAD, OPTIONS, PATCH, POST, PUT } =
	createApiProxyHandler({
		allowedOrigins: [publicAdminEnv.appUrl],
		allowedPrefixes: ADMIN_ALLOWED_PROXY_PREFIXES,
		enforceSameOrigin: true,
		getUpstreamUrl: getInternalApiUrl,
	});
