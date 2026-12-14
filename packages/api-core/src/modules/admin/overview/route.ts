import { createSuccessResponse } from "../../../http/responses";
import { createRouter } from "../../../http/routers";
import { adminOverviewService } from "./service";

/** Platform overview sub-routes mounted under `/api/admin/overview`. */
export const adminOverviewRoutes = createRouter().get("/", async (c) => {
	const data = await adminOverviewService.getOverview();
	return c.json(createSuccessResponse(data));
});
