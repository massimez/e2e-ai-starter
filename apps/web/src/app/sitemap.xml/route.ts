import { getServerSideSitemap } from "next-sitemap";
import { publicWebEnv } from "@/env";

export const dynamic = "force-static";

export function GET() {
	return getServerSideSitemap([
		{ loc: new URL("/", publicWebEnv.appUrl).href },
	]);
}
