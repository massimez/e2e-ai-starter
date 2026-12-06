import path from "node:path";
import {
	buildRemoteImagePatterns,
	parsePublicAppOrigin,
} from "@workspace/web-core/env";
import { buildBaseSecurityHeaders } from "@workspace/web-core/security";
import type { NextConfig } from "next";
import { PHASE_PRODUCTION_BUILD } from "next/constants";

const isProduction = process.env.NODE_ENV === "production";
const noIndex = { key: "X-Robots-Tag", value: "noindex, nofollow" };

const extraRemotePatterns = buildRemoteImagePatterns([
	process.env.NEXT_PUBLIC_STORAGE_ORIGIN,
]);

const nextConfig: NextConfig = {
	experimental: {
		optimizePackageImports: ["@workspace/ui"],
	},
	images: {
		remotePatterns: [
			{
				hostname: "lh3.googleusercontent.com",
				protocol: "https",
			},
			...extraRemotePatterns,
		],
	},
	output: "standalone",
	outputFileTracingRoot: path.join(import.meta.dirname, "../.."),
	trailingSlash: false,
	async headers() {
		return [
			{
				headers: [...buildBaseSecurityHeaders(isProduction), noIndex],
				source: "/(.*)",
			},
		];
	},
};

export default function config(phase: string): NextConfig {
	if (phase === PHASE_PRODUCTION_BUILD) {
		parsePublicAppOrigin(process.env.NEXT_PUBLIC_APP_URL);
	}
	return nextConfig;
}
