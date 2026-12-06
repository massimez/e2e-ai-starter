import path from "node:path";
import bundleAnalyzer from "@next/bundle-analyzer";
import { buildRemoteImagePatterns } from "@workspace/web-core/env";
import { buildBaseSecurityHeaders } from "@workspace/web-core/security";
import type { NextConfig } from "next";
import { PHASE_PRODUCTION_BUILD } from "next/constants";
import createNextIntlPlugin from "next-intl/plugin";
import { parsePublicAppOrigin } from "./src/env";

const withBundleAnalyzer = bundleAnalyzer({
	enabled: process.env.ANALYZE === "true",
});
const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

const isProduction = process.env.NODE_ENV === "production";
const noIndex = { key: "X-Robots-Tag", value: "noindex, nofollow" };

const extraRemotePatterns = buildRemoteImagePatterns([
	process.env.NEXT_PUBLIC_STORAGE_ORIGIN,
]);

const nextConfig: NextConfig = {
	experimental: {
		optimizePackageImports: ["@workspace/ui"],
	},
	output: "standalone",
	outputFileTracingRoot: path.join(import.meta.dirname, "../.."),
	trailingSlash: false,
	images: {
		remotePatterns: [
			{
				protocol: "https",
				hostname: "lh3.googleusercontent.com",
			},
			...extraRemotePatterns,
		],
	},
	async headers() {
		const securityHeaders = buildBaseSecurityHeaders(isProduction);

		return [
			{
				source: "/(.*)",
				headers: securityHeaders,
			},
			{
				source: "/api/:path*",
				headers: [noIndex],
			},
			{
				source: "/accept-invitation",
				headers: [noIndex],
			},
			{
				source: "/sw.js",
				headers: [
					noIndex,
					{
						key: "Cache-Control",
						value: "no-cache, no-store, must-revalidate",
					},
					{
						key: "Content-Type",
						value: "application/javascript; charset=utf-8",
					},
					{
						key: "Content-Security-Policy",
						value: "default-src 'none'; connect-src 'self'; script-src 'self'",
					},
				],
			},
			{
				source: "/offline.html",
				headers: [
					{
						key: "Content-Security-Policy",
						value:
							"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
					},
					{ key: "X-Robots-Tag", value: "noindex" },
				],
			},
		];
	},
	async redirects() {
		return [
			{
				source: "/dashboard/settings/:path*",
				destination: "/settings/workspace/:path*",
				permanent: true,
			},
			{
				source: "/account/settings/:path*",
				destination: "/settings/account/:path*",
				permanent: true,
			},
		];
	},
	async rewrites() {
		return [
			{
				source: "/settings/workspace/:path*",
				destination: "/dashboard/settings/:path*",
			},
		];
	},
};

export default function config(phase: string): NextConfig {
	if (phase === PHASE_PRODUCTION_BUILD) {
		parsePublicAppOrigin(process.env.NEXT_PUBLIC_APP_URL);
	}
	return withBundleAnalyzer(withNextIntl(nextConfig));
}
