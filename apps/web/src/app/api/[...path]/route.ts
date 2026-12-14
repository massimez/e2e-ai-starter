import { createApiProxyHandler } from "@workspace/web-core/api-proxy";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export const { DELETE, GET, HEAD, OPTIONS, PATCH, POST, PUT } =
	createApiProxyHandler({
		blockedPrefixes: ["/api/admin", "/api/auth/admin"],
	});
