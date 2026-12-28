# Bound media deletion integration

Implemented locally on `dbf7351e`; publication, production build and deployed HTTP verification are owned by the Flow root. This work does not change media-ID allocation, filenames, playback or group definitions.

## Contract

- Public capabilities advertise `boundMediaDeletion={version:1,scope:'media:delete',requestId:'uuid',states:['pending','completed','failed'],completion:'verified-storage-and-media-cleanup'}`.
- `GET /api/v1/integrations/uploads/:uploadId/deletion` checks current deletion authority without creating a request.
- `POST /api/v1/integrations/uploads/:uploadId/deletion` accepts `{requestId,expected:{assetId,workId,mediaId,declaredSha256,storage,objectKey}}`. UUIDs and exact declared SHA256 are required. This operation is separate from upload cancellation.
- `GET /api/v1/integrations/uploads/:uploadId/deletion/:requestId` reads the durable receipt. Both reads and writes recheck OAuth, local account, consent, installation and worker generation. Send the existing installation and generation headers.
- A receipt includes the original expected binding plus requestId, uploadId, installationId, generation, state and errorCode. Pending is HTTP202. Completed/failed is HTTP200 with the explicit state. Acceptance is never deletion success.

Deletion requires an explicit `media:delete` Dashboard grant, local superadmin capability and matching local consent. Upload/metadata scope does not imply deletion. A demoted admin can revoke previously granted consent but cannot approve or exercise deletion. Existing baseline connections need no new consent unless the operator explicitly chooses this additional permission.

The acceptance transaction locks upload, binding/approval and the exact media source. It verifies original storage/key identity or both endpoints of a canonical-conversion map. A reused/substituted ID, stale worker, missing media, wrong object or revoked authorization cannot create a deletion. Request replay returns the persisted receipt only after fresh guards; a different payload with that request ID is rejected. Concurrent IDs for the same upload share one native queue row and do not reset its active claim.

## Completion and concurrency

The native queue performs normal scoped storage deletion, verifies prefix listings and every explicit original/derivative key, then removes the media row and marks pending bound receipts completed in one SQL statement. A storage gateway acknowledging DELETE while retaining an object leaves media and an explicit failed receipt. Unrelated sibling basenames in other directories remain intact.

While the queue row exists, database triggers reject source/poster/preview substitution. New multipart grants/completions and HLS uploads also reject queued media. A canonical conversion that commits before acceptance is re-read under the media lock and its aliases are captured; a source replacement waiting behind acceptance fails after the deletion transaction commits. Durable receipts use RLS and revoke public/anonymous/authenticated database access. The shared worker module is explicitly included in the Docker context.

Storage absence is point-in-time verification. An already-issued storage grant or a PUT already in flight cannot be retroactively revoked by this API. No permanence claim about writes outside this authority is made; the database identity/source fence and new grant checks reduce the race but are not external-token revocation. Database owners and external storage writers retain their own administrative authority.

## Local evidence

`tools/audit-bound-media-deletion.mjs` starts an owned small PostgreSQL cluster, uses loopback-only guarded test databases and stops it in `finally`. It never uses production environment credentials. The suite includes actual multi-connection request replay, canonical-update ordering, consent revocation and receipt-table privilege checks; native worker tests use real PostgreSQL with fake storage responses and verify both truthful and false DELETE acknowledgments.

The combined audit passes 60 Jest cases across four suites, the native worker deletion proof with success/failure branches, and 12 Dashboard permission/real-PG shared-client upgrade cases. Full Panel TypeScript and scoped ESLint pass. Existing worker-registration regressions and final artifact paths are appended to the Flow coordination handoff after completion. PGlite tests alone are not used as proof of concurrency. No heavy production build, production deletion, repository push or deployment was performed by this companion.
