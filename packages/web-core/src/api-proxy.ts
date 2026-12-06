import type { NextRequest } from "next/server";
import { getInternalApiUrl } from "./env";

const HOP_BY_HOP_HEADERS = new Set([
	"connection",
	"keep-alive",
	"proxy-authenticate",
	"proxy-authorization",
	"te",
	"trailers",
	"transfer-encoding",
	"upgrade",
]);

const STRIPPED_REQUEST_HEADERS = new Set([
	...HOP_BY_HOP_HEADERS,
	"accept-encoding",
	"content-length",
	"host",
	"x-resolved-client-ip",
]);

const STRIPPED_RESPONSE_HEADERS = new Set([
	...HOP_BY_HOP_HEADERS,
	"content-encoding",
	"content-length",
	"set-cookie",
]);

function isStrippedResponseHeader(lowerKey: string): boolean {
	return (
		STRIPPED_RESPONSE_HEADERS.has(lowerKey) ||
		lowerKey.startsWith("access-control-")
	);
}

function parseHttpOrigin(rawUrl: string): string | null {
	const parsed = URL.parse(rawUrl);
	if (
		!parsed ||
		(parsed.protocol !== "http:" && parsed.protocol !== "https:")
	) {
		return null;
	}
	return parsed.origin;
}

function isAllowedSameOriginRequest(
	request: NextRequest,
	incomingUrl: URL,
	extraAllowedOrigins: readonly string[] = []
): boolean {
	if (request.method.toUpperCase() === "OPTIONS") {
		return false;
	}

	const secFetchSite = request.headers.get("sec-fetch-site");
	if (
		secFetchSite !== null &&
		secFetchSite !== "same-origin" &&
		secFetchSite !== "none"
	) {
		return false;
	}

	const allowed = new Set<string>([incomingUrl.origin]);
	for (const candidate of extraAllowedOrigins) {
		const origin = parseHttpOrigin(candidate);
		if (origin) {
			allowed.add(origin);
		}
	}

	const originHeader = request.headers.get("origin");
	if (originHeader !== null) {
		return allowed.has(originHeader);
	}

	const refererHeader = request.headers.get("referer");
	if (refererHeader !== null) {
		const refererOrigin = parseHttpOrigin(refererHeader);
		return Boolean(refererOrigin && allowed.has(refererOrigin));
	}

	return true;
}

const TRAILING_COLON_PATTERN = /:$/u;
const TRAILING_SLASHES_PATTERN = /\/+$/u;
const FORBIDDEN_RAW_PATH_PATTERN = /%(?:2f|5c|00|25)|\\/iu;
// biome-ignore lint/suspicious/noControlCharactersInRegex: Explicitly reject ASCII control characters in decoded proxy path segments.
const CONTROL_CHAR_PATTERN = /[\u0000-\u001f\u007f]/u;

type DuplexRequestInit = RequestInit & { duplex?: "half" };

interface CanonicalProxyPath {
	canonicalPath: string;
	encodedPath: string;
}

function canonicalizeProxyPath(rawPathname: string): CanonicalProxyPath | null {
	if (
		!rawPathname.startsWith("/") ||
		FORBIDDEN_RAW_PATH_PATTERN.test(rawPathname)
	) {
		return null;
	}

	const trimmed =
		rawPathname.length > 1
			? rawPathname.replace(TRAILING_SLASHES_PATTERN, "")
			: rawPathname;

	if (trimmed === "/" || trimmed === "") {
		return { canonicalPath: "/", encodedPath: "/" };
	}

	const rawSegments = trimmed.slice(1).split("/");
	const decodedSegments: string[] = [];

	for (const segment of rawSegments) {
		if (!segment) {
			return null;
		}
		let decoded: string;
		try {
			decoded = decodeURIComponent(segment);
		} catch {
			return null;
		}
		if (
			!decoded ||
			decoded === "." ||
			decoded === ".." ||
			decoded.includes("/") ||
			decoded.includes("\\") ||
			CONTROL_CHAR_PATTERN.test(decoded)
		) {
			return null;
		}
		decodedSegments.push(decoded);
	}

	return {
		canonicalPath: `/${decodedSegments.join("/")}`,
		encodedPath: `/${decodedSegments.map((segment) => encodeURIComponent(segment)).join("/")}`,
	};
}

function normalizePrefix(prefix: string): string {
	return prefix.replace(TRAILING_SLASHES_PATTERN, "");
}

function matchesPrefix(pathname: string, prefix: string): boolean {
	const normalized = normalizePrefix(prefix);
	return pathname === normalized || pathname.startsWith(`${normalized}/`);
}

