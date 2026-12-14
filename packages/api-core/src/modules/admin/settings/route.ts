import { requireUser } from "../../../http/context";
import { createSuccessResponse } from "../../../http/responses";
import { createRouter } from "../../../http/routers";
import { jsonValidator } from "../../../http/validators";
import { updatePlatformSettingsSchema } from "./schema";
import { platformSettingsService } from "./service";

/** Platform global settings routes mounted under `/api/admin/settings`. */
export const adminSettingsRoutes = createRouter()
	.get("/", async (c) => {
		const settings = await platformSettingsService.getSettings({
			bypassCache: true,
		});
		return c.json(createSuccessResponse(settings));
	})
	.patch("/", jsonValidator(updatePlatformSettingsSchema), async (c) => {
		const body = c.req.valid("json");
		const actor = requireUser(c);
		const updated = await platformSettingsService.updateSettings(
			body,
			actor.id
		);
		c.set("auditMeta", {
			action: "admin.settings.update",
			details: { ...body },
			entityId: "default",
			entityType: "platform_settings",
			organizationId: null,
		});
		return c.json(createSuccessResponse(updated));
	});
