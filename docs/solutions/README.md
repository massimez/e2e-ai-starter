# Solutions & Known Gotchas (`docs/solutions/`)

Short, searchable troubleshooting notes for recurring repo-specific traps. Check this index before debugging build, proxy, database, storage, or RAG issues.

For major architectural pivots and "do not undo" stack decisions, see [docs/DECISIONS.md](../DECISIONS.md).

## Index

| Solution | Symptom / Topic |
|---|---|
| [drizzle-kit-node-exports.md](./drizzle-kit-node-exports.md) | `drizzle-kit` fails to resolve `@workspace/shared/*` subpath imports under Node |
| [nextjs-proxy-sse-and-cookies.md](./nextjs-proxy-sse-and-cookies.md) | SSE streams time out, multi-`Set-Cookie` headers drop, or `INTERNAL_API_URL` is baked at build time |
| [s3-presigned-put-cors-and-svg.md](./s3-presigned-put-cors-and-svg.md) | Browser S3/R2/MinIO uploads fail CORS preflight or reject SVG files |
| [mastra-schema-vs-drizzle-rag.md](./mastra-schema-vs-drizzle-rag.md) | Drizzle tries to drop Mastra tables, or vector dimension / RAG index mismatches occur |
| [isolated-linker-deps.md](./isolated-linker-deps.md) | Package works in one workspace but throws `Cannot find module` in another under Bun |

## Adding a New Solution

When you fix a non-obvious bug or integration trap that a future engineer or AI session could hit again, add a short file here using this template:

```markdown
# <Short descriptive title>

- **Symptom:** Exact error message or broken behavior.
- **Root Cause:** Why it happens in this stack.
- **Solution:** Exact fix and verification command.
- **Key Files:** Paths and symbols involved.
```
