import {
	createSuccessResponse,
	jsonValidator,
	paramValidator,
	queryValidator,
} from "../../lib/create-hono-app";
import { createTenantRouter } from "../../lib/scoped-routers";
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
		createTenantRouter()
			.use("*", rateLimiter(60_000, 120, { identity: "actor" }))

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
	);
}

function withFolderRoutes(service: typeof storageService) {
	return (
		createUploadRoutes(service)
			// List, create, and delete workspace storage folders
			.get("/folders", hasOrgPermission("storage:read"), async (c) => {
				const { organizationId } = c.var.actor;
				const folders = await service.listStorageFolders(organizationId);
				return c.json(createSuccessResponse(folders));
			})
			.post(
				"/folders",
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
				"/folders/:id",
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
				"/folders/:id",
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

function withFileManagementRoutes(service: typeof storageService) {
	return (
		withFolderRoutes(service)
			// Rename file and/or move file to another folder (or root)
			.patch(
				"/files/:id",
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
				"/files/:id/reindex",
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
	);
}

export function createStorageRoutes(service = storageService) {
	return (
		withFileManagementRoutes(service)
			// Generate short-lived presigned download URL for a private file
			.get(
				"/files/:id/url",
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
				"/files/:id",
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

			// Delete uploaded file by UUID
			.delete(
				"/files/:id",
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

export const storageRoutes = createStorageRoutes();
