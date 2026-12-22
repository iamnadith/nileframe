import { createHash, randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import { constants, existsSync } from 'node:fs';
import { chmod, chown, lstat, mkdir, open, readFile, readdir, rename, unlink, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const digest = value => createHash('sha256').update(value).digest('hex');
const safePath = value => { if (/[\r\n\0]/.test(value)) throw new Error('Invalid service path.'); return value; };
export const psQuote = value => "'" + safePath(value).replaceAll("'", "''") + "'";
export const unitQuote = value => '"' + safePath(value).replaceAll('\\', '\\\\').replaceAll('"', '\\"').replaceAll('%', '%%') + '"';
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export function panelOrigin(value) {
  const url = new URL(value);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(url.hostname))) throw new Error('Use the HTTPS Panel URL.');
  if (url.username || url.password || url.pathname !== '/' || url.search || url.hash) throw new Error('Panel URL must be an origin.');
  return url.origin;
}
export async function fetchBounded(url, options = {}, maxBytes = 4 * 1024 * 1024) {
  const response = await fetch(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(60_000) });
  if (!response.ok) throw new Error(`Panel request failed (${response.status}).`);
  let total = 0; const chunks = [];
  for await (const chunk of response.body) { total += chunk.length; if (total > maxBytes) throw new Error('Panel response is too large.'); chunks.push(chunk); }
  return Buffer.concat(chunks).toString('utf8');
}
export function validateRuntime(runtime) {
  const expected = new Set(['index.mjs', 'package.json', 'package-lock.json', 'supervisor.mjs']);
  if (!/^[a-f0-9]{64}$/.test(runtime?.version) || !Array.isArray(runtime.files) || runtime.files.length !== expected.size) throw new Error('Invalid worker runtime.');
  for (const file of runtime.files) {
    if (!expected.delete(file.name) || typeof file.content !== 'string' || file.content.length > 3 * 1024 * 1024 || digest(file.content) !== file.sha256) throw new Error('Worker runtime integrity check failed.');
  }
  if (digest(runtime.files.map(file => `${file.name}:${file.sha256}`).join('\n')) !== runtime.version) throw new Error('Worker runtime version mismatch.');
  return runtime;
}
function run(command, args, options = {}) {
  return new Promise((resolveRun, reject) => {
    const env = { ...process.env, ...options.env };
    // PowerShell 7's module path cannot be reused by Windows PowerShell 5.1.
    if (process.platform === 'win32' && command === 'powershell.exe') {
      for (const key of Object.keys(env)) if (key.toLowerCase() === 'psmodulepath') delete env[key];
    }
    const child = spawn(command, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], ...options, env });
    let output = '';
    child.stdout?.on('data', chunk => { output = (output + chunk).slice(-32000); });
    child.stderr?.on('data', chunk => { output = (output + chunk).slice(-32000); });
    child.once('error', () => reject(new Error('Required system tool is unavailable.')));
    child.once('close', code => code === 0 ? resolveRun(output.trim()) : reject(new Error(`Setup command failed: ${command.split(/[\\/]/).pop()} (${code}). ${output.trim().slice(-4000)}`)));
  });
}
async function atomicJson(file, data) {
  const temporary = file + '.new';
  await writeFile(temporary, JSON.stringify(data), { mode: 0o600 });
  await rename(temporary, file);
}
async function clearLinuxAcl(folder) {
  try { await run('setfacl', ['--physical', '--remove-all', '--remove-default', '--', folder]); }
  catch {
    // Normal POSIX hosts do not need ACL utilities. Inherited named grants
    // must be removed before this directory can contain service credentials.
    const permissions = await run('ls', ['-ld', '--', folder], { env: { LC_ALL: 'C' } });
    if (permissions.split(/\s/)[0].includes('+')) throw new Error('Install the Linux acl utilities, then run setup again.');
  }
}
async function prepareBase(base) {
  if (resolve(base) === resolve(homedir()) || resolve(base) === resolve(base, '..')) throw new Error('Choose a dedicated installation directory.');
  if (existsSync(base)) {
    const stat = await lstat(base);
    if (stat.isSymbolicLink() || !stat.isDirectory()) throw new Error('Unsafe installation directory.');
    if (process.platform !== 'win32' && (stat.uid !== process.getuid() || stat.mode & 0o022)) throw new Error('Installation directory has unsafe permissions.');
    const marker = JSON.parse(await readFile(join(base, '.processor-base'), 'utf8').catch(() => '{}'));
    if (marker.kind !== 'nileframe-processor-base' && (await readdir(base)).length) throw new Error('Installation directory is already in use.');
  } else await mkdir(base, { recursive: true, mode: 0o755 });
  if (process.platform === 'win32') {
    await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `
      $ErrorActionPreference='Stop'
      $sid=[Security.Principal.WindowsIdentity]::GetCurrent().User
      $owner=(Get-Acl -LiteralPath ${psQuote(base)}).GetOwner([Security.Principal.SecurityIdentifier]).Value
      if($owner -notin @($sid.Value,'S-1-5-18','S-1-5-32-544')){throw 'Installation directory belongs to another user.'}
      $acl=New-Object Security.AccessControl.DirectorySecurity
      $acl.SetOwner($sid)
      $acl.SetAccessRuleProtection($true,$false)
      foreach($id in @($sid.Value,'S-1-5-18')){
        $identity=New-Object Security.Principal.SecurityIdentifier($id)
        $rule=New-Object Security.AccessControl.FileSystemAccessRule($identity,'FullControl','ContainerInherit,ObjectInherit','None','Allow')
        $acl.AddAccessRule($rule)
      }
      $service=New-Object Security.Principal.SecurityIdentifier('S-1-5-19')
      $acl.AddAccessRule((New-Object Security.AccessControl.FileSystemAccessRule($service,'ReadAndExecute','Allow')))
      Set-Acl -LiteralPath ${psQuote(base)} -AclObject $acl
    `]);
  } else { await clearLinuxAcl(base); await chmod(base, 0o755); }
  await writeFile(join(base, '.processor-base'), JSON.stringify({ kind: 'nileframe-processor-base' }), { mode: 0o644 });
}
async function privateRoot(root) {
  if (existsSync(root)) {
    const stat = await lstat(root);
    if (stat.isSymbolicLink() || !stat.isDirectory()) throw new Error('Installation directory is not a regular directory.');
    const marker = JSON.parse(await readFile(join(root, 'installation.json'), 'utf8').catch(() => '{}'));
    if (marker.kind !== 'nileframe-processor') throw new Error('Installation directory is already in use.');
    if (process.platform !== 'win32' && (stat.uid !== process.getuid() || stat.mode & 0o022)) throw new Error('Installation directory has unsafe ownership or permissions.');
  } else await mkdir(root, { recursive: true, mode: 0o700 });
  if (process.platform === 'linux') await clearLinuxAcl(root);
  if (process.platform === 'win32') {
    const identity = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '[Security.Principal.WindowsIdentity]::GetCurrent().User.Value']);
    const owner = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `(Get-Acl -LiteralPath ${psQuote(root)}).GetOwner([Security.Principal.SecurityIdentifier]).Value`]);
    if (![identity, 'S-1-5-18', 'S-1-5-32-544'].includes(owner)) throw new Error('Installation directory belongs to another user.');
    await run('icacls.exe', [root, '/inheritance:r', '/grant:r', `*${identity}:(OI)(CI)F`, '/grant:r', '*S-1-5-18:(OI)(CI)F']);
  }
  await mkdir(join(root, 'private'), { recursive: true, mode: 0o700 });
  await mkdir(join(root, 'data', 'tmp'), { recursive: true, mode: 0o700 });
  for (const folder of [join(root, 'private'), join(root, 'data'), join(root, 'data', 'tmp')]) {
    const stat = await lstat(folder);
    if (stat.isSymbolicLink() || !stat.isDirectory()) throw new Error('Unsafe worker data directory.');
    if (process.platform === 'linux') await clearLinuxAcl(folder);
  }
}
async function lockInstallation(root) {
  const file = join(root, 'install.lock');
  try { await writeFile(file, String(process.pid), { flag: 'wx', mode: 0o600 }); }
  catch (error) {
    if (error.code !== 'EEXIST') throw error;
    const pid = Number(await readFile(file, 'utf8'));
    let alive = false; try { if (Number.isInteger(pid) && pid > 0) { process.kill(pid, 0); alive = true; } } catch (reason) { if (reason.code === 'EPERM') alive = true; }
    if (alive) throw new Error('Another setup is running for this panel.');
    await unlink(file); await writeFile(file, String(process.pid), { flag: 'wx', mode: 0o600 });
  }
  return () => unlink(file).catch(() => undefined);
}
async function installService(root, key) {
  const supervisor = join(root, 'supervisor.mjs');
  if (process.platform === 'win32') {
    await run('icacls.exe', [root, '/grant:r', '*S-1-5-19:(OI)(CI)RX']);
    await run('icacls.exe', [join(root, 'data'), '/L', '/grant:r', '*S-1-5-19:(OI)(CI)M']);
    const task = `Nileframe Processor ${key}`;
    await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `
      $ErrorActionPreference='Stop'
      Stop-ScheduledTask -TaskName ${psQuote(task)} -ErrorAction SilentlyContinue
      $action=New-ScheduledTaskAction -Execute ${psQuote(process.execPath)} -Argument ${psQuote('"' + supervisor + '"')} -WorkingDirectory ${psQuote(root)}
      $trigger=New-ScheduledTaskTrigger -AtStartup
      $principal=New-ScheduledTaskPrincipal -UserId 'NT AUTHORITY\\LOCAL SERVICE' -LogonType ServiceAccount -RunLevel Limited
      $settings=New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
      Register-ScheduledTask -TaskName ${psQuote(task)} -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null
      Start-ScheduledTask -TaskName ${psQuote(task)}
    `]);
  } else if (process.platform === 'linux') {
    const serviceUser = 'nfworker_' + key;
    if (process.getuid() !== 0) throw new Error('Run the Linux setup command with sudo to install its service.');
    await run('id', ['-u', serviceUser]).catch(() => run('useradd', ['--system', '--no-create-home', '--home-dir', join(root, 'data'), '--shell', '/usr/sbin/nologin', serviceUser]));
    const uid = Number(await run('id', ['-u', serviceUser])), gid = Number(await run('id', ['-g', serviceUser]));
    await chmod(root, 0o755); await chmod(join(root, 'private'), 0o750); await chown(join(root, 'private'), 0, gid);
    await chmod(join(root, 'private', 'config.json'), 0o640); await chown(join(root, 'private', 'config.json'), 0, gid);
    for (const folder of [join(root, 'data'), join(root, 'data', 'tmp')]) {
      // The service owns its scratch directory. A repair must never follow a
      // substituted link while applying privileged ownership/permission changes.
      const directory = await open(folder, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
      try { await directory.chown(uid, gid); await directory.chmod(0o700); }
      finally { await directory.close(); }
    }
    const unit = `nileframe-processor-${key}.service`;
    await writeFile(join('/etc/systemd/system', unit), `[Unit]\nDescription=Nileframe video processor\nWants=network-online.target\nAfter=network-online.target\n\n[Service]\nType=simple\nUser=${serviceUser}\nGroup=${serviceUser}\nWorkingDirectory=${safePath(root).replaceAll('%', '%%')}\nExecStart=${unitQuote(process.execPath)} ${unitQuote(supervisor)}\nRestart=on-failure\nRestartSec=10\nTimeoutStopSec=30\nNoNewPrivileges=true\nPrivateTmp=true\nProtectSystem=strict\nProtectHome=true\nReadWritePaths=${unitQuote(join(root, 'data'))}\n\n[Install]\nWantedBy=multi-user.target\n`, { mode: 0o644 });
    await run('systemctl', ['daemon-reload']);
    await run('systemctl', ['enable', unit]); await run('systemctl', ['restart', unit]);
  } else throw new Error('Automatic service setup supports Windows and systemd Linux.');
}

