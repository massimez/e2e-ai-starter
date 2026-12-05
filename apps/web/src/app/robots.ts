import type { MetadataRoute } from "next";
import { publicWebEnv } from "@/env";

export default function robots(): MetadataRoute.Robots {
	return {
		rules: {
			allow: "/",
			disallow: ["/dashboard", "/admin", "/settings", "/onboarding", "/api"],
			userAgent: "*",
		},
		sitemap: new URL("/sitemap.xml", publicWebEnv.appUrl).href,
	};
}