function isAllowedProxyPath(
	canonicalPath: string,
	options: {
		allowedPrefixes?: readonly string[];
		blockedPrefixes?: readonly string[];
	}
): boolean {
	const lowerPath = canonicalPath.toLowerCase();
	if (
		options.blockedPrefixes?.some((prefix) =>
			matchesPrefix(lowerPath, prefix.toLowerCase())
		)
	) {
		return false;
	}
	if (options.allowedPrefixes && options.allowedPrefixes.length > 0) {
		return options.allowedPrefixes.some((prefix) =>
			matchesPrefix(canonicalPath, prefix)
		);
	}
	return true;
}

function buildUpstreamHeaders(request: NextRequest, incomingUrl: URL): Headers {
	const headers = new Headers();
	for (const [key, value] of request.headers) {
		if (!STRIPPED_REQUEST_HEADERS.has(key.toLowerCase())) {
			headers.append(key, value);
		}
	}

	const originalHost = request.headers.get("host");
	if (originalHost && !headers.has("x-forwarded-host")) {
		headers.set("x-forwarded-host", originalHost);
	}
	if (!headers.has("x-forwarded-proto")) {
		headers.set(
			"x-forwarded-proto",
			incomingUrl.protocol.replace(TRAILING_COLON_PATTERN, "")
		);
	}

	return headers;
}

function buildDownstreamHeaders(upstreamHeaders: Headers): Headers {
	const headers = new Headers();
	for (const [key, value] of upstreamHeaders) {
		const lowerKey = key.toLowerCase();
		if (isStrippedResponseHeader(lowerKey)) {
			continue;
		}
		headers.append(key, value);
	}

	const setCookies =
		typeof upstreamHeaders.getSetCookie === "function"
			? upstreamHeaders.getSetCookie()
			: [];
	if (setCookies.length > 0) {
		for (const cookie of setCookies) {
			headers.append("set-cookie", cookie);
		}
	} else {
		const fallbackCookie = upstreamHeaders.get("set-cookie");
		if (fallbackCookie) {
			headers.append("set-cookie", fallbackCookie);
		}
	}

	return headers;
}

export interface ApiProxyHandlerOptions {
	allowedOrigins?: readonly string[];
	allowedPrefixes?: readonly string[];
	blockedPrefixes?: readonly string[];
	enforceSameOrigin?: boolean;
	getUpstreamUrl?: () => string;
}

export function createApiProxyHandler(options: ApiProxyHandlerOptions = {}) {
	const getUpstreamUrl = options.getUpstreamUrl ?? getInternalApiUrl;

	async function proxyApiRequest(request: NextRequest): Promise<Response> {
		const incomingUrl = new URL(request.url);
		if (
			options.enforceSameOrigin &&
			!isAllowedSameOriginRequest(request, incomingUrl, options.allowedOrigins)
		) {
			return Response.json(
				{
					error: {
						message: "Cross-origin requests are not allowed",
						name: "ForbiddenError",
					},
					success: false,
				},
				{ status: 403 }
			);
		}

		const canonical = canonicalizeProxyPath(incomingUrl.pathname);
		if (!(canonical && isAllowedProxyPath(canonical.canonicalPath, options))) {
			return Response.json(
				{
					error: {
						message: "API route not found",
						name: "NotFound",
					},
					success: false,
				},
				{ status: 404 }
			);
		}

		const upstreamBase = getUpstreamUrl().replace(TRAILING_SLASHES_PATTERN, "");
		const targetUrl = `${upstreamBase}${canonical.encodedPath}${incomingUrl.search}`;

		const init: DuplexRequestInit = {
			headers: buildUpstreamHeaders(request, incomingUrl),
			method: request.method,
			redirect: "manual",
			signal: request.signal,
		};

		if (request.method !== "GET" && request.method !== "HEAD" && request.body) {
			init.body = request.body;
			init.duplex = "half";
		}

		try {
			const upstream = await fetch(targetUrl, init);
			const isNullBodyStatus =
				upstream.status === 204 ||
				upstream.status === 205 ||
				upstream.status === 304;
			return new Response(isNullBodyStatus ? null : upstream.body, {
				headers: buildDownstreamHeaders(upstream.headers),
				status: upstream.status,
				statusText: upstream.statusText,
			});
		} catch {
			if (request.signal.aborted) {
				return new Response(null, { status: 499 });
			}
			return Response.json(
				{
					error: {
						message: "Upstream API service is unavailable",
						name: "BadGatewayError",
					},
					success: false,
				},
				{ status: 502 }
			);
		}
	}

	return {
		DELETE: proxyApiRequest,
		GET: proxyApiRequest,
		HEAD: proxyApiRequest,
		OPTIONS: proxyApiRequest,
		PATCH: proxyApiRequest,
		POST: proxyApiRequest,
		PUT: proxyApiRequest,
	};
}
