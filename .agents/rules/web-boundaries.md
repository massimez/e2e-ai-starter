---
paths:
  - "apps/web/**"
  - "apps/admin/**"
  - "packages/web-core/**"
---

# Web App Boundaries & Next.js 16 Rules

## Environment & Package Isolation
- Read only app-scoped variables from `apps/web/.env` (`apps/web/src/env.ts`) or `apps/admin/.env` (`apps/admin/src/env.ts`). Never symlink app `.env` files to root `.env` or read backend secrets (`DATABASE_URL`, `BETTER_AUTH_SECRET`, S3 keys, AI provider keys) in frontend apps or `@workspace/web-core`.
- Never import runtime code from `@workspace/api` or `@workspace/api-core`. Only `import type` from `@workspace/api/hc` is allowed (via `@workspace/web-core/api-client`). Import shared constants/contracts from `@workspace/shared/*`, pure visual primitives from `@workspace/ui/*`, shared Next.js/API/Auth plumbing from `@workspace/web-core/*`, and browser-safe AI types from `@workspace/ai-core/contracts`.
- Keep `@workspace/ui` purely presentational (no `next/*`, `hono/client`, `better-auth/react`, `@tanstack/react-query`, or `@workspace/api/hc`).
- Declare every dependency explicitly in each workspace `package.json` (`bunfig.toml` uses `linker = "isolated"`).

## API Proxy & Auth Routing
- All `/api/*` requests are forwarded at runtime via `createApiProxyHandler()` from `@workspace/web-core/api-proxy` in each app's `src/app/api/[...path]/route.ts`. **Do not** move `/api/*` into `next.config.*` `rewrites()` (that bakes the URL at build time, drops multi-`Set-Cookie` headers, and hits proxy timeouts on SSE streams).
- `apps/web` must block `/api/admin` in its API proxy (`blockedPrefixes: ["/api/admin"]`) and must not ship `/admin` routes or links. `apps/admin` must restrict its API proxy to `allowedPrefixes: ["/api/admin", "/api/auth", "/api/health"]`, keep host-only cookies (no `crossSubDomainCookies`), and use its own `/sign-in` and `/security` routes.
- `src/proxy.ts` is an optimistic cookie guard + nonce CSP layer only. Server layouts/pages must cryptographically verify sessions via `getServerSession()` (and `isActivePlatformAdmin()` in `apps/admin`).
- Use the typed Hono RPC client (`client`, `parseApiResponse` in `@workspace/web-core/api-client`) and Better Auth browser client (`@workspace/web-core/auth-client`) rather than ad-hoc `fetch` calls.

## React 19 & UI Standards
- Keep Server and Client Component boundaries explicit (`"use client"` only where hooks, browser APIs, or interactivity are required).
- Pass `ref` directly as a prop in React 19 — do not use `forwardRef`.
- Use semantic HTML (`<button type="button">`, `<dialog>`), explicit labels, keyboard navigation, and ARIA attributes.
