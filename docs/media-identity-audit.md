# Permanent media identities

The website, desktop upload registration, embedded orchestrator and separate
orchestrator now consume database-assigned media IDs. Photos and videos share
the same allocator. Existing IDs and URLs are preserved. Filename settings only
control storage names; they do not choose a public media ID.

## Database contract

`media_panel_identity.assign_media_id_v2` runs before every ordinary media
INSERT and before a primary-key UPDATE. Application creation helpers send NULL
for id and consume RETURNING id. The database samples random UUID bytes to
produce a 12-digit string, then reserves the numeric ID in a private unique
registry before inserting media. A collision retries with a new random value.
Existing shorter/alphanumeric and previously generated identities remain
unchanged.

Every committed generated ID is permanently reserved in the private numeric
registry, including after its media row is deleted. The reservation shares the
media transaction: if the transaction rolls back, neither the media record nor
its uncommitted ID reservation was published. The registry also serializes
concurrent random candidates and explicit imports. A primary-key collision
causes a fresh candidate to be sampled. Two primary-key tables retain exact
known/imported identities: bigint for twelve-digit numeric strings, and text
for other legacy strings. In particular, 123 and 000000000123 remain distinct.

On upgrade from the earlier sequential allocator, its high-water mark is saved
as a permanently retired numeric prefix. Random candidates in that range are
discarded, so no old sequential ID can be reused.

A transaction advisory lock serializes generated allocation and explicit
imports. No currval, lastval, pooled connection state or reusable allocation
ticket grants permission to insert an explicit ID. An explicit ID for the same
live row is allowed only with the exact same source URL under a key-share lock;
this supports idempotent ON CONFLICT updates without a concurrent delete opening
a resurrection window. Otherwise a spent/reserved ID is rejected. A new explicit
import above the spent range is recorded sparsely. An unused lower number in the
spent range is intentionally unavailable. Import without an ID to obtain a new
one. An explicit import rolled back before commit was never published and its
transactional sparse reservation also rolls back. The same applies to a random
candidate whose media transaction never commits.

Media primary-key changes are rejected. Deleting or truncating media does not
release IDs. UPDATE, DELETE and TRUNCATE of the reservation tables are rejected.
The private schema, retired legacy sequence, tables and trigger functions have
PUBLIC privileges revoked; the security-definer assignment trigger pins
search_path to pg_catalog and qualifies its relations. A limited media writer
can insert through the trigger without access to the private sequence/tables.
Installation requires the existing schema-management database role.

## Migration and retained history

The shared installer runs once per application pool and before a standalone
worker's first media INSERT. Fresh table creation and the legacy photos-to-media
rename also install it. First installation takes a bounded media write lock and
seeds only IDs from retained evidence: media/photos, albums/favorites, desktop
upload jobs, project asset bindings, registered source maps, registration status,
deletion queues, backend activity and processor assignments where present.
The reservations contain IDs only, without filenames, source metadata or blobs.

Known planned IDs in an interrupted legacy registration are reserved before the
destination migration. destination_id preserves the existing copy name; absent
planned media_id values are cleared. A completed media ID is returned by the
atomic media/source-map commit. A lost response or delayed copy can recover the
same destination and same still-live record. Retrying after canonical MP4
conversion preserves the existing ID, map and manual metadata. A new record
after deletion receives a different ID, even with identical content/URL/names.

Website creation now commits its original upload URL map alongside the new ID.
Automatic matching uses exact source/current URL bindings. A numeric filename
alone cannot identify or overwrite a record. Explicit edits retain their live
record, and explicit overwrites keep the actual stored filename. Upload locks
use the full source URL rather than a numeric basename shared by other folders.
Deletion likewise uses recorded storage keys/prefixes, not a guessed filename
from a public ID; nested namespaces and recorded legacy names remain supported.

Desktop/integration registration retries recheck current administrator and
connector access. A removed registered upload returns HTTP 410 media_removed;
it cannot silently recreate the old registration. A source-substituted record
returns HTTP 409 receipt_source_mismatch. Legitimate canonical conversion needs
the exact original-source/current-storage map. A new upload job gets a fresh ID.
Existing routes, asset/upload/work/installation bindings, metadata revisions and
the receipt mediaState contract remain unchanged.

## Backup and operator boundary

The guarantee covers future issued IDs and known retained history. IDs erased
before this migration with no surviving evidence cannot be reconstructed.

Back up the identity schema, legacy sequence high-water state and reservation
tables together with media. Never reset the legacy high-water mark, discard the
reservations, or restore older uniqueness state over newer issued history.
Restoring an old database snapshot cannot know IDs issued after that snapshot:
preserve/merge the maximum legacy high-water mark and all later reservations
from an independent retained backup/state before permitting writes.
An ordinary import cannot restore a retired ID; reimport without an ID instead.
Fresh full-database disaster recovery must preserve the full uniqueness state.

Database owners/superusers can deliberately drop/disable triggers, alter sequence
state or replace the whole database. These safeguards do not override those
operator powers. No PUBLIC allocator, restore bypass or reset endpoint is added.

## Validation

Disposable PostgreSQL 17.12 checks cover concurrent installation, retained-history
seeding, sequential-to-randomized allocator upgrade, random 12-digit output,
concurrent candidate reservation, committed deletion/reupload, transactional
rollback, same-transaction create/delete/reinsert, exact live
upserts, URL-conflict no-ops, explicit future-ID races, concurrent deletion,
immutable IDs, media TRUNCATE, protected reservations and a restricted writer.
Sixty concurrent generated inserts returned distinct IDs. Worker checks use the
actual PostgreSQL adapter for media/map atomicity, concurrent response-loss
retries, canonical conversion, deleted same-source reupload, photos, durable
claims and legacy copy recovery with isolated storage HTTP fixtures.

Measured reservation footprint in that disposable PostgreSQL cluster:

| Probe | Before | After |
| --- | ---: | ---: |
| 100,000 additional generated IDs, including numeric registry | 90,112 bytes | 6,397,952 bytes |
| Numeric sparse table with 100,000 additional known/imported IDs | 24,576 bytes | 5,914,624 bytes |

These figures describe the identity state in this fixture, not the whole database
or a byte-perfect size guarantee for every PostgreSQL installation. Ordinary
media rows/source maps and separate audit history have their own storage costs.

Final local regression total: 116 Jest tests across eight suites passed (native
upload/reference codes, receipts, metadata/groups, paging and query recovery),
plus 78 worker registration/survival tests. Full TypeScript checking and scoped
ESLint passed. The real PostgreSQL core/worker audit described above also passed.

Local production builds did not complete: the first isolated Windows fixture hit
a cross-drive Turbopack root error, the corrected fixture exhausted host memory,
and a bounded retry was interrupted before a terminal result. None is recorded
as a successful production build or as an application compilation failure.
An isolated Linux CI candidate is the remaining production-build gate before
publication. Its exact result and publication SHA belong in the Flow
coordination closeout. This implementation session has not run a production
migration, committed, pushed or deployed these allocator changes.
