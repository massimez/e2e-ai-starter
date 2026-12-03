import path from "node:path";
import bundleAnalyzer from "@next/bundle-analyzer";
import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const withBundleAnalyzer = bundleAnalyzer({
	enabled: process.env.ANALYZE === "true",
});
const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

const isProduction = process.env.NODE_ENV === "production";

const extraRemotePatterns: NonNullable<NextConfig["images"]>["remotePatterns"] =
	[];
for (const candidate of [process.env.S3_PUBLIC_URL, process.env.S3_ENDPOINT]) {
	if (candidate) {
		try {
			const parsed = new URL(candidate);
			if (parsed.protocol === "http:" || parsed.protocol === "https:") {
				extraRemotePatterns.push({
					hostname: parsed.hostname,
					port: parsed.port || undefined,
					protocol: parsed.protocol.slice(0, -1) as "http" | "https",
				});
			}
		} catch {
			// Ignore malformed optional image domain
		}
	}
}

const nextConfig: NextConfig = {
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
		const securityHeaders = [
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
			securityHeaders.push({
				key: "Strict-Transport-Security",
				value: "max-age=31536000; includeSubDomains",
			});
		}

		return [
			{
				source: "/(.*)",
				headers: securityHeaders,
			},
			{
				source: "/sw.js",
				headers: [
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

export default withBundleAnalyzer(withNextIntl(nextConfig));
