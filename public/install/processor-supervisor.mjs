import { spawn } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const data = join(root, 'data');
mkdirSync(join(data, 'tmp'), { recursive: true, mode: 0o700 });
const revoked = join(data, 'revoked');
if (existsSync(revoked)) process.exit(0);
const config = JSON.parse(readFileSync(join(root, 'private', 'config.json'), 'utf8'));
const logFile = join(data, 'processor.log');
function log(chunk) {
  if (existsSync(logFile) && statSync(logFile).size > 5 * 1024 * 1024) {
    if (existsSync(logFile + '.2')) unlinkSync(logFile + '.2');
    if (existsSync(logFile + '.1')) renameSync(logFile + '.1', logFile + '.2');
    renameSync(logFile, logFile + '.1');
  }
  appendFileSync(logFile, chunk, { mode: 0o600 });
}
const environment = Object.fromEntries(['PATH', 'SystemRoot', 'WINDIR', 'HOME', 'USERPROFILE', 'LOCALAPPDATA', 'APPDATA', 'ProgramData', 'HTTP_PROXY', 'HTTPS_PROXY', 'NO_PROXY', 'NODE_EXTRA_CA_CERTS']
  .filter(key => process.env[key]).map(key => [key, process.env[key]]));
Object.assign(environment, { MEDIA_PANEL_BASE_URL: config.panel, BACKEND_PROCESSOR_SHARED_SECRET: config.credential,
  BACKEND_PROCESSOR_ID: config.processorId, NILEFRAME_SERVICE_PROCESSOR: '1', TEMP: join(data, 'tmp'), TMP: join(data, 'tmp'), TMPDIR: join(data, 'tmp') });
let child, stopping = false, attempt = 0, timer;
function start() {
  if (stopping) return;
  const began = Date.now();
  child = spawn(process.execPath, [join(root, 'releases', config.version, 'index.mjs')], {
    cwd: join(root, 'releases', config.version), env: environment, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  });
  child.stdout.on('data', log); child.stderr.on('data', log);
  child.on('error', () => log('Processor could not start.\n'));
  child.once('close', code => {
    child = undefined;
    if (stopping) return;
    if (code === 75) { writeFileSync(revoked, 'Credential expired or revoked. Run setup again.\n', { mode: 0o600 }); process.exit(0); }
    if (Date.now() - began > 300_000) attempt = 0;
    const delay = Math.min(60_000, 1000 * 2 ** Math.min(attempt++, 6));
    log(`Processor stopped; retrying in ${delay / 1000}s.\n`);
    timer = setTimeout(start, delay);
  });
}
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => {
  stopping = true; clearTimeout(timer);
  if (child) { child.kill('SIGTERM'); setTimeout(() => { child?.kill('SIGKILL'); }, 20_000).unref(); }
});
start();
