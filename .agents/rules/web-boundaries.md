---
paths:
  - "apps/web/**"
---

# Web App Boundaries & Next.js 16 Rules

## Environment & Package Isolation
- Read only web-scoped variables from `apps/web/.env` via `apps/web/src/env.ts` (`publicWebEnv` / server env). Never symlink `apps/web/.env` to root `.env` or read backend secrets (`DATABASE_URL`, `BETTER_AUTH_SECRET`, S3 keys, AI provider keys) in `apps/web`.
- Never import runtime code from `@workspace/api`. Only `import type` from `@workspace/api/hc` is allowed. Import shared constants/contracts from `@workspace/shared/*` and browser-safe AI types from `@workspace/ai-core/contracts`.
- Declare every dependency explicitly in `apps/web/package.json` (`bunfig.toml` uses `linker = "isolated"`).

## API Proxy & Auth Routing
- All `/api/*` requests are forwarded at runtime by `apps/web/src/app/api/[...path]/route.ts` using `getInternalApiUrl()`. **Do not** move `/api/*` into `next.config.*` `rewrites()` (that bakes the URL at build time, drops multi-`Set-Cookie` headers, and hits proxy timeouts on SSE streams).
- `apps/web/src/proxy.ts` is an optimistic cookie guard only (`["/dashboard/:path*", "/onboarding"]`). Server Components must verify sessions via `getServerSession()` (`apps/web/src/lib/auth-server.ts`).
- Use the typed Hono RPC client (`client`, `parseApiResponse` in `apps/web/src/lib/api-client.ts`) and Better Auth browser client (`authClient` / `apps/web/src/lib/organization-hooks.ts`) rather than ad-hoc `fetch` calls.

## React 19 & UI Standards
- Keep Server and Client Component boundaries explicit (`"use client"` only where hooks, browser APIs, or interactivity are required).
- Pass `ref` directly as a prop in React 19 — do not use `forwardRef`.
- Use semantic HTML (`<button type="button">`, `<dialog>`), explicit labels, keyboard navigation, and ARIA attributes.
