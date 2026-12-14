import { Hono } from "hono";
import type { ActorEnv, TenantActor } from "../../http/context";
import { createSuccessResponse } from "../../http/responses";
import { createTenantRouter } from "../../http/routers";
import {
	jsonValidator,
	paramValidator,
	queryValidator,
} from "../../http/validators";
import { hasOrgPermission } from "../../middleware/org-permission";
import { rateLimiter } from "../../middleware/rate-limiter";
import {
	commitUploadsSchema,
	createStorageFolderSchema,
	deleteUploadBodySchema,
	folderIdParamSchema,
	listUploadsQuerySchema,
	presignUploadSchema,
	updateStorageFolderSchema,
	updateUploadSchema,
	uploadIdParamSchema,
} from "./schema";
import { storageService } from "./service";

function createUploadRoutes(service: typeof storageService) {
	return (
		new Hono<ActorEnv<TenantActor>>()
			// Generate presigned upload URL for direct client-to-storage upload
			.post(
				"/presign",
				hasOrgPermission("storage:create"),
				jsonValidator(presignUploadSchema),
				async (c) => {
					const { organizationId, userId } = c.var.actor;
					const input = c.req.valid("json");
					const result = await service.presignUpload({
						input,
						organizationId,
						userId,
					});
					return c.json(createSuccessResponse(result), 201);
				}
			)
			// Commit completed upload once verified in object storage
			.post(
				"/commit",
				hasOrgPermission("storage:create"),
				jsonValidator(commitUploadsSchema),
				async (c) => {
					const { organizationId, userId } = c.var.actor;
					const input = c.req.valid("json");
					const result = await service.commitUploads({
						input,
						organizationId,
						userId,
					});
					return c.json(createSuccessResponse(result));
				}
			)
			// List organization files / uploads (paginated envelope)
			.get(
				"/",
				hasOrgPermission("storage:read"),
				queryValidator(listUploadsQuerySchema),
				async (c) => {
					const { organizationId } = c.var.actor;
					const query = c.req.valid("query");
					const data = await service.listUploads({
						organizationId,
						query,
					});
					return c.json(createSuccessResponse(data));
				}
			)
			// Get organization storage usage metrics
			.get("/usage", hasOrgPermission("storage:read"), async (c) => {
				const { organizationId } = c.var.actor;
				const usage = await service.getStorageUsage(organizationId);
				return c.json(createSuccessResponse(usage));
			})
			// Delete uploaded file by id or fileKey in JSON body
			.delete(
				"/",
				hasOrgPermission("storage:delete"),
				jsonValidator(deleteUploadBodySchema),
				async (c) => {
					const { organizationId, userId } = c.var.actor;
					const input = c.req.valid("json");
					const result = await service.deleteUpload({
						fileKey: input.fileKey,
						id: input.id,
						organizationId,
						userId,
					});
					return c.json(createSuccessResponse(result));
				}
			)
	);
}

function createFolderRoutes(service: typeof storageService) {
	return (
		new Hono<ActorEnv<TenantActor>>()
			// List, create, and delete workspace storage folders
			.get("/", hasOrgPermission("storage:read"), async (c) => {
				const { organizationId } = c.var.actor;
				const folders = await service.listStorageFolders(organizationId);
				return c.json(createSuccessResponse(folders));
			})
			.post(
				"/",
				hasOrgPermission("storage:create"),
				jsonValidator(createStorageFolderSchema),
				async (c) => {
					const { organizationId, userId } = c.var.actor;
					const input = c.req.valid("json");
					const folder = await service.createStorageFolder({
						input,
						organizationId,
						userId,
					});
					return c.json(createSuccessResponse(folder), 201);
				}
			)
			.patch(
				"/:id",
				hasOrgPermission("storage:update"),
				paramValidator(folderIdParamSchema),
				jsonValidator(updateStorageFolderSchema),
				async (c) => {
					const { organizationId, userId } = c.var.actor;
					const { id } = c.req.valid("param");
					const input = c.req.valid("json");
					const folder = await service.updateStorageFolder({
						id,
						input,
						organizationId,
						userId,
					});
					return c.json(createSuccessResponse(folder));
				}
			)
			.delete(
				"/:id",
				hasOrgPermission("storage:delete"),
				paramValidator(folderIdParamSchema),
				async (c) => {
					const { organizationId, userId } = c.var.actor;
					const { id } = c.req.valid("param");
					const result = await service.deleteStorageFolder({
						id,
						organizationId,
						userId,
					});
					return c.json(createSuccessResponse(result));
				}
			)
	);
}

