import type { AppType } from "@workspace/api/hc";
import { hc } from "hono/client";
import { getInternalApiUrl } from "./env";

const DEFAULT_TIMEOUT_MS = 15_000;
const WORKFLOW_TIMEOUT_MS = 60_000;

export interface ApiErrorIssue {
	code: string;
	message: string;
	path: Array<string | number>;
}

export class ApiError extends Error {
	readonly code?: string;
	readonly issues?: ApiErrorIssue[];
	readonly status: number;

	constructor(
		message: string,
		status: number,
		name = "ApiError",
		issues?: ApiErrorIssue[],
		code?: string
	) {
		super(message);
		this.name = name;
		this.status = status;
		this.issues = issues;
		this.code = code;
	}
}

function getBrowserApiBaseUrl(getServerBaseUrl: () => string): string {
	if (typeof window !== "undefined") {
		// Next.js proxies /api/* -> Hono backend at runtime on same origin
		return window.location.origin;
	}
	return getServerBaseUrl();
}

function noop(): void {
	/* intentional no-op fallback */
}

function combineSignals(
	userSignal: AbortSignal | null | undefined,
	timeoutMs: number
): { cleanup: () => void; signal: AbortSignal } {
	const timeoutSignal = AbortSignal.timeout(timeoutMs);
	if (!userSignal) {
		return { cleanup: noop, signal: timeoutSignal };
	}

	if (typeof AbortSignal.any === "function") {
		return {
			cleanup: noop,
			signal: AbortSignal.any([userSignal, timeoutSignal]),
		};
	}

	const controller = new AbortController();
	const onAbort = () => controller.abort();

	if (userSignal.aborted || timeoutSignal.aborted) {
		controller.abort();
	} else {
		userSignal.addEventListener("abort", onAbort, { once: true });
		timeoutSignal.addEventListener("abort", onAbort, { once: true });
	}

	return {
		cleanup: () => {
			userSignal.removeEventListener("abort", onAbort);
			timeoutSignal.removeEventListener("abort", onAbort);
		},
		signal: controller.signal,
	};
}

export async function fetchWithTimeout(
	input: RequestInfo | URL,
	init?: RequestInit,
	timeoutMs = DEFAULT_TIMEOUT_MS
): Promise<Response> {
	const { cleanup, signal } = combineSignals(init?.signal, timeoutMs);
	try {
		return await fetch(input, {
			...init,
			signal,
		});
	} finally {
		cleanup();
	}
}

export type TypedApiClient = ReturnType<typeof hc<AppType>>;

function resolveRequestUrl(input: RequestInfo | URL): string {
	if (typeof input === "string") {
		return input;
	}
	if (input instanceof URL) {
		return input.href;
	}
	return input.url;
}

export interface CreateApiClientOptions {
	defaultTimeoutMs?: number;
	getServerBaseUrl?: () => string;
	workflowTimeoutMs?: number;
}

export function createApiClient(
	options: CreateApiClientOptions = {}
): TypedApiClient {
	const defaultTimeoutMs = options.defaultTimeoutMs ?? DEFAULT_TIMEOUT_MS;
	const workflowTimeoutMs = options.workflowTimeoutMs ?? WORKFLOW_TIMEOUT_MS;
	const getServerBaseUrl = options.getServerBaseUrl ?? getInternalApiUrl;

	return hc<AppType>(getBrowserApiBaseUrl(getServerBaseUrl), {
		fetch: (input: RequestInfo | URL, init?: RequestInit) => {
			const url = resolveRequestUrl(input);
			const timeoutMs = url.includes("/api/ai/workflows/")
				? workflowTimeoutMs
				: defaultTimeoutMs;
			return fetchWithTimeout(
				input,
				{
					credentials: "include",
					...init,
				},
				timeoutMs
			);
		},
	});
}

export const client: TypedApiClient = createApiClient();

export async function parseApiResponse<T>(
	response: Pick<Response, "json" | "ok" | "status">
): Promise<T> {
	if (response.ok && response.status === 204) {
		return undefined as T;
	}

	let body: unknown = null;
	try {
		body = await response.json();
	} catch {
		body = null;
	}

	const envelope = body as {
		data?: T;
		error?: {
			code?: string;
			issues?: ApiErrorIssue[];
			message?: string;
			name?: string;
		};
		success?: boolean;
	} | null;

	if (!response.ok || envelope?.success === false) {
		throw new ApiError(
			envelope?.error?.message ||
				`Request failed with status ${response.status}`,
			response.status,
			envelope?.error?.name || "ApiError",
			envelope?.error?.issues,
			envelope?.error?.code
		);
	}

	if (body === null) {
		throw new ApiError(
			"Received an invalid response from the server",
			response.status,
			"InvalidResponseError"
		);
	}

	if (envelope && "data" in envelope && envelope.data !== undefined) {
		return envelope.data;
	}

	return body as T;
}

export function orgHeadersInit(organizationId?: string) {
	return organizationId
		? { headers: { "x-organization-id": organizationId } }
		: undefined;
}

export type { InferRequestType, InferResponseType } from "hono/client";

type SuccessData<T> = T extends { data: infer Data; success: true }
	? Data
	: never;

export function parseApiData<
	R extends Pick<Response, "json" | "ok" | "status">,
>(response: R): Promise<SuccessData<Awaited<ReturnType<R["json"]>>>> {
	return parseApiResponse(response);
}
