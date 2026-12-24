/** @jest-environment ./test/pglite-environment.cjs */
import type { PGlite } from '@electric-sql/pglite';
import { randomUUID } from 'node:crypto';
import { assetReceipt } from './bindings';
import { ensureProjects } from '@/integrations/schema';
import { readJob } from '@/access/uploads/jobs';
import type { ProjectUser } from '@/integrations/authorization/http';

let mockDb: PGlite;
let mockJob: Awaited<ReturnType<typeof readJob>> & { processorStatus?: string | null };
const mockQuery = async (text: string, params?: unknown[]) => {
  const result = !params && text.trim().includes(';')
    ? (await mockDb.exec(text)).at(-1)! : await mockDb.query(text, params);
  return { rows: result.rows, rowCount: result.rows.length || result.affectedRows || 0 };
};
jest.mock('@/platforms/postgres', () => ({
  query: (...args: [string, unknown[]?]) => mockQuery(...args),
  withPostgresTransaction: async (callback: (client: unknown) => Promise<unknown>) => {
    await mockDb.exec('BEGIN');
    try {
      const result = await callback({ query: mockQuery });
      await mockDb.exec('COMMIT');
      return result;
    } catch (error) { await mockDb.exec('ROLLBACK'); throw error; }
  },
}));
jest.mock('@/app/config', () => ({ CURRENT_STORAGE: 'drive' }));
jest.mock('@/app/path', () => ({ PATH_API_PRESIGNED_URL: '/fixture/presign', PATH_API_STORAGE_MULTIPART: '/fixture/multipart' }));
jest.mock('@/utility/nanoid', () => ({ generateMediaNanoid: () => '000000000001', generateNanoid: () => 'fixture' }));
jest.mock('@/configuration/private-runtime', () => ({}));
// Load the real URL/key helpers against isolated provider configuration.
// The original process environment is restored immediately after module load.
function mockStorageModule(path: string, values: Record<string, string>) {
  const previous = Object.fromEntries(Object.keys(values).map(key => [key, process.env[key]]));
  try { Object.assign(process.env, values); return jest.requireActual(path); }
  finally { for (const [key, value] of Object.entries(previous)) {
    if (value === undefined) delete process.env[key]; else process.env[key] = value;
  } }
}
jest.mock('@/platforms/storage/drive-gateway', () => mockStorageModule('@/platforms/storage/drive-gateway', {
  DRIVE_STORAGE_BASE_URL: 'https://drive.example.test/storage', NEXT_PUBLIC_DRIVE_STORAGE_BUCKET: 'bucket',
}));
jest.mock('@/platforms/storage/cloudflare-r2', () => mockStorageModule('@/platforms/storage/cloudflare-r2', {
  NEXT_PUBLIC_CLOUDFLARE_R2_ACCOUNT_ID: 'fixture-account', NEXT_PUBLIC_CLOUDFLARE_R2_BUCKET: 'bucket',
  NEXT_PUBLIC_CLOUDFLARE_R2_PUBLIC_DOMAIN: 'r2.example.test',
}));
jest.mock('@/access/uploads/jobs', () => {
  const { z } = jest.requireActual('zod');
  return {
    UploadError: class extends Error {
      constructor(readonly status: number, readonly code: string, message: string) { super(message); }
    },
    newUpload: z.object({ id: z.uuid() }), ensureUploadJobs: async () => {},
    createJob: async () => {}, readJob: jest.fn(async () => structuredClone(mockJob)),
  };
});

const user: ProjectUser = { id: randomUUID(), clientId: 'nf_client_' + 'a'.repeat(32),
  installationId: randomUUID(), dashboard: 'https://dashboard.example.test', grantId: randomUUID(), name: 'Flow' };
const uploadId = randomUUID(), assetId = randomUUID(), workId = randomUUID(), mediaId = '123456789012';
const objectKey = `desktop/${uploadId}/attempt-3/original.mp4`;
const objectUrl = (key = objectKey) => 'https://drive.example.test/storage/bucket/' + key.split('/').map(encodeURIComponent).join('/');
const upload = { id: uploadId, title: 'Same title', originalName: 'original.mp4', type: 'video',
  source: { mime: 'video/mp4', size: 64 }, hidden: false, tags: [], albums: [] };

