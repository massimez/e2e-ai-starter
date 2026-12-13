import { createAdminRouter } from "../../lib/scoped-routers";
import { adminAuditRoutes } from "./audit/route";
import { adminBillingRoutes } from "./billing/route";
import { adminOrganizationsRoutes } from "./organizations/route";
import { adminOverviewRoutes } from "./overview/route";
import { adminSystemRoutes } from "./system/route";
import { adminUsersRoutes } from "./users/route";

export const adminRoutes = createAdminRouter()
	.route("/overview", adminOverviewRoutes)
	.route("/users", adminUsersRoutes)
	.route("/organizations", adminOrganizationsRoutes)
	.route("/billing", adminBillingRoutes)
	.route("/audit", adminAuditRoutes)
	.route("/system", adminSystemRoutes);
