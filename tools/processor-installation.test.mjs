import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { digest, panelOrigin, psQuote, unitQuote, validateRuntime } from '../public/install/processor-bootstrap.mjs';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
function runtime() {
  const files = ['index.mjs', 'package.json', 'package-lock.json', 'supervisor.mjs'].map(name => ({ name, content: 'fixture ' + name, sha256: digest('fixture ' + name) }));
  return { version: digest(files.map(file => `${file.name}:${file.sha256}`).join('\n')), files };
}
test('installer accepts the canonical TLS panel origin and local test origins only', () => {
  assert.equal(panelOrigin('https://panel.example.test:8443'), 'https://panel.example.test:8443');
  assert.equal(panelOrigin('http://127.0.0.1:3000'), 'http://127.0.0.1:3000');
  for (const url of ['http://public.example.test', 'https://user:key@panel.example.test', 'https://panel.example.test/path', 'https://panel.example.test?token=1', 'file:///tmp/worker']) assert.throws(() => panelOrigin(url));
});
test('runtime validation rejects damaged bytes, path traversal, duplicate and incomplete assets', () => {
  assert.equal(validateRuntime(runtime()).files.length, 4);
  for (const mutate of [r => { r.files[0].content += '!'; }, r => { r.files[0].name = '../private/config.json'; }, r => { r.files[1].name = r.files[0].name; }, r => { r.files.pop(); }, r => { r.version = '0'.repeat(64); }]) {
    const candidate = runtime(); mutate(candidate); assert.throws(() => validateRuntime(candidate));
  }
});
test('service arguments preserve apostrophes, backslashes and systemd specifiers', () => {
  assert.equal(psQuote("C:\\User's files\\worker"), "'C:\\User''s files\\worker'");
  assert.equal(unitQuote('/opt/worker%name/with "quotes"'), '"/opt/worker%%name/with \\"quotes\\""');
  for (const quote of [psQuote, unitQuote]) assert.throws(() => quote('/opt/worker\nUser=root'));
});
test('revoked workers stop without restart loops and retain only bounded local logs', async () => {
  const folder = await mkdtemp(join(process.env.NILEFRAME_INSTALL_TEST_TMP || os.tmpdir(), 'nf-supervisor-'));
  const version = 'a'.repeat(64), data = join(folder, 'data');
  await mkdir(join(folder, 'private')); await mkdir(join(folder, 'releases', version), { recursive: true }); await mkdir(data);
  await writeFile(join(folder, 'supervisor.mjs'), await readFile(join(root, 'public/install/processor-supervisor.mjs')));
  await writeFile(join(folder, 'private/config.json'), JSON.stringify({ panel: 'https://fixture.example.test', processorId: 'fixture-worker', credential: 'fixture-credential', version }));
  await writeFile(join(folder, 'releases', version, 'index.mjs'), `import{writeFileSync}from'node:fs';writeFileSync(${JSON.stringify(join(data, 'invocation.json'))},JSON.stringify({panel:process.env.MEDIA_PANEL_BASE_URL,credential:process.env.BACKEND_PROCESSOR_SHARED_SECRET,service:process.env.NILEFRAME_SERVICE_PROCESSOR,unexpected:process.env.DATABASE_URL}));process.exit(75);`);
  const start = () => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [join(folder, 'supervisor.mjs')], { windowsHide: true, env: { ...process.env, DATABASE_URL: 'must-not-reach-worker' }, stdio: 'ignore' });
    const timeout = setTimeout(() => { child.kill(); reject(new Error('Revoked supervisor did not exit.')); }, 10_000);
    child.once('error', reject); child.once('close', code => { clearTimeout(timeout); resolve(code); });
  });
  assert.equal(await start(), 0);
  assert.match(await readFile(join(data, 'revoked'), 'utf8'), /revoked/);
  const invocation = await readFile(join(data, 'invocation.json'), 'utf8');
  assert.deepEqual(JSON.parse(invocation), { panel: 'https://fixture.example.test', credential: 'fixture-credential', service: '1' });
  assert.equal(await start(), 0);
  assert.equal(await readFile(join(data, 'invocation.json'), 'utf8'), invocation);
});

test('a hard-terminated supervisor leaves neither its worker nor video-tool children running', async () => {
  const folder = await mkdtemp(join(process.env.NILEFRAME_INSTALL_TEST_TMP || os.tmpdir(), 'nf-supervisor-disconnect-'));
  const version = 'b'.repeat(64), marker = join(folder, 'disconnected'), started = join(folder, 'started');
  await mkdir(join(folder, 'private')); await mkdir(join(folder, 'releases', version), { recursive: true });
  await writeFile(join(folder, 'supervisor.mjs'), await readFile(join(root, 'public/install/processor-supervisor.mjs')));
  await writeFile(join(folder, 'private/config.json'), JSON.stringify({ panel: 'https://fixture.example.test', processorId: 'fixture-worker', credential: 'fixture', version }));
  const tool = join(folder, 'tool.mjs');
  await writeFile(tool, 'setTimeout(()=>{},15000);');
  await writeFile(join(folder, 'releases', version, 'index.mjs'), `import{writeFileSync}from'node:fs';import{spawn}from'node:child_process';if(!process.send)process.exit(99);const tool=spawn(process.execPath,[${JSON.stringify(tool)}],{windowsHide:true,stdio:'ignore'});writeFileSync(${JSON.stringify(started)},JSON.stringify([process.pid,tool.pid]));process.once('disconnect',()=>{tool.kill('SIGKILL');writeFileSync(${JSON.stringify(marker)},'stopped');process.exit(0)});setInterval(()=>{},1000);`);
  const child = spawn(process.execPath, [join(folder, 'supervisor.mjs')], { windowsHide: true, stdio: 'ignore' });
  const waitFile = async file => {
    for (let attempt = 0; attempt < 100; attempt++) {
      const value = await readFile(file, 'utf8').catch(() => ''); if (value) return value;
      await new Promise(resolveWait => setTimeout(resolveWait, 50));
    }
    throw new Error('Processor IPC lifecycle timed out.');
  };
  let pids = [];
  const alive = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };
  try {
    pids = JSON.parse(await waitFile(started));
    assert.ok(pids.every(pid => Number.isInteger(pid) && pid > 0));
    child.kill('SIGKILL');
    // Windows may terminate the process tree directly; POSIX can notify the
    // worker over IPC. Both paths must also stop the external video process.
    for (let attempt = 0; attempt < 100 && pids.some(alive); attempt++) await new Promise(resolveWait => setTimeout(resolveWait, 50));
    assert.ok(pids.every(pid => !alive(pid)), 'Supervisor termination left an orphan process.');
  } finally {
    child.kill('SIGKILL');
    for (const pid of pids) if (alive(pid)) { try { process.kill(pid, 'SIGKILL'); } catch { /* Already stopped. */ } }
  }
});
