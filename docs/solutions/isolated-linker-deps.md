# Phantom Dependency `Cannot find module` Under Bun `linker = "isolated"`

- **Symptom:** Importing a package (such as `zod`, `drizzle-orm`, or a transitive dependency) works in one workspace or during local scripting, but fails TypeScript (`bun run check-types`) or runtime resolution in another workspace.
- **Root Cause:** `bunfig.toml` sets `linker = "isolated"`, which strictly prevents workspaces from resolving hoisted/transitive dependencies that are not explicitly declared in their own `package.json`.
- **Solution:** Add the dependency explicitly to the consuming workspace's `package.json` (preferring `"catalog:"` when the package is managed in the root `package.json` `catalog`), then run `bun install` and `bun run check-types`.
- **Key Files:** `bunfig.toml`, root `package.json` (`catalog`), workspace `package.json` files.
