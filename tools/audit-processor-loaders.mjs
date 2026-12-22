// Full shell/PowerShell download path; disposable elevated CI hosts only.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes, randomUUID, X509Certificate } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:https';
import { tmpdir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { psQuote } from '../public/install/processor-bootstrap.mjs';

assert.equal(process.env.NILEFRAME_DISPOSABLE_SERVICE_AUDIT, '1', 'Requires an explicitly disposable elevated host.');
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const temporary = await mkdtemp(join(tmpdir(), 'nf-loader-audit-'));
const key = join(temporary, 'key.pem'), certificate = join(temporary, 'certificate.pem');
const code = randomBytes(32).toString('base64url'), instance = randomUUID();
let server, thumbprint;
async function run(command, args, extraEnv = {}) {
  const env = { ...process.env, ...extraEnv };
  if (process.platform === 'win32' && command === 'powershell.exe') for (const name of Object.keys(env)) if (name.toLowerCase() === 'psmodulepath') delete env[name];
  return new Promise((resolveRun, reject) => {
    const child = spawn(command, args, { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => { output = (output + chunk).slice(-24000); });
    child.once('error', reject);
    child.once('close', status => status === 0 ? resolveRun(output) : reject(new Error(`Loader audit command failed (${status}): ${output}`)));
  });
}
try {
  const openssl = process.platform === 'win32' ? join(process.env.ProgramFiles, 'Git/usr/bin/openssl.exe') : 'openssl';
  await run(openssl, ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=Nileframe disposable loader audit', '-addext', 'subjectAltName=IP:127.0.0.1', '-keyout', key, '-out', certificate]);
  const cert = await readFile(certificate), privateKey = await readFile(key);
  let origin;
  // This fixture checks the command's binding, then exercises the real native
  // bootstrap and video services using the Node binary installed by the loader.
  const fixture = () => `import assert from 'node:assert/strict';
    const args=process.argv.slice(2),value=name=>args[args.indexOf(name)+1];
    assert.equal(value('--panel'),${JSON.stringify(origin)});
    assert.equal(value('--code'),${JSON.stringify(code)});
    assert.equal(value('--instance'),${JSON.stringify(instance)});
    await import(${JSON.stringify(pathToFileURL(join(root, 'tools/audit-installed-processor.mjs')).href)});`;
  server = createServer({ key: privateKey, cert }, (request, response) => {
    if (request.url === '/install/processor.ps1' || request.url === '/install/processor.sh') {
      const file = request.url.split('/').pop();
      response.setHeader('content-type', file.endsWith('.ps1') ? 'application/octet-stream' : 'application/x-sh');
      readFile(join(root, 'public/install', file)).then(data => response.end(data)).catch(() => { response.statusCode = 500; response.end(); }); return;
    }
    if (request.url !== '/install/processor-bootstrap.mjs') { response.statusCode = 404; return response.end(); }
    response.setHeader('content-type', 'text/javascript'); response.end(fixture());
  }).listen(0, '127.0.0.1');
  await once(server, 'listening'); origin = `https://127.0.0.1:${server.address().port}`;
  let output;
  if (process.platform === 'win32') {
    thumbprint = new X509Certificate(cert).fingerprint.replaceAll(':', '');
    await run('certutil.exe', ['-addstore', 'Root', certificate]);
    const command = `& ([scriptblock]::Create([Text.Encoding]::UTF8.GetString((Invoke-WebRequest -UseBasicParsing -Uri ${psQuote(origin + '/install/processor.ps1')}).RawContentStream.ToArray()))) -PanelUrl ${psQuote(origin)} -Code ${psQuote(code)} -Instance ${psQuote(instance)}`;
    output = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command]);
    output += await run('pwsh.exe', ['-NoProfile', '-NonInteractive', '-Command', command]);
  } else {
    assert.equal(process.getuid(), 0);
    const authorities = join(temporary, 'ca-bundle.pem');
    await writeFile(authorities, Buffer.concat([await readFile('/etc/ssl/certs/ca-certificates.crt'), Buffer.from('\n'), cert]), { mode: 0o600 });
    const script = join(temporary, 'processor.sh');
    await run('curl', ['--fail', '--silent', '--show-error', '--proto', '=https', origin + '/install/processor.sh', '-o', script], { CURL_CA_BUNDLE: authorities });
    output = await run('bash', [script, '--panel', origin, '--code', code, '--instance', instance], { CURL_CA_BUNDLE: authorities });
  }
  assert.match(output, /Native service audit passed/); console.log(output);
  console.log('Full installer loader passed: official Node download/checksum/extraction, TLS bootstrap delivery, exact command binding and real startup workers.');
} finally {
  if (server) { server.closeAllConnections(); await new Promise(resolveClose => server.close(resolveClose)); }
  if (thumbprint) await run('certutil.exe', ['-delstore', 'Root', thumbprint]);
  const target = resolve(temporary), parent = resolve(tmpdir()) + sep;
  assert.ok(target.startsWith(parent) && target.includes('nf-loader-audit-'));
  await rm(target, { recursive: true, force: true });
}
