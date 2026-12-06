import {
	buildContentSecurityPolicy,
	hasSessionCookie,
} from "@workspace/web-core/security";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";

function isPublicAdminRoute(pathname: string): boolean {
	return pathname === "/sign-in" || pathname.startsWith("/sign-in/");
}

/**
 * Optimistic Next.js 16 proxy check for standalone Platform Backoffice routes + per-request nonce CSP.
 * Full cryptographic session & platform-admin role verification runs in `(backoffice)/layout.tsx`.
 */
export function proxy(request: NextRequest) {
	const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
	const cspHeader = buildContentSecurityPolicy({
		allowDevMinio: false,
		extraConnectOrigins: [process.env.NEXT_PUBLIC_API_URL],
		extraImageOrigins: [process.env.NEXT_PUBLIC_STORAGE_ORIGIN],
		isProduction: process.env.NODE_ENV === "production",
		nonce,
		turnstileEnabled: Boolean(
			process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim()
		),
	});

	const { pathname, search } = request.nextUrl;

	if (!(isPublicAdminRoute(pathname) || hasSessionCookie(request))) {
		const signInUrl = new URL("/sign-in", request.url);
		const targetPath = `${pathname}${search}`;
		if (targetPath && targetPath !== "/") {
			signInUrl.searchParams.set("callbackUrl", targetPath);
		}
		const response = NextResponse.redirect(signInUrl);
		response.headers.set("Content-Security-Policy", cspHeader);
		response.headers.set("X-Robots-Tag", "noindex, nofollow");
		return response;
	}

	const requestHeaders = new Headers(request.headers);
	requestHeaders.set("x-nonce", nonce);
	requestHeaders.set("Content-Security-Policy", cspHeader);

	const response = NextResponse.next({
		request: {
			headers: requestHeaders,
		},
	});
	response.headers.set("Content-Security-Policy", cspHeader);
	response.headers.set("X-Robots-Tag", "noindex, nofollow");
	return response;
}

export const config = {
	matcher: [
		{
			missing: [
				{ key: "next-router-prefetch", type: "header" },
				{ key: "purpose", type: "header", value: "prefetch" },
			],
			source:
				"/((?!api|_next/static|_next/image|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|txt|xml)$).*)",
		},
	],
};