function createFileRoutes(service: typeof storageService) {
	return (
		new Hono<ActorEnv<TenantActor>>()
			// Rename file and/or move file to another folder (or root)
			.patch(
				"/:id",
				hasOrgPermission("storage:update"),
				paramValidator(uploadIdParamSchema),
				jsonValidator(updateUploadSchema),
				async (c) => {
					const { organizationId, userId } = c.var.actor;
					const { id } = c.req.valid("param");
					const input = c.req.valid("json");
					const result = await service.updateUpload({
						id,
						input,
						organizationId,
						userId,
					});
					return c.json(createSuccessResponse(result));
				}
			)
			// Queue or retry RAG knowledge indexing for a committed PDF/Markdown/text/CSV/JSON upload
			.post(
				"/:id/reindex",
				hasOrgPermission("storage:create"),
				rateLimiter(60_000, 15, {
					identity: "actor",
					operation: "storage:index",
				}),
				paramValidator(uploadIdParamSchema),
				async (c) => {
					const { organizationId } = c.var.actor;
					const { id } = c.req.valid("param");
					const result = await service.indexUploadKnowledge({
						id,
						organizationId,
					});
					return c.json(createSuccessResponse(result), 202);
				}
			)
			// Delete uploaded file by UUID
			.delete(
				"/:id",
				hasOrgPermission("storage:delete"),
				paramValidator(uploadIdParamSchema),
				async (c) => {
					const { organizationId, userId } = c.var.actor;
					const { id } = c.req.valid("param");
					const result = await service.deleteUpload({
						id,
						organizationId,
						userId,
					});
					return c.json(createSuccessResponse(result));
				}
			)
	);
}

function createDownloadRoutes(service: typeof storageService) {
	return (
		new Hono<ActorEnv<TenantActor>>()
			// Generate short-lived presigned download URL for a private file
			.get(
				"/:id/url",
				hasOrgPermission("storage:read"),
				paramValidator(uploadIdParamSchema),
				async (c) => {
					const { organizationId } = c.var.actor;
					const { id } = c.req.valid("param");
					const result = await service.getUploadSignedDownloadUrl({
						id,
						organizationId,
					});
					return c.json(createSuccessResponse(result));
				}
			)
			// Stream private tenant file securely via authenticated endpoint
			.get(
				"/:id",
				hasOrgPermission("storage:read"),
				paramValidator(uploadIdParamSchema),
				async (c) => {
					const { organizationId } = c.var.actor;
					const { id } = c.req.valid("param");
					const file = await service.getUploadFileStream({
						id,
						organizationId,
					});
					return c.body(file.stream, 200, {
						"Cache-Control": "private, no-store",
						"Content-Disposition": file.disposition,
						"Content-Type": file.contentType,
						"X-Content-Type-Options": "nosniff",
					});
				}
			)
	);
}

export function createStorageRoutes(service = storageService) {
	return createTenantRouter()
		.use("*", rateLimiter(60_000, 120, { identity: "actor" }))
		.route("/", createUploadRoutes(service))
		.route("/folders", createFolderRoutes(service))
		.route("/files", createFileRoutes(service))
		.route("/files", createDownloadRoutes(service));
}

export const storageRoutes = createStorageRoutes();
