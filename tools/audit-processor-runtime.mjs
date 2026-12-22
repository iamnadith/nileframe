import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import os from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateRuntime } from '../public/install/processor-bootstrap.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const directory = await mkdtemp(join(process.env.NILEFRAME_INSTALL_TEST_TMP || os.tmpdir(), 'nf-runtime-'));
const runtime = validateRuntime(JSON.parse(await readFile(join(root, 'public/install/processor-runtime.json'), 'utf8')));
for (const file of runtime.files) await writeFile(join(directory, file.name), file.content);
const environment = Object.fromEntries(['SystemRoot', 'WINDIR', 'PATH', 'USERPROFILE', 'HOME', 'APPDATA', 'LOCALAPPDATA', 'ComSpec', 'ProgramFiles']
  .filter(key => process.env[key]).map(key => [key, process.env[key]]));
await mkdir(join(directory, 'tmp')); await mkdir(join(directory, 'npm-cache'));
Object.assign(environment, { TEMP: join(directory, 'tmp'), TMP: join(directory, 'tmp'), npm_config_cache: join(directory, 'npm-cache') });
async function run(command, args, additions = {}, timeoutMs = 120_000) {
  const child = spawn(command, args, { cwd: directory, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...environment, ...additions } });
  let output = '';
  for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => { output = (output + chunk).slice(-64_000); });
  const timer = setTimeout(() => child.kill(), timeoutMs);
  const code = await new Promise((resolveRun, reject) => { child.once('error', reject); child.once('close', resolveRun); });
  clearTimeout(timer); return { code, output };
}
const npm = [join(dirname(process.execPath), 'node_modules/npm/bin/npm-cli.js'), join(dirname(process.execPath), '../lib/node_modules/npm/bin/npm-cli.js')].find(existsSync);
assert.ok(npm, 'Node.js must include npm');
const installed = await run(process.execPath, [npm, 'ci', '--omit=dev', '--no-audit', '--no-fund'], {}, 600_000);
await writeFile(join(directory, 'install.log'), installed.output);
assert.equal(installed.code, 0, 'Processor dependencies did not install; inspect the isolated install log.');
const require = createRequire(join(directory, 'package.json'));
const ffmpeg = require('ffmpeg-static');
const sample = join(directory, 'fixture.mp4');
const encoded = await run(ffmpeg, ['-y', '-f', 'lavfi', '-i', 'color=c=blue:s=128x72:r=24', '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=stereo', '-t', '2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-movflags', '+faststart', sample]);
assert.equal(encoded.code, 0, 'Fixture video could not be generated.');
const source = await readFile(sample), key = 'fixture-key', mediaId = 'fixture-media', base = '@runtime-fixture';
let origin, claimed = false, completed = 0, failed = 0, denied = false;
const requests = [], errors = [];
const server = createServer(async (request, response) => {
  try {
    const url = new URL(request.url, origin || 'http://127.0.0.1');
    if (url.pathname.startsWith('/source/')) { response.setHeader('content-type', 'video/mp4'); response.setHeader('content-length', String(source.length)); return response.end(request.method === 'HEAD' ? undefined : source); }
    assert.ok(url.pathname.startsWith('/api/v1/processor/')); assert.equal(request.headers.authorization, 'Bearer ' + key);
    requests.push(url.pathname);
    if (denied) { response.statusCode = 401; return response.end('Revoked'); }
    response.setHeader('content-type', 'application/json');
    if (url.pathname.endsWith('/jobs/config')) return response.end(JSON.stringify({ pollIntervalMs: 1000, idleIntervalMs: 1000, heartbeatIntervalMs: 1000, claimLimit: 1, processorRegistrationEnabled: false }));
    if (url.pathname.endsWith('/jobs/claim')) { const jobs = claimed ? [] : [{ photoId: mediaId, sourceUrl: origin + '/source/%40runtime-fixture.mp4', extension: 'mp4', fileNameBase: base }]; claimed = true; return response.end(JSON.stringify({ jobs })); }
    const chunks = []; for await (const chunk of request) chunks.push(chunk);
    const body = Buffer.concat(chunks);
    if (url.pathname.endsWith('/jobs/complete')) {
      assert.equal(request.headers['x-processor-job'], mediaId);
      const form = await new Request(origin + request.url, { method: 'POST', headers: request.headers, body }).formData();
      assert.equal(form.get('photoId'), mediaId); assert.equal(form.get('fileNameBase'), base);
      assert.ok(form.get('poster').size > 0); assert.ok(form.get('preview').size > 0);
      assert.ok(JSON.parse(form.get('metadata')).durationSeconds > 1);
      completed += 1;
    } else if (url.pathname.endsWith('/jobs/fail')) failed += 1;
    else if (!url.pathname.endsWith('/heartbeat') && !url.pathname.endsWith('/jobs/release') && !url.pathname.endsWith('/jobs/storage/status')) throw new Error('Unexpected processor operation');
    response.end(JSON.stringify({ ok: true, exists: false }));
  } catch (error) { errors.push(error.message); response.statusCode = 500; response.end('Fixture validation failed'); }
}).listen(0, '127.0.0.1');
await once(server, 'listening'); origin = `http://127.0.0.1:${server.address().port}`;
try {
  const env = { MEDIA_PANEL_BASE_URL: origin, BACKEND_PROCESSOR_SHARED_SECRET: key, BACKEND_PROCESSOR_ID: 'fixture-worker', NILEFRAME_SERVICE_PROCESSOR: '1', RUN_ONCE: '1' };
  const worker = await run(process.execPath, ['index.mjs'], env);
  await writeFile(join(directory, 'worker.log'), worker.output);
  assert.equal(worker.code, 0); assert.equal(completed, 1, 'A successful process exit must also complete its video job.'); assert.equal(failed, 0); assert.deepEqual(errors, []);
  denied = true; const count = requests.length;
  const revoked = await run(process.execPath, ['index.mjs'], env, 15_000);
  assert.equal(revoked.code, 75, 'Revocation must stop the service instead of retrying forever.');
  assert.equal(requests.length - count, 1);
  console.log('Packaged runtime installed, processed a real video with poster and preview over the universal API, and exited on revocation. Artifacts: ' + directory);
} finally { server.closeAllConnections(); await new Promise(resolveClose => server.close(resolveClose)); }
