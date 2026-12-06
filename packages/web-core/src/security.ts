import type { NextRequest } from "next/server";

export const SESSION_COOKIE_NAMES = [
	"better-auth.session_token",
	"__Secure-better-auth.session_token",
] as const;

const CLOUDFLARE_TURNSTILE_ORIGIN = "https://challenges.cloudflare.com";

export function extractOrigin(rawUrl: string | undefined): string | null {
	if (!rawUrl) {
		return null;
	}
	const parsed = URL.parse(rawUrl);
	if (
		!parsed ||
		(parsed.protocol !== "http:" && parsed.protocol !== "https:")
	) {
		return null;
	}
	return parsed.origin;
}

export function hasSessionCookie(request: NextRequest): boolean {
	return SESSION_COOKIE_NAMES.some((name) =>
		Boolean(request.cookies.get(name)?.value)
	);
}

export interface ContentSecurityPolicyOptions {
	allowDevMinio?: boolean;
	extraConnectOrigins?: ReadonlyArray<string | undefined>;
	extraImageOrigins?: ReadonlyArray<string | undefined>;
	isProduction: boolean;
	nonce: string;
	turnstileEnabled?: boolean;
}

export function buildContentSecurityPolicy({
	allowDevMinio = false,
	extraConnectOrigins = [],
	extraImageOrigins = [],
	isProduction,
	nonce,
	turnstileEnabled = false,
}: ContentSecurityPolicyOptions): string {
	const connectSources = new Set<string>(["'self'"]);
	const frameSources = new Set<string>(["'self'"]);
	const imageSources = new Set<string>([
		"'self'",
		"data:",
		"blob:",
		"https://lh3.googleusercontent.com",
	]);

	if (turnstileEnabled) {
		connectSources.add(CLOUDFLARE_TURNSTILE_ORIGIN);
		frameSources.add(CLOUDFLARE_TURNSTILE_ORIGIN);
	}

	for (const candidate of extraConnectOrigins) {
		const origin = extractOrigin(candidate);
		if (origin) {
			connectSources.add(origin);
		}
	}

	for (const candidate of extraImageOrigins) {
		const origin = extractOrigin(candidate);
		if (origin) {
			imageSources.add(origin);
		}
	}

	if (!isProduction) {
		connectSources.add("http://localhost:3001");
		if (allowDevMinio) {
			connectSources.add("http://localhost:9000");
			connectSources.add("http://127.0.0.1:9000");
			imageSources.add("http://localhost:9000");
			imageSources.add("http://127.0.0.1:9000");
		}
	}

	const scriptTurnstileSource = turnstileEnabled
		? ` ${CLOUDFLARE_TURNSTILE_ORIGIN}`
		: "";
	const scriptDirectives = isProduction
		? `'self' 'nonce-${nonce}' 'strict-dynamic'${scriptTurnstileSource}`
		: `'self' 'unsafe-inline' 'unsafe-eval'${scriptTurnstileSource}`;

	return [
		"default-src 'self'",
		`script-src ${scriptDirectives}`,
		"style-src 'self' 'unsafe-inline'",
		`img-src ${Array.from(imageSources).join(" ")}`,
		"font-src 'self' data:",
		`connect-src ${Array.from(connectSources).join(" ")}`,
		`frame-src ${Array.from(frameSources).join(" ")}`,
		"worker-src 'self'",
		"manifest-src 'self'",
		"object-src 'none'",
		"base-uri 'self'",
		"form-action 'self'",
		"frame-ancestors 'none'",
	].join("; ");
}

export function buildBaseSecurityHeaders(isProduction: boolean) {
	const headers = [
		{
			key: "Permissions-Policy",
			value: "camera=(), microphone=(), geolocation=()",
		},
		{
			key: "Referrer-Policy",
			value: "strict-origin-when-cross-origin",
		},
		{
			key: "X-Content-Type-Options",
			value: "nosniff",
		},
		{
			key: "X-Frame-Options",
			value: "DENY",
		},
		{
			key: "X-XSS-Protection",
			value: "0",
		},
	];

	if (isProduction) {
		headers.push({
			key: "Strict-Transport-Security",
			value: "max-age=31536000; includeSubDomains",
		});
	}

	return headers;
}
