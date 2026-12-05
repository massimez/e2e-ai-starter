# Next.js `/api/*` Proxy: SSE Timeouts, Dropped `Set-Cookie` Headers & Build-Time URLs

- **Symptom:** Auth sign-in/session cookies are partially lost in the browser, `/dashboard/ai` streaming responses cut off after ~30 seconds, or Docker images ignore runtime `INTERNAL_API_URL`.
- **Root Cause:** Next.js `rewrites()` in `next.config.*` bakes destination URLs at build time, imposes a ~30s proxy timeout on streaming responses, and can coalesce or drop multiple `Set-Cookie` headers from Better Auth.
- **Solution:** Keep all `/api/*` forwarding in the runtime Node.js Route Handler at `apps/web/src/app/api/[...path]/route.ts`, which resolves `getInternalApiUrl()` at request time, strips hop-by-hop headers, streams request/response bodies with `duplex: "half"`, and preserves multi-`Set-Cookie` headers. Do not replace it with `next.config.*` `rewrites()`.
- **Key Files:** `apps/web/src/app/api/[...path]/route.ts`, `apps/web/src/env.ts`, `docs/DECISIONS.md` (`D1`).
