import assert from 'node:assert/strict';
import test from 'node:test';
import { Pool } from 'pg';
import {
  claimRegistrationQueueRow, commitRegisteredMedia,
  ensureRegistrationStatusTable, recoverTrackedRegistrationDestination,
} from '../src/index.ts';

const url = process.env.NILEFRAME_IDENTITY_TEST_DATABASE_URL;
test('worker copy recovery and same-source retries consume database identities, never filenames', { skip: !url }, async () => {
  const parsed = new URL(url);
  assert.equal(parsed.hostname, '127.0.0.1'); assert.match(parsed.pathname, /^\/nfidentities_[a-f0-9]+$/);
  const pool = new Pool({ connectionString: url });
  const q = (text, values) => pool.query(text, values);
  const env = { POSTGRES_URL: url, DISABLE_POSTGRES_SSL: '1',
    R2_ACCOUNT_ID: 'fixture', R2_BUCKET: 'fixture', R2_ACCESS_KEY_ID: 'fixture', R2_SECRET_ACCESS_KEY: 'fixture',
    R2_PUBLIC_BASE_URL: 'https://media.example.test', UNIQUE_MEDIA_NAMES: '1', PANEL_REVALIDATE: async () => {} };
  const originalFetch = global.fetch, background = [], storageRequests = [];
  const input = (name, type = 'video') => ({ id: '999999999999',
    url: `https://media.example.test/registered/${name}.mp4`, extension: 'mp4', mediaType: type,
    title: name, transcodeStatus: type === 'video' ? 'pending' : undefined,
    takenAt: '2026-12-24T00:00:00Z', takenAtNaive: '2026-12-24T00:00:00',
    originalFileName: 'same-name.mp4', storedFileName: name + '.mp4', sourceUrl: `https://media.example.test/uploads/${name}.mp4` });
  try {
    await q(`CREATE TABLE media(id varchar(12) PRIMARY KEY,url text UNIQUE NOT NULL,extension text,media_type text,
      title text,tags text[],transcode_status text,transcode_error text,aspect_ratio real,exclude_from_feeds boolean,
      hidden boolean,taken_at timestamptz,taken_at_naive text,created_at timestamptz DEFAULT now(),updated_at timestamptz DEFAULT now());`);
    await ensureRegistrationStatusTable(env);
    const a = await commitRegisteredMedia(env, input('independent-file-token'));
    assert.match(a, /^\d{12}$/); assert.notEqual(a, '999999999999');
    await q("UPDATE media SET title='Manual edit',transcode_status='ready' WHERE id=$1", [a]);
    assert.equal(await commitRegisteredMedia(env, input('independent-file-token')), a);
    assert.equal((await q('SELECT title,transcode_status FROM media WHERE id=$1', [a])).rows[0].title, 'Manual edit');
    assert.equal((await q('SELECT transcode_status FROM media WHERE id=$1', [a])).rows[0].transcode_status, 'ready');
    const canonical = 'https://media.example.test/registered/canonical.mp4';
    await q(`WITH updated AS (UPDATE media SET url=$2 WHERE id=$1 RETURNING id)
      UPDATE registered_upload_file_map SET stored_url=$2,stored_file_name='canonical.mp4'
      WHERE media_id IN (SELECT id FROM updated)`, [a,canonical]);
    assert.equal(await commitRegisteredMedia(env, input('independent-file-token')), a);
    assert.equal((await q('SELECT url FROM media WHERE id=$1', [a])).rows[0].url, canonical);
    assert.equal((await q('SELECT stored_url FROM registered_upload_file_map WHERE media_id=$1', [a])).rows[0].stored_url, canonical);
    await q('DELETE FROM media WHERE id=$1', [a]);
    const reupload = await commitRegisteredMedia(env, input('independent-file-token'));
    assert.notEqual(reupload, a, 'Even identical source/storage URLs after deletion require a fresh ID');
    const photos = await Promise.all(Array.from({ length: 8 }, (_, i) => commitRegisteredMedia(env, input('photo-' + i, 'photo'))));
    assert.equal(new Set(photos).size, 8);
    const retryPair = await Promise.all([commitRegisteredMedia(env, input('concurrent-source')), commitRegisteredMedia(env, input('concurrent-source'))]);
    assert.equal(retryPair[0], retryPair[1]);
    const bad = input('bad-map'); bad.originalFileName = null;
    await assert.rejects(commitRegisteredMedia(env, bad));
    assert.equal((await q('SELECT FROM media WHERE url=$1', [bad.url])).rowCount, 0, 'Map failure must roll back media creation');

    // A legacy planned ID is retained as a copy token, not adopted as media ID.
    await q(`INSERT INTO worker_registration_status(url,file_name,status,source_url,media_id,extension,expected_size,updated_at)
      VALUES('https://media.example.test/uploads/interrupted.mp4','interrupted.mp4','registering',
        'https://media.example.test/uploads/interrupted.mp4','400000000001','mp4',1024,now()-interval '1 hour')`);
    // Run the exact shared migration again for a legacy row arriving in a restore.
    const { registrationDestinationSchema } = await import('../src/media-identity.mjs');
    await q(registrationDestinationSchema);
    const legacy = (await q("SELECT * FROM worker_registration_status WHERE file_name='interrupted.mp4'")).rows[0];
    assert.equal(legacy.media_id, null); assert.equal(legacy.destination_id, '400000000001');
    global.fetch = async (resource, options) => {
      const request = resource instanceof Request ? resource : new Request(resource, options);
      assert.equal(new URL(request.url).hostname, 'fixture.r2.cloudflarestorage.com');
      assert.ok(['HEAD','DELETE'].includes(request.method)); storageRequests.push(request);
      return new Response(null, { status: 200, headers: { 'content-length': '1024' } });
    };
    assert.equal(await recoverTrackedRegistrationDestination(env, legacy, { waitUntil: p => background.push(p) }), true);
    await Promise.all(background.splice(0));
    const recovered = (await q("SELECT * FROM media WHERE url='https://media.example.test/uploads/400000000001.mp4'")).rows[0];
    assert.ok(recovered); assert.notEqual(recovered.id, legacy.destination_id);
    assert.equal((await q('SELECT source_url FROM registered_upload_file_map WHERE media_id=$1', [recovered.id])).rows[0].source_url, legacy.source_url);
    assert.ok(storageRequests.some(request => request.method === 'HEAD' && request.url.includes('400000000001.mp4')));
    assert.equal((await q("SELECT FROM worker_registration_status WHERE file_name='interrupted.mp4'")).rowCount, 0);
    await q(`INSERT INTO worker_registration_status(url,file_name,status,extension)
      VALUES('https://media.example.test/uploads/fresh.mp4','fresh.mp4','detected','mp4')`);
    const claim = await claimRegistrationQueueRow(env);
    assert.equal(claim.row.media_id, null); assert.match(claim.row.destination_id, /^\d{12}$/);
    assert.equal((await q("SELECT FROM media WHERE url='https://media.example.test/uploads/fresh.mp4'")).rowCount, 0);
    console.log('Worker real-PG identity, idempotent retry, atomic map rollback, legacy copy recovery and claim separation passed.');
  } finally { global.fetch = originalFetch; await Promise.allSettled(background); await pool.end(); }
});
