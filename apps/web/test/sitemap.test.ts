import { expect, test } from "bun:test";
import robots from "../src/app/robots";
import { GET } from "../src/app/sitemap.xml/route";
import { publicWebEnv } from "../src/env";

test("sitemap publishes only the public homepage on the configured origin", async () => {
	const response = await GET();
	const xml = await response.text();
	const locations = [...xml.matchAll(/<loc>(?<location>[^<]+)<\/loc>/gu)].map(
		(match) => match.groups?.location
	);

	expect(response.status).toBe(200);
	expect(response.headers.get("content-type")).toContain("xml");
	expect(locations).toEqual([new URL("/", publicWebEnv.appUrl).href]);
	expect(xml).not.toContain("<lastmod>");
	expect(robots().sitemap).toBe(
		new URL("/sitemap.xml", publicWebEnv.appUrl).href
	);
});
