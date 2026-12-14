import type { z } from "zod";

export interface SuccessResponse<T> {
	data: T;
	message?: string;
	success: true;
}

interface ResponseIssue {
	code: string;
	message: string;
	path: (string | number)[];
}

export interface ErrorResponse {
	error: {
		code?: string;
		issues?: ResponseIssue[];
		message: string;
		name: string;
	};
	success: false;
}

export function createSuccessResponse<T>(
	data: T,
	message?: string
): SuccessResponse<T> {
	return {
		data,
		message,
		success: true,
	};
}

export function createErrorResponse(
	name: string,
	message: string,
	issues: ResponseIssue[] = [],
	code?: string
): ErrorResponse {
	return {
		error: {
			...(code ? { code } : {}),
			issues,
			message,
			name,
		},
		success: false,
	};
}

export function zodErrorToResponse(zodError: z.ZodError): ErrorResponse {
	return createErrorResponse(
		"ValidationError",
		"Validation failed",
		zodError.issues.map((issue) => ({
			code: issue.code,
			message: issue.message,
			path: issue.path.map((p) => String(p)),
		}))
	);
}

export interface PaginationMeta {
	hasMore: boolean;
	limit: number;
	page: number;
	total: number;
	totalPages: number;
}

export function buildPaginationMeta(params: {
	itemCount: number;
	limit: number;
	offset: number;
	page: number;
	total: number;
}): PaginationMeta {
	return {
		hasMore: params.offset + params.itemCount < params.total,
		limit: params.limit,
		page: params.page,
		total: params.total,
		totalPages: Math.max(1, Math.ceil(params.total / params.limit)),
	};
}
