import { createCoreApiApp } from "@workspace/api-core";
import { registerAiCoreHooks } from "./modules/ai/register";
import { aiRoutes } from "./modules/ai/route";

registerAiCoreHooks();

export const app = createCoreApiApp().route("/ai", aiRoutes);

export type AppType = typeof app;
