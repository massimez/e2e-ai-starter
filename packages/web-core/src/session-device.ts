const devicePatterns: ReadonlyArray<{
	browser?: string;
	os?: string;
	pattern: RegExp;
	type?: "mobile" | "tablet";
}> = [
	{ browser: "Edge", pattern: /Edg(?:e|A|iOS)?\//iu },
	{ browser: "Samsung Internet", pattern: /SamsungBrowser\//iu },
	{ browser: "Opera", pattern: /(?:OPR|OPiOS)\//iu },
	{ browser: "Firefox", pattern: /(?:Firefox|FxiOS)\//iu },
	{ browser: "Chrome", pattern: /(?:Chrome|CriOS|Chromium)\//iu },
	{ browser: "Safari", pattern: /Safari\//iu },
	{ os: "iPad", pattern: /iPad|Macintosh.*Mobile/iu, type: "tablet" },
	{ os: "iPhone", pattern: /iPhone|iPod/iu, type: "mobile" },
	{ os: "Android", pattern: /Android/iu },
	{ os: "Windows", pattern: /Windows/iu },
	{ os: "ChromeOS", pattern: /CrOS/iu },
	{ os: "macOS", pattern: /Macintosh|Mac OS X/iu },
	{ os: "Linux", pattern: /Linux/iu },
	{ pattern: /Tablet|Kindle|Silk\//iu, type: "tablet" },
	{ pattern: /Mobile/iu, type: "mobile" },
];

export function parseSessionDevice(userAgent?: string | null) {
	const ua = userAgent ?? "";
	const matches = devicePatterns.filter(({ pattern }) => pattern.test(ua));
	const browser = matches.find((match) => match.browser)?.browser;
	const os = matches.find((match) => match.os)?.os;
	const type =
		matches.find((match) => match.type)?.type ??
		((os === "Android" ? "tablet" : "desktop") as
			| "desktop"
			| "mobile"
			| "tablet");
	return {
		browser,
		label: [browser, os].filter(Boolean).join(" on ") || "Unknown device",
		os,
		type,
	};
}
