# `drizzle-kit` Fails to Resolve `@workspace/shared/*` Under Node

- **Symptom:** Running `bun run db:push`, `bun run db:generate`, or `bun run db:migrate` fails with `ERR_PACKAGE_PATH_NOT_EXPORTED` or cannot resolve `@workspace/shared/config` (imported by `packages/db/drizzle.config.ts`).
- **Root Cause:** `drizzle-kit` executes under Node's module resolution semantics rather than Bun's `"bun"` export condition. If a subpath in `packages/shared/package.json` only exposes `"bun"` (or omits `"default"`), Bun apps work fine while `drizzle-kit` breaks.
- **Solution:** Ensure every subpath export in `packages/shared/package.json` defines both `"types"` and `"default"` conditions pointing to `./src/<module>.ts`:
  ```json
  "./config": {
    "types": "./src/config/config.ts",
    "default": "./src/config/config.ts"
  }
  ```
  Verify with `bun run db:generate` or `bun run check-types`.
- **Key Files:** `packages/shared/package.json`, `packages/db/drizzle.config.ts`.
