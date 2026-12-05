# S3 / R2 / MinIO Presigned PUT CORS Failures & SVG Upload Rejection

- **Symptom:** Direct browser uploads fail with a `403` or CORS preflight error on `PUT`, or uploading an `.svg` file returns a validation error.
- **Root Cause:**
  1. Presigned PUT URLs sign the `If-None-Match: *` header so an upload cannot silently overwrite an existing object key. If the bucket CORS policy does not allow both `Content-Type` and `If-None-Match` on `PUT` from the web origin, browsers block the preflight request.
  2. `image/svg+xml` is intentionally rejected because SVGs can contain inline `<script>` payloads (stored XSS) if ever served inline.
- **Solution:**
  - Configure bucket CORS to allow `PUT` from the web origin with allowed headers including `Content-Type` and `If-None-Match`.
  - Keep buckets private by default and preserve commit-time `HeadObject` size/MIME verification.
  - Do not add `image/svg+xml` to the storage MIME allowlist in `packages/shared/src/storage/storage.ts`.
- **Key Files:** `packages/shared/src/storage/storage.ts`, `apps/api/src/modules/storage/`, `apps/web/src/lib/storage-upload.ts`.
