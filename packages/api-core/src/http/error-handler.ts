import {
	logDebug,
	logError,
	sanitizeRequestPath,
} from "@workspace/shared/logger";
import { APIError } from "better-auth/api";
import type { Context } from "hono";
import { HTTPException } from "hono/http-exception";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { z } from "zod";
import { AppError } from "../lib/errors";
import type { AppEnv } from "./context";
import {
	createErrorResponse,
	type ErrorResponse,
	zodErrorToResponse,
} from "./responses";

function normalizeHttpStatus(status: number): ContentfulStatusCode {
	if (status >= 400 && status <= 599) {
		return status as ContentfulStatusCode;
	}
	return 500;
}

function getSafeErrorMessage(status: number, originalMessage: string): string {
	if (status === 503) {
		return "Service unavailable";
	}
	if (status >= 500) {
		return "Internal server error";
	}
	return originalMessage;
}

function resolveApiErrorPayload(err: Error): {
	body: ErrorResponse;
	status: ContentfulStatusCode;
} {
	if (err instanceof HTTPException) {
		const status = normalizeHttpStatus(err.status);
		return {
			body: createErrorResponse(
				"HTTPException",
				getSafeErrorMessage(status, err.message)
			),
			status,
		};
	}

	if (err instanceof AppError) {
		const status = normalizeHttpStatus(err.statusCode);
		const safeMessage = err.exposeMessage
			? err.message
			: getSafeErrorMessage(status, err.message);
		const issues = err.path
			? [
					{
						code: err.code || "APP_ERROR",
						message: safeMessage,
						path: err.path,
					},
				]
			: [];
		return {
			body: createErrorResponse(err.name, safeMessage, issues, err.code),
			status,
		};
	}

	if (err instanceof APIError) {
		const status = normalizeHttpStatus(err.statusCode);
		return {
			body: createErrorResponse(
				typeof err.status === "string" ? err.status : "APIError",
				getSafeErrorMessage(status, err.message)
			),
			status,
		};
	}

	if (
		err instanceof z.ZodError ||
		(err.name === "ZodError" &&
			Array.isArray((err as { issues?: unknown }).issues))
	) {
		return {
			body: zodErrorToResponse(err as unknown as z.ZodError),
			status: 400,
		};
	}

	return {
		body: createErrorResponse(
			"InternalServerError",
			"An unexpected error occurred"
		),
		status: 500,
	};
}

export function handleApiError(err: Error, c: Context<AppEnv>): Response {
	const { body, status } = resolveApiErrorPayload(err);
	const logContext = {
		method: c.req.method,
		path: sanitizeRequestPath(c.req.path),
		requestId: c.get("requestId"),
		status,
	};

	if (status >= 500) {
		logError("API", err, logContext);
	} else {
		logDebug("API", `${err.name}: ${err.message}`, logContext);
	}

	return c.json(body, status);
}