export async function installProcessor(options) {
  // The shell loader uses 077 for downloads. Runtime scripts and npm packages
  // must remain readable by the unprivileged service; secrets have explicit modes.
  const previousUmask = process.umask(0o022);
  try { return await installProcessorRuntime(options); }
  finally { process.umask(previousUmask); }
}

async function installProcessorRuntime({ panel: panelValue, code, instance, base }) {
  const panel = panelOrigin(panelValue);
  if (!/^[A-Za-z0-9_-]{43}$/.test(code)) throw new Error('A valid setup code is required.');
  if (!uuid.test(instance ?? '')) throw new Error('A valid worker instance is required.');
  instance = instance.toLowerCase();
  if (Number(process.versions.node.split('.')[0]) < 22) throw new Error('Node.js 22 or newer is required.');
  if (!['win32', 'linux'].includes(process.platform)) throw new Error('Use Windows or systemd Linux for automatic service installation.');
  if (process.arch !== 'x64') throw new Error('Automatic service setup currently requires an x64 host.');
  const key = digest(panel + '/' + instance).slice(0, 12);
  const installationBase = resolve(base ?? (process.platform === 'win32' ? join(process.env.ProgramData || 'C:/ProgramData', 'NileframeProcessors') : '/opt/nileframe-processors'));
  await prepareBase(installationBase);
  const root = join(installationBase, key);
  await privateRoot(root);
  await writeFile(join(root, 'installation.json'), JSON.stringify({ kind: 'nileframe-processor', panel }), { mode: 0o644 });
  const unlock = await lockInstallation(root);
  try {
    const file = join(root, 'private', 'config.json');
    let config = JSON.parse(await readFile(file, 'utf8').catch(() => '{}'));
    if (config.panel && config.panel !== panel) throw new Error('This installation belongs to another panel.');
    let authorized = false;
    if (/^[A-Za-z0-9_-]{43}$/.test(config.credential ?? '')) {
      const probe = await fetch(panel + '/api/v1/processor/jobs/config', { redirect: 'error', signal: AbortSignal.timeout(30_000), headers: { authorization: `Bearer ${config.credential}` } });
      if (probe.ok) { const data = await probe.json(); config.processorId = data.processorId; authorized = true; }
      else if (probe.status !== 401) throw new Error('The panel is temporarily unavailable. Retry this command.');
    }
    if (!authorized) {
      config = { panel, credential: config.code === code ? config.credential : randomBytes(32).toString('base64url'), code };
      if (!/^[A-Za-z0-9_-]{43}$/.test(config.credential ?? '')) config.credential = randomBytes(32).toString('base64url');
      await atomicJson(file, config);
      const enrolled = JSON.parse(await fetchBounded(panel + '/api/v1/processor/enroll', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code, instance, credential: config.credential }) }, 4096));
      config.processorId = enrolled.processorId;
    }
    if (!uuid.test(config.processorId ?? '') || config.processorId !== instance) throw new Error('Panel returned an invalid worker identity.');
    console.log('Worker registered. Preparing its runtime...');
    const runtime = validateRuntime(JSON.parse(await fetchBounded(panel + '/install/processor-runtime.json')));
    const release = join(root, 'releases', runtime.version);
    await mkdir(release, { recursive: true, mode: 0o755 });
    if (!existsSync(join(release, 'complete'))) {
      for (const asset of runtime.files) await writeFile(join(release, asset.name), asset.content, { mode: 0o644 });
      const npm = [join(dirname(process.execPath), 'node_modules/npm/bin/npm-cli.js'), join(dirname(process.execPath), '../lib/node_modules/npm/bin/npm-cli.js')].find(existsSync);
      if (!npm) throw new Error('The Node.js runtime does not include npm.');
      await run(process.execPath, [npm, 'ci', '--omit=dev', '--no-audit', '--no-fund'], { cwd: release });
      const verified = await run(process.execPath, ['--input-type=module', '-e', "import {spawnSync} from 'node:child_process';import ffmpeg from 'ffmpeg-static';import ffprobe from 'ffprobe-static';for(const file of[ffmpeg,ffprobe.path]){const r=spawnSync(file,['-version'],{stdio:'ignore',timeout:15000});if(r.status!==0)process.exit(1)}"], { cwd: release });
      void verified;
      await writeFile(join(release, 'complete'), 'ready\n', { mode: 0o644 });
    }
    const supervisor = runtime.files.find(asset => asset.name === 'supervisor.mjs').content;
    await writeFile(join(root, 'supervisor.mjs'), supervisor, { mode: 0o644 });
    config = { panel, credential: config.credential, processorId: config.processorId, version: runtime.version };
    await atomicJson(file, config);
    await unlink(join(root, 'data', 'revoked')).catch(error => { if (error.code !== 'ENOENT') throw error; });
    await installService(root, key);
    console.log('Processor installed and started. It reconnects automatically; no static IP or inbound port is needed.');
    console.log('Return to Workers to check its heartbeat. Logs: ' + join(root, 'data', 'processor.log'));
    return { root, processorId: config.processorId };
  } finally { await unlock(); }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2), options = {};
  for (let i = 0; i < args.length; i += 2) { if (!['--panel', '--code', '--instance', '--base'].includes(args[i]) || !args[i + 1]) throw new Error('Invalid setup arguments.'); options[args[i].slice(2)] = args[i + 1]; }
  installProcessor(options).catch(error => { console.error(error.message); process.exitCode = 1; });
}
