export interface RemoteImagePattern {
	hostname: string;
	port?: string;
	protocol: "http" | "https";
}

export function parsePublicAppOrigin(value: string | undefined): string {
	const url = value ? URL.parse(value) : null;
	if (
		!url ||
		(url.protocol !== "http:" && url.protocol !== "https:") ||
		url.pathname !== "/" ||
		url.search ||
		url.hash ||
		url.username ||
		url.password
	) {
		throw new Error("NEXT_PUBLIC_APP_URL must be an absolute HTTP(S) origin");
	}
	return url.origin;
}

export function resolvePublicAppOrigin(
	value: string | undefined,
	fallback: string
): string {
	const candidate = value || fallback;
	const parsed = URL.parse(candidate);
	if (parsed && (parsed.protocol === "http:" || parsed.protocol === "https:")) {
		return parsed.origin;
	}
	return fallback;
}

const TRAILING_SLASHES_PATTERN = /\/+$/u;

export function getInternalApiUrl(): string {
	const raw =
		process.env.INTERNAL_API_URL ||
		process.env.NEXT_PUBLIC_API_URL ||
		"http://localhost:3001";
	return raw.replace(TRAILING_SLASHES_PATTERN, "");
}

export function buildRemoteImagePatterns(
	candidates: ReadonlyArray<string | undefined>
): RemoteImagePattern[] {
	const seen = new Set<string>();
	const patterns: RemoteImagePattern[] = [];

	for (const candidate of candidates) {
		if (!candidate) {
			continue;
		}
		const parsed = URL.parse(candidate);
		if (
			!parsed ||
			(parsed.protocol !== "http:" && parsed.protocol !== "https:")
		) {
			continue;
		}
		const protocol = parsed.protocol.slice(0, -1) as "http" | "https";
		const port = parsed.port || undefined;
		const key = `${protocol}://${parsed.hostname}:${port ?? ""}`;
		if (seen.has(key)) {
			continue;
		}
		seen.add(key);
		patterns.push({
			hostname: parsed.hostname,
			port,
			protocol,
		});
	}

	return patterns;
}
