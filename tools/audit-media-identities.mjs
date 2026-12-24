import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, unlink, writeFile, copyFile, readFile, symlink } from 'node:fs/promises';
import { createServer } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { randomBytes, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { installMediaIdentitySql, registrationDestinationSchema } from '../workers/backend-orchestrator/src/media-identity.mjs';

const require = createRequire(import.meta.url), { Pool } = require('pg');
const folder = resolve(process.env.NILEFRAME_ID_TEST_ROOT || 'scratch', 'media-identities-' + randomUUID());
const bin = process.env.NILEFRAME_TEST_PG_BIN;
assert.ok(bin, 'Set NILEFRAME_TEST_PG_BIN to disposable PostgreSQL binaries');
await mkdir(folder, { recursive: true });
const server = createServer().listen(0, '127.0.0.1'); await once(server, 'listening');
const port = server.address().port; await new Promise(resolve => server.close(resolve));
const password = randomBytes(32).toString('base64url'), passwordFile = join(folder, 'password');
const cluster = join(folder, 'pg');
let started = false, pool;
async function pg(command, args) {
  const child = spawn(join(bin, command + (process.platform === 'win32' ? '.exe' : '')), args,
    { windowsHide: true, stdio: 'ignore' });
  const code = await new Promise((resolve, reject) => { child.once('error', reject); child.once('close', resolve); });
  assert.equal(code, 0, command + ' failed; inspect disposable cluster log');
}
try {
  await writeFile(passwordFile, password + '\n', { mode: 0o600, flag: 'wx' });
  try { await pg('initdb', ['-D', cluster, '-U', 'fixture', '--auth=scram-sha-256', '--pwfile=' + passwordFile, '-E', 'UTF8', '--locale=C', '--no-sync']); }
  finally { await unlink(passwordFile); }
  await pg('pg_ctl', ['-D', cluster, '-o', `-h 127.0.0.1 -p ${port} -c shared_buffers=16MB -c max_connections=24`, '-l', join(folder, 'postgres.log'), '-w', 'start']);
  started = true;
  pool = new Pool({ host: '127.0.0.1', port, user: 'fixture', password, database: 'postgres', max: 12 });
  const q = (text, values) => pool.query(text, values);
  const rejected = (text, values) => assert.rejects(q(text, values), error => error.code === '23514');
  await q(`CREATE TABLE media(id varchar(12) PRIMARY KEY,url text NOT NULL UNIQUE,media_type text);
    INSERT INTO media VALUES('000000000001','https://fixture/legacy-photo','photo'),('old-A','https://fixture/legacy-video','video');
    CREATE TABLE nileframe_desktop_uploads(media_id text);
    INSERT INTO nileframe_desktop_uploads VALUES('000000000002'),('old-gone');
    CREATE TABLE media_deletion_queue(media_id text);
    INSERT INTO media_deletion_queue VALUES('000000000003');
    CREATE TABLE worker_registration_status(url text,media_id text);
    INSERT INTO worker_registration_status VALUES('https://fixture/interrupted','400000000001');`);
  await Promise.all([q(installMediaIdentitySql), q(installMediaIdentitySql)]);
  assert.equal((await q('SELECT count(*)::int AS n FROM media_panel_identity.numeric_ids')).rows[0].n, 4);
  assert.equal((await q('SELECT count(*)::int AS n FROM media_panel_identity.legacy_ids')).rows[0].n, 2);
  await q(registrationDestinationSchema);
  assert.equal((await q('SELECT media_id FROM worker_registration_status')).rows[0].media_id, null);
  for (const id of ['000000000002','000000000003','old-gone','400000000001']) await rejected('INSERT INTO media VALUES($1,$2)', [id, 'https://fixture/deleted-' + id]);
  const insert = async (url, type = 'video') => (await q('INSERT INTO media(url,media_type) VALUES($1,$2) RETURNING id', [url, type])).rows[0].id;
  const a = await insert('https://fixture/new'); assert.equal(a, '000000000004');
  await q('DELETE FROM media WHERE id=$1', [a]);
  const b = await insert('https://fixture/new', 'photo'); assert.notEqual(a, b);
  await rejected('INSERT INTO media VALUES($1,$2)', [a, 'https://fixture/new-source']);
  await rejected('UPDATE media SET id=$1 WHERE id=$2', ['999999999999', b]);
  await q('INSERT INTO media(id,url) VALUES($1,$2) ON CONFLICT(id) DO UPDATE SET url=EXCLUDED.url', [b, 'https://fixture/new']);
  await rejected('INSERT INTO media(id,url) VALUES($1,$2) ON CONFLICT(id) DO UPDATE SET url=EXCLUDED.url', [b, 'https://fixture/substituted']);
  const same = await q("INSERT INTO media(url) VALUES('https://fixture/new') ON CONFLICT(url) DO UPDATE SET url=EXCLUDED.url RETURNING id");
  assert.equal(same.rows[0].id, b);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const rolled = (await client.query("INSERT INTO media(url) VALUES('https://fixture/rollback') RETURNING id")).rows[0].id;
    await client.query('ROLLBACK');
    await assert.rejects(client.query('INSERT INTO media(id,url) VALUES($1,$2)', [rolled, 'https://fixture/rollback']), error => error.code === '23514');
    await client.query('BEGIN');
    const allocated = (await client.query("SELECT nextval('media_panel_identity.generated')::text AS id")).rows[0].id.padStart(12, '0');
    await client.query('ROLLBACK');
    await assert.rejects(client.query('INSERT INTO media(id,url) VALUES($1,$2)', [allocated, 'https://fixture/ticket-rollback']), error => error.code === '23514');
    const unused = (await client.query("SELECT nextval('media_panel_identity.generated')::text AS id")).rows[0].id.padStart(12, '0');
    await assert.rejects(client.query('INSERT INTO media(id,url) VALUES($1,$2)', [unused, 'https://fixture/ticket-committed']), error => error.code === '23514');
    await client.query('BEGIN');
    const transient = (await client.query("INSERT INTO media(url) VALUES('https://fixture/transient') RETURNING id")).rows[0].id;
    await client.query('DELETE FROM media WHERE id=$1', [transient]);
    await assert.rejects(client.query('INSERT INTO media(id,url) VALUES($1,$2)', [transient, 'https://fixture/transient']), error => error.code === '23514');
    await client.query('ROLLBACK');
  } finally { client.release(); }
  const future = Number((await q('SELECT last_value FROM media_panel_identity.generated')).rows[0].last_value) + 2;
  const explicit = String(future).padStart(12, '0');
  await q('INSERT INTO media(id,url) VALUES($1,$2)', [explicit, 'https://fixture/import']);
  const concurrent = await Promise.all(Array.from({ length: 60 }, (_, i) => insert('https://fixture/concurrent-' + i)));
  assert.equal(new Set(concurrent).size, 60); assert.ok(!concurrent.includes(explicit));
  for (let race=0;race<12;race++) {
    const candidate = String(BigInt((await q('SELECT last_value FROM media_panel_identity.generated')).rows[0].last_value) + 1n).padStart(12,'0');
    const outcomes=await Promise.allSettled([
      q('INSERT INTO media(id,url) VALUES($1,$2) RETURNING id',[candidate,'https://fixture/racing-import-'+race]),
      insert('https://fixture/racing-generated-'+race),
    ]);
    assert.equal(outcomes[1].status,'fulfilled');
    if(outcomes[0].status==='fulfilled') assert.notEqual(outcomes[0].value.rows[0].id,outcomes[1].value);
    else assert.equal(outcomes[0].reason.code,'23514');
  }
  const deleting=await pool.connect();
  try {
    const id=await insert('https://fixture/delete-race');
    await deleting.query('BEGIN'); await deleting.query('DELETE FROM media WHERE id=$1',[id]);
    const reinsertion=q('INSERT INTO media(id,url) VALUES($1,$2)',[id,'https://fixture/delete-race']);
    // Attach rejection before releasing the concurrent delete's key lock.
    const rejection=assert.rejects(reinsertion,error=>error.code==='23514');
    await deleting.query('COMMIT'); await rejection;
    assert.equal((await q('SELECT FROM media WHERE id=$1',[id])).rowCount,0);
  } finally { await deleting.query('ROLLBACK'); deleting.release(); }
  await q('DELETE FROM media WHERE id=$1', [explicit]);
  await rejected('INSERT INTO media(id,url) VALUES($1,$2)', [explicit, 'https://fixture/import']);
  // Exact legacy strings are preserved, not collapsed by bigint conversion.
  await q("INSERT INTO media(id,url) VALUES('123','https://fixture/short-numeric')");
  await q("DELETE FROM media WHERE id='123'");
  await rejected("INSERT INTO media(id,url) VALUES('123','https://fixture/short-numeric')");
  const size = async () => (await q(`SELECT sum(pg_total_relation_size(oid))::bigint::text AS bytes
    FROM pg_class WHERE relnamespace='media_panel_identity'::regnamespace AND relkind IN ('r','S')`)).rows[0].bytes;
  const before = await size();
  await q("SELECT max(nextval('media_panel_identity.generated')) FROM generate_series(1,1000000)");
  const after = await size(); assert.equal(after, before, 'Generated reservations must not grow by one row per issued ID');
  await q('TRUNCATE media');
  await rejected('INSERT INTO media(id,url) VALUES($1,$2)', [b, 'https://fixture/new']);
  await rejected("INSERT INTO media(id,url) VALUES('old-A','https://fixture/legacy-video')");
  for (const table of ['numeric_ids','legacy_ids']) {
    for (const op of [`DELETE FROM`, `TRUNCATE`]) await rejected(`${op} media_panel_identity.${table}`);
    await rejected(`UPDATE media_panel_identity.${table} SET id=id`);
  }
  await q('CREATE ROLE identity_fixture_writer; GRANT USAGE ON SCHEMA public TO identity_fixture_writer; GRANT SELECT,INSERT,UPDATE,DELETE ON media TO identity_fixture_writer');
  const writer = await pool.connect();
  try {
    await writer.query('SET ROLE identity_fixture_writer');
    const record = await writer.query("INSERT INTO media(url) VALUES('https://fixture/limited-role') RETURNING id");
    assert.match(record.rows[0].id, /^\d{12}$/);
    await assert.rejects(writer.query("SELECT setval('media_panel_identity.generated',1)"), error => error.code === '42501');
    await assert.rejects(writer.query('DELETE FROM media_panel_identity.numeric_ids'), error => error.code === '42501');
    await writer.query('RESET ROLE');
  } finally { writer.release(); }
  await q(installMediaIdentitySql);
  const sparseBefore = (await q("SELECT pg_total_relation_size('media_panel_identity.numeric_ids')::text AS bytes")).rows[0].bytes;
  await q('INSERT INTO media_panel_identity.numeric_ids SELECT 900000000000+i FROM generate_series(1,100000) AS i');
  const sparseAfter = (await q("SELECT pg_total_relation_size('media_panel_identity.numeric_ids')::text AS bytes")).rows[0].bytes;
  const workerDatabase = 'nfidentities_' + randomUUID().replaceAll('-', '');
  await q(`CREATE DATABASE ${workerDatabase}`);
  const child = spawn(process.execPath, ['--experimental-strip-types', '--test', 'workers/backend-orchestrator/test/media-identity.integration.test.mjs'],
    { cwd: resolve(import.meta.dirname, '..'), windowsHide: true, stdio: ['ignore','pipe','pipe'], env: { ...process.env,
      NILEFRAME_IDENTITY_TEST_DATABASE_URL: `postgres://fixture:${password}@127.0.0.1:${port}/${workerDatabase}?sslmode=disable` } });
  let output = ''; child.stdout.on('data', data => { output += data; }); child.stderr.on('data', data => { output += data; });
  const code = await new Promise((resolve, reject) => { child.once('error', reject); child.once('close', resolve); });
  output = output.replaceAll(password, '[redacted]'); await writeFile(join(folder, 'worker.log'), output);
  console.log(output); assert.equal(code, 0, 'Worker integration audit failed');
  await writeFile(join(folder, 'result.json'), JSON.stringify({ generatedRangeProbe: 1000000,
    registryBytesBefore: before, registryBytesAfter: after, sparse100kBytesBefore: sparseBefore,
    sparse100kBytesAfter: sparseAfter, concurrency: 60, passed: true }, null, 2));
  console.log(JSON.stringify({ passed: true, generatedRangeProbe: 1000000, registryBytesBefore: before, registryBytesAfter: after, artifact: folder }));
  if (process.argv.includes('--build')) {
    const root=resolve(import.meta.dirname,'..'), snapshot=join(folder,'project');
    await mkdir(snapshot);
    async function run(command,args,options={}) {
      const child=spawn(command,args,{cwd:root,windowsHide:true,stdio:['ignore','pipe','pipe'],...options});
      if(args.includes('build')) console.log('Isolated production compiler PID: '+child.pid);
      let output=''; child.stdout.on('data',data=>{output+=data;}); child.stderr.on('data',data=>{output+=data;});
      const code=await new Promise((resolve,reject)=>{child.once('error',reject);child.once('close',resolve);});
      return {code,output:output.replaceAll(password,'[redacted]')};
    }
    const files=await run('git',['ls-files','--cached','--others','--exclude-standard','-z']); assert.equal(files.code,0);
    for(const file of files.output.split('\0').filter(Boolean)) {
      if(/(^|\/)(?:\.env(?:\..*)?|\.worker-[^/]*|scratch|node_modules|\.next)(?:\/|$)/.test(file)) continue;
      await mkdir(dirname(join(snapshot,file)),{recursive:true}); await copyFile(join(root,file),join(snapshot,file));
    }
    await symlink(join(root,'node_modules'),join(snapshot,'node_modules'),process.platform==='win32'?'junction':'dir');
    const config=join(snapshot,'next.config.ts');
    await writeFile(config,(await readFile(config,'utf8')).replace('experimental: {',
      `experimental: { turbopackAdditionalRoots: { auditModules: { path: ${JSON.stringify(join(root,'node_modules'))} } },`));
    const buildDatabase='nfidentities_'+randomUUID().replaceAll('-',''); await q(`CREATE DATABASE ${buildDatabase}`);
    const buildUrl=`postgres://fixture:${password}@127.0.0.1:${port}/${buildDatabase}?sslmode=disable`;
    const env=Object.fromEntries(['SystemRoot','WINDIR','PATH','HOME','USERPROFILE','LOCALAPPDATA','APPDATA','TEMP','TMP','ComSpec','ProgramFiles','ProgramFiles(x86)','PROCESSOR_ARCHITECTURE','NUMBER_OF_PROCESSORS']
      .filter(key=>process.env[key]).map(key=>[key,process.env[key]]));
    Object.assign(env,{DATABASE_URL:buildUrl,POSTGRES_URL:buildUrl,DISABLE_POSTGRES_SSL:'1',AUTH_SECRET:randomBytes(48).toString('base64url'),
      NEXT_PUBLIC_DOMAIN:'http://localhost:3000',NILEFRAME_GITHUB_SCHEDULER:'0',MEDIA_PANEL_BUILD_WORKERS:'1',NEXT_TELEMETRY_DISABLED:'1',
      NODE_OPTIONS:'--max-old-space-size=768',RAYON_NUM_THREADS:'1',SWC_THREADS:'1'});
    const runtime=await run(process.execPath,['tools/build-processor-runtime.mjs'],{cwd:snapshot,env});
    await writeFile(join(folder,'runtime-build.log'),runtime.output); assert.equal(runtime.code,0,runtime.output.slice(-3000));
    const built=await run(process.execPath,[join(root,'node_modules/next/dist/bin/next'),'build'],{cwd:snapshot,env});
    await writeFile(join(folder,'build.log'),built.output); console.log(built.output.slice(-8000)); assert.equal(built.code,0,'Isolated production build failed');
    console.log('Isolated production build passed with a disposable database; source checkout and deployment credentials were not used.');
  }
} finally {
  await pool?.end();
  if (started) await pg('pg_ctl', ['-D', cluster, '-m', 'fast', '-w', 'stop']);
}