beforeAll(async () => {
  mockDb = new (globalThis as unknown as { PGliteTest: typeof PGlite }).PGliteTest();
  await mockDb.exec(`
    CREATE TABLE nileframe_desktop_uploads(id uuid PRIMARY KEY,owner uuid,status text,media_id text,
      storage text,object_key text,object_url text);
    CREATE TABLE media(id text PRIMARY KEY,title text,url text,transcode_status text);
  `);
  await ensureProjects();
}, 30000);
beforeEach(async () => {
  jest.clearAllMocks();
  await mockDb.exec('TRUNCATE nileframe_project_assets,nileframe_project_events,nileframe_desktop_uploads,media; DROP TABLE IF EXISTS registered_upload_file_map');
  mockJob = { id: uploadId, status: 'registered', mediaId, type: 'video', details: null, revision: 0,
    detailsClosed: false, defaults: { title: upload.title, tags: [], hidden: false, albums: [] },
    processing: true, assets: [{ name: 'source', bytes: 64, partSize: 64, parts: 1 }], processorStatus: null };
  await mockQuery(`INSERT INTO nileframe_desktop_uploads VALUES($1,$2,'registered',$3,'drive',$4,$5)`,
    [uploadId, user.id, mediaId, objectKey, objectUrl()]);
  await mockQuery(`INSERT INTO nileframe_project_assets
    (client_id,asset_id,work_id,upload_id,owner,installation_id,generation,declared_sha256,input,media_id,metadata_revision)
    VALUES($1,$2,$3,$4,$5,$6,3,$7,$8,$9,7)`,
  [user.clientId, assetId, workId, uploadId, user.id, user.installationId, 'a'.repeat(64), JSON.stringify(upload), mediaId]);
  await mockQuery(`INSERT INTO nileframe_project_events(client_id,asset_id,kind,data,request_id)
    VALUES($1,$2,'registered',$3,'registered')`, [user.clientId, assetId, JSON.stringify({ uploadId, mediaId })]);
  await mockQuery(`INSERT INTO media VALUES($1,$2,$3,NULL)`,
    [mediaId, upload.title, objectUrl()]);
});
afterAll(async () => { await mockDb.close(); });

it.each([null, undefined, 'pending', 'processing', 'failed', 'ready'])
('reports an existing registered media row independently of processor status %s', async processorStatus => {
  mockJob.processorStatus = processorStatus;
  expect(await assetReceipt(user, uploadId)).toMatchObject({ mediaId, mediaState: 'present' });
});

it('reports an existing registered photo without requiring a video processor record', async () => {
  mockJob.type = 'photo'; mockJob.processing = false; delete mockJob.processorStatus;
  await mockQuery('UPDATE nileframe_project_assets SET input=$1', [JSON.stringify({ ...upload, type: 'photo' })]);
  expect(await assetReceipt(user, uploadId)).toMatchObject({ mediaId, mediaState: 'present', type: 'photo' });
});

it('changes only mediaState on deletion and retains the exact receipt binding', async () => {
  const before = await assetReceipt(user, uploadId);
  expect(before).toMatchObject({ mediaState: 'present', mediaId, assetId, workId, uploadId,
    installationId: user.installationId, generation: 3, declaredSha256: 'a'.repeat(64),
    checksumVerifiedByPanel: false, storage: 'drive', objectKey, metadataRevision: 7 });
  await mockQuery('DELETE FROM media WHERE id=$1', [mediaId]);
  expect(await assetReceipt(user, uploadId)).toEqual({ ...before, mediaState: 'deleted' });
  expect((await mockQuery('SELECT media_id FROM nileframe_project_assets')).rows[0]).toEqual({ media_id: mediaId });
  expect((await mockQuery('SELECT media_id FROM nileframe_desktop_uploads')).rows[0]).toEqual({ media_id: mediaId });
});

it('does not substitute another media row with the same title or source object', async () => {
  await mockQuery('DELETE FROM media WHERE id=$1', [mediaId]);
  await mockQuery('INSERT INTO media VALUES($1,$2,$3,NULL)',
    ['999999999999', upload.title, objectUrl()]);
  expect(await assetReceipt(user, uploadId)).toMatchObject({ mediaId, mediaState: 'deleted', objectKey });
});

it('uses row absence even if a stale processor status is non-null', async () => {
  mockJob.processorStatus = 'ready';
  await mockQuery('DELETE FROM media WHERE id=$1', [mediaId]);
  expect(await assetReceipt(user, uploadId)).toMatchObject({ mediaId, processorStatus: 'ready', mediaState: 'deleted' });
});

it.each(['pending', 'uploaded', 'cancelled'] as const)
('keeps an unregistered %s upload unknown rather than declaring media deleted', async status => {
  mockJob.status = status; mockJob.mediaId = null; mockJob.processing = false;
  await mockQuery('UPDATE nileframe_project_assets SET media_id=NULL');
  await mockQuery('UPDATE nileframe_desktop_uploads SET media_id=NULL,status=$1', [status]);
  await mockQuery('DELETE FROM media');
  expect(await assetReceipt(user, uploadId)).toMatchObject({ status, mediaId: null, mediaState: null });
});

it('does not infer deletion from a registered upload without a recorded media identity', async () => {
  mockJob.mediaId = null;
  await mockQuery('UPDATE nileframe_project_assets SET media_id=NULL');
  await mockQuery('UPDATE nileframe_desktop_uploads SET media_id=NULL');
  expect(await assetReceipt(user, uploadId)).toMatchObject({ mediaId: null, mediaState: null });
});

it.each(['present', 'deleted'] as const)
('reconciles a lost binding receipt without changing the original %s media identity', async state => {
  await mockQuery('UPDATE nileframe_project_assets SET media_id=NULL');
  if (state === 'deleted') await mockQuery('DELETE FROM media');
  expect(await assetReceipt(user, uploadId)).toMatchObject({ mediaId, mediaState: state });
  expect((await mockQuery('SELECT media_id FROM nileframe_project_assets')).rows[0]).toEqual({ media_id: mediaId });
});

