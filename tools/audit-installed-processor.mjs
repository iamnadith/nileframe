// Run only on disposable, elevated Windows / systemd Linux CI hosts.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { mkdir, readFile, readdir, rm, rmdir, stat, symlink, unlink } from 'node:fs/promises';
import { createServer } from 'node:http';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { digest, installProcessor, psQuote } from '../public/install/processor-bootstrap.mjs';

assert.equal(process.env.NILEFRAME_DISPOSABLE_SERVICE_AUDIT, '1', 'Native service audit requires an explicitly disposable host.');
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const base = join(process.platform === 'win32' ? process.env.ProgramData : '/opt', 'NileframeProcessorAudit-' + randomUUID());
const source = await readFile(join(root, 'test/fixtures/processor-runtime.mp4'));
const hosts = Array.from({ length: 2 }, () => ({ instance: randomUUID(), code: randomBytes(32).toString('base64url'), credential: '', enrollments: 0, completed: 0, claimed: false, revoked: false, outage: false, requests: 0 }));
let origin;
const errors = [];
const server = createServer(async (request, response) => {
  try {
    const url = new URL(request.url, 'http://127.0.0.1');
    if (url.pathname.startsWith('/install/')) {
      const name = url.pathname.slice('/install/'.length);
      if (!['processor-runtime.json', 'processor-supervisor.mjs'].includes(name)) throw new Error('Unexpected runtime asset');
      return response.end(await readFile(join(root, 'public/install', name)));
    }
    if (url.pathname === '/source/fixture.mp4') { response.setHeader('content-type', 'video/mp4'); response.setHeader('content-length', String(source.length)); return response.end(request.method === 'HEAD' ? undefined : source); }
    if (url.pathname === '/api/v1/processor/enroll') {
      const chunks = []; for await (const chunk of request) chunks.push(chunk);
      const data = JSON.parse(Buffer.concat(chunks));
      const host = hosts.find(row => row.code === data.code && row.instance === data.instance);
      if (!host || !/^[A-Za-z0-9_-]{43}$/.test(data.credential)) throw new Error('Invalid fixture enrollment');
      if (host.credential && host.credential !== data.credential) { response.statusCode = 401; return response.end('Already used'); }
      if (!host.credential) { host.credential = data.credential; host.enrollments += 1; }
      response.setHeader('content-type', 'application/json'); return response.end(JSON.stringify({ processorId: host.instance }));
    }
    const host = hosts.find(row => row.credential && request.headers.authorization === 'Bearer ' + row.credential);
    if (!host) { response.statusCode = 401; return response.end('Unauthorized'); }
    host.requests += 1;
    if (host.revoked) { response.statusCode = 401; return response.end('Revoked'); }
    if (host.outage) { response.statusCode = 503; return response.end('Temporary outage'); }
    response.setHeader('content-type', 'application/json');
    if (url.pathname.endsWith('/jobs/config')) return response.end(JSON.stringify({ processorId: host.instance, pollIntervalMs: 1000, idleIntervalMs: 1000, heartbeatIntervalMs: 1000, claimLimit: 1, processorRegistrationEnabled: false }));
    const mediaId = 'fixture-' + host.instance.slice(0, 8);
    if (url.pathname.endsWith('/jobs/claim')) { const jobs = host.claimed ? [] : [{ photoId: mediaId, sourceUrl: origin + '/source/fixture.mp4', extension: 'mp4', fileNameBase: '@' + mediaId }]; host.claimed = true; return response.end(JSON.stringify({ jobs })); }
    const chunks = []; for await (const chunk of request) chunks.push(chunk);
    if (url.pathname.endsWith('/jobs/complete')) {
      assert.equal(request.headers['x-processor-job'], mediaId);
      const form = await new Request(origin + request.url, { method: 'POST', headers: request.headers, body: Buffer.concat(chunks) }).formData();
      assert.equal(form.get('photoId'), mediaId); assert.ok(form.get('poster').size); assert.ok(form.get('preview').size); host.completed += 1;
    } else if (url.pathname.endsWith('/jobs/fail')) throw new Error('Installed processor failed its video job');
    response.end(JSON.stringify({ ok: true, exists: false }));
  } catch (error) { errors.push(error.message); response.statusCode = 500; response.end('Fixture request failed'); }
}).listen(0, '127.0.0.1');
await once(server, 'listening'); origin = `http://127.0.0.1:${server.address().port}`;
const serviceKey = host => digest(origin + '/' + host.instance).slice(0, 12);
const folder = host => join(base, serviceKey(host));
async function run(command, args) {
  return new Promise((resolveRun, reject) => {
    const env = { ...process.env };
    if (process.platform === 'win32' && command === 'powershell.exe') for (const key of Object.keys(env)) if (key.toLowerCase() === 'psmodulepath') delete env[key];
    const child = spawn(command, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env });
    let output = ''; for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => { output = (output + chunk).slice(-16000); });
    child.once('error', reject); child.once('close', code => code === 0 ? resolveRun(output.trim()) : reject(new Error(`Native service operation failed: ${command} (${code}). ${output.slice(-1000)}`)));
  });
}
async function until(condition, label, timeout = 120_000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) { if (await condition()) return; await new Promise(resolveWait => setTimeout(resolveWait, 250)); }
  throw new Error('Timed out: ' + label);
}
try {
  // The real Linux shell loader deliberately uses a restrictive umask.
  if (process.platform === 'linux') process.umask(0o077);
  for (const host of hosts) await installProcessor({ panel: origin, code: host.code, instance: host.instance, base });
  await until(() => hosts.every(host => host.completed === 1), 'both installed services completing video jobs');
  assert.notEqual(hosts[0].credential, hosts[1].credential);
  for (const host of hosts) {
    if (process.platform === 'linux') {
      assert.equal(await run('systemctl', ['is-enabled', `nileframe-processor-${serviceKey(host)}.service`]), 'enabled');
      assert.equal((await stat(join(folder(host), 'private/config.json'))).mode & 0o007, 0);
    } else {
      const result = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `(Get-ScheduledTask -TaskName ${psQuote('Nileframe Processor ' + serviceKey(host))}).Triggers.CimClass.CimClassName`]);
      assert.match(result, /BootTrigger/);
      const principals = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `(Get-Acl -LiteralPath ${psQuote(join(folder(host), 'private/config.json'))}).Access | ForEach-Object { $_.IdentityReference.Translate([Security.Principal.SecurityIdentifier]).Value }`]);
      for (const sid of ['S-1-1-0', 'S-1-5-11', 'S-1-5-32-545']) assert.ok(!principals.split(/\s+/).includes(sid), 'Worker credentials must not be readable by ordinary users');
    }
  }
  const scratch = join(folder(hosts[0]), 'data/tmp'), victim = join(base, 'protected-link-probe');
  await mkdir(victim, { mode: 0o700 });
  const permissions = async () => process.platform === 'win32'
    ? run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `(Get-Acl -LiteralPath ${psQuote(victim)}).Sddl`])
    : String((await stat(victim)).mode);
  const before = await permissions();
  await until(async () => (await readdir(scratch)).length === 0, 'processor scratch cleanup');
  await rmdir(scratch); await symlink(victim, scratch, process.platform === 'win32' ? 'junction' : 'dir');
  await assert.rejects(() => installProcessor({ panel: origin, code: hosts[0].code, instance: hosts[0].instance, base }), /Unsafe worker data directory/);
  assert.equal(await permissions(), before, 'Repair must never change a substituted directory target');
  await unlink(scratch); await mkdir(scratch, { mode: 0o700 });
  await installProcessor({ panel: origin, code: hosts[0].code, instance: hosts[0].instance, base });
  assert.equal(hosts[0].enrollments, 1, 'Repair must retain the device identity and credential');
  const runningWorkers = async host => {
    const path = join(folder(host), 'releases') + sep;
    const commands = process.platform === 'win32'
      ? await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `Get-CimInstance Win32_Process -Filter "Name='node.exe'" | ForEach-Object { $_.CommandLine }`])
      : await run('ps', ['-eo', 'args']);
    return commands.split(/\r?\n/).filter(line => line.includes(path) && line.includes('index.mjs')).length;
  };
  await until(async () => await runningWorkers(hosts[0]) === 1, 'exactly one processor after service repair', 30_000);
  hosts[1].outage = true; const outageRequests = hosts[1].requests;
  await until(() => hosts[1].requests > outageRequests, 'temporary outage observed');
  assert.equal(existsSync(join(folder(hosts[1]), 'data/revoked')), false);
  hosts[1].outage = false; const restoredRequests = hosts[1].requests;
  await until(() => hosts[1].requests > restoredRequests, 'reconnection after outage');
  hosts[0].revoked = true;
  await until(() => existsSync(join(folder(hosts[0]), 'data/revoked')), 'revoked service stopping');
  const stopped = hosts[0].requests;
  await new Promise(resolveWait => setTimeout(resolveWait, 3000));
  assert.equal(hosts[0].requests, stopped, 'A revoked service must not keep restarting');
  assert.deepEqual(errors, []);
  console.log('Native service audit passed: two independent workers, actual video processing, startup registration, private credentials, repair, outage recovery and revocation.');
} catch (error) {
  for (const host of hosts) {
    const log = await readFile(join(folder(host), 'data/processor.log'), 'utf8').catch(() => 'No processor log.');
    console.error(log.slice(-5000));
    if (process.platform === 'linux') {
      await run('systemd-analyze', ['verify', join('/etc/systemd/system', `nileframe-processor-${serviceKey(host)}.service`)]).catch(reason => console.error(reason.message));
      const journal = await run('journalctl', ['-u', `nileframe-processor-${serviceKey(host)}.service`, '-n', '15', '--no-pager']).catch(() => 'No journal.');
      console.error(journal);
    }
  }
  throw error;
} finally {
  for (const host of hosts) {
    const key = serviceKey(host);
    if (process.platform === 'win32') await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `$task=Get-ScheduledTask -TaskName ${psQuote('Nileframe Processor ' + key)} -ErrorAction SilentlyContinue; if($task){Stop-ScheduledTask -InputObject $task -ErrorAction SilentlyContinue; Unregister-ScheduledTask -InputObject $task -Confirm:$false}`]).catch(() => undefined);
    else {
      const unit = `nileframe-processor-${key}.service`;
      await run('systemctl', ['disable', '--now', unit]).catch(() => undefined);
      const file = join('/etc/systemd/system', unit), text = await readFile(file, 'utf8').catch(() => '');
      if (text.includes(folder(host))) await unlink(file);
      await run('userdel', ['nfworker_' + key]).catch(() => undefined);
    }
  }
  if (process.platform === 'linux') await run('systemctl', ['daemon-reload']);
  server.closeAllConnections(); await new Promise(resolveClose => server.close(resolveClose));
  const target = resolve(base), parent = resolve(process.platform === 'win32' ? process.env.ProgramData : '/opt') + sep;
  assert.ok(target.startsWith(parent) && target.includes('NileframeProcessorAudit-'));
  await rm(target, { recursive: true, force: true });
}
