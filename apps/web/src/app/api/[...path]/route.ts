import { createApiProxyHandler } from "@workspace/web-core/api-proxy";
import { getInternalApiUrl } from "@/env";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export const { DELETE, GET, HEAD, OPTIONS, PATCH, POST, PUT } =
	createApiProxyHandler({
		blockedPrefixes: ["/api/admin"],
		getUpstreamUrl: getInternalApiUrl,
	});