it('fails a conflicting registered identity instead of returning deletion evidence', async () => {
  mockJob.mediaId = '999999999999';
  await expect(assetReceipt(user, uploadId)).rejects.toMatchObject({ status: 409, code: 'receipt_mismatch' });
  expect((await mockQuery('SELECT media_id FROM nileframe_project_assets')).rows[0]).toEqual({ media_id: mediaId });
});

it.each([{ clientId: 'nf_client_' + 'b'.repeat(32) }, { id: randomUUID() }, { installationId: randomUUID() }])
('rejects a receipt outside its authorized binding: %o', async mismatch => {
  await expect(assetReceipt({ ...user, ...mismatch }, uploadId)).rejects.toMatchObject({ status: 404, code: 'asset_unknown' });
  expect(readJob).not.toHaveBeenCalled();
});

it('propagates a media-query failure instead of turning it into a tombstone', async () => {
  await mockDb.exec('ALTER TABLE media RENAME TO unavailable_media');
  try { await expect(assetReceipt(user, uploadId)).rejects.toThrow(); }
  finally { await mockDb.exec('ALTER TABLE unavailable_media RENAME TO media'); }
});

it('rejects a reused numeric ID pointing to a different source object', async () => {
  await mockQuery('DELETE FROM media WHERE id=$1', [mediaId]);
  await mockQuery('INSERT INTO media VALUES($1,$2,$3,NULL)', [mediaId, upload.title, objectUrl('replacement.mp4')]);
  await expect(assetReceipt(user, uploadId)).rejects.toMatchObject({ status: 409, code: 'receipt_source_mismatch' });
});

it.each(['https://other.example.test/storage/bucket/', 'https://drive.example.test/storage/other-bucket/', 'https://r2.example.test/'])
('does not accept the same key from a different origin, bucket or provider: %s', async prefix => {
  await mockQuery('UPDATE media SET url=$1', [prefix + objectKey]);
  await expect(assetReceipt(user, uploadId)).rejects.toMatchObject({ code: 'receipt_source_mismatch' });
});

it('accepts equivalent encoded keys and query parameters using the canonical storage helper', async () => {
  const key = `desktop/${uploadId}/@actor 100%25.mp4`;
  await mockQuery('UPDATE nileframe_desktop_uploads SET object_key=$1,object_url=$2', [key, objectUrl(key)]);
  await mockQuery('UPDATE media SET url=$1', [objectUrl(key).replace('%40', '@') + '?download=1']);
  expect(await assetReceipt(user, uploadId)).toMatchObject({ mediaState: 'present', objectKey: key });
});

it.each([null, 'unrecognized-storage'])('fails closed when original storage identity is unavailable: %s', async storage => {
  if (storage === null) await mockQuery('UPDATE nileframe_desktop_uploads SET object_url=NULL');
  else await mockQuery('UPDATE nileframe_desktop_uploads SET storage=$1', [storage]);
  await expect(assetReceipt(user, uploadId)).rejects.toMatchObject({ code: 'receipt_source_mismatch' });
});

async function canonicalMapping(source = objectUrl(), stored = objectUrl('canonical.mp4')) {
  await mockDb.exec('CREATE TABLE registered_upload_file_map(media_id text PRIMARY KEY,source_url text,stored_url text)');
  await mockQuery('INSERT INTO registered_upload_file_map VALUES($1,$2,$3)', [mediaId, source, stored]);
  await mockQuery('UPDATE media SET url=$1', [stored]);
}
it('accepts a canonical conversion only when both mapping endpoints match', async () => {
  await canonicalMapping();
  expect(await assetReceipt(user, uploadId)).toMatchObject({ mediaId, mediaState: 'present', objectKey });
});
it('rejects a stale canonical mapping after the numeric ID is reused', async () => {
  await canonicalMapping();
  await mockQuery('UPDATE media SET url=$1', [objectUrl('replacement.mp4')]);
  await expect(assetReceipt(user, uploadId)).rejects.toMatchObject({ code: 'receipt_source_mismatch' });
});
it('rejects a canonical mapping whose source belongs to another upload', async () => {
  await canonicalMapping(objectUrl('other-upload.mp4'));
  await expect(assetReceipt(user, uploadId)).rejects.toMatchObject({ code: 'receipt_source_mismatch' });
});

it('accepts configured R2 public/private aliases without changing the bound provider', async () => {
  await mockQuery("UPDATE nileframe_desktop_uploads SET storage='cloudflare-r2',object_url=$1", ['https://r2.example.test/' + objectKey]);
  await mockQuery('UPDATE media SET url=$1', ['https://fixture-account.r2.cloudflarestorage.com/bucket/' + objectKey]);
  expect(await assetReceipt(user, uploadId)).toMatchObject({ mediaState: 'present', storage: 'cloudflare-r2', objectKey });
});
