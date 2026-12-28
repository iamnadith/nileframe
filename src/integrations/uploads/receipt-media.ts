import { query } from '@/platforms/postgres';
import { getStorageKeyFromUrl, storageTypeFromUrl } from '@/platforms/storage';
import { UploadError } from '@/access/uploads/jobs';

type Source = { storage: string; object_key: string | null; object_url: string | null };
const identity = (url: string | null) => {
  if (!url) return;
  try {
    const storage = storageTypeFromUrl(url);
    return { storage, key: getStorageKeyFromUrl(url, storage) };
  } catch { return; }
};
const same = (a: ReturnType<typeof identity>, b: ReturnType<typeof identity>) =>
  Boolean(a && b && a.storage === b.storage && a.key === b.key);

export async function receiptMediaState(mediaId: string, source: Source, execute: typeof query = query, lock = false): Promise<'present' | 'deleted'> {
  const { rows: [media] } = await execute<{ url: string | null }>('SELECT url FROM media WHERE id=$1'+(lock?' FOR UPDATE':''), [mediaId]);
  if (!media) return 'deleted';
  const original = identity(source.object_url), current = identity(media.url);
  if (original && original.storage === source.storage && original.key === source.object_key &&
      current?.storage === original.storage) {
    if (same(original, current)) return 'present';
    // Canonical MP4 conversion atomically swaps media.url and records both
    // endpoints. A stale map for a reused numeric ID must match neither by ID alone.
    const { rows: [table] } = await execute<{ available: boolean }>(
      "SELECT to_regclass('public.registered_upload_file_map') IS NOT NULL AS available");
    if (table.available) {
      const { rows: [mapping] } = await execute<{ source_url: string | null; stored_url: string | null }>(
        'SELECT source_url,stored_url FROM registered_upload_file_map WHERE media_id=$1', [mediaId]);
      if (mapping && same(original, identity(mapping.source_url)) && same(current, identity(mapping.stored_url))) return 'present';
    }
  }
  throw new UploadError(409, 'receipt_source_mismatch', 'The media record no longer matches the original upload source.');
}
