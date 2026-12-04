import { APP_CONFIG } from "@workspace/shared/config";
import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
	return {
		background_color: "#09090b",
		description: APP_CONFIG.description,
		display: "standalone",
		icons: [
			{ sizes: "192x192", src: "/pwa/icon-192.png", type: "image/png" },
			{ sizes: "512x512", src: "/pwa/icon-512.png", type: "image/png" },
			{
				purpose: "maskable",
				sizes: "512x512",
				src: "/pwa/icon-maskable-512.png",
				type: "image/png",
			},
		],
		id: "/",
		lang: "en",
		name: APP_CONFIG.name,
		scope: "/",
		short_name: APP_CONFIG.name,
		start_url: "/dashboard",
		theme_color: "#09090b",
	};
}
