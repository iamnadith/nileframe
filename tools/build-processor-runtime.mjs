import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const folder = join(root, 'workers', 'backend-processor');
const source = JSON.parse(await readFile(join(folder, 'package.json'), 'utf8'));
const compiled = await build({ entryPoints: [join(folder, 'src/index.ts')], bundle: true, write: false,
  platform: 'node', target: 'node22', format: 'esm', packages: 'external', tsconfig: join(folder, 'tsconfig.json') });
const contents = {
  'index.mjs': compiled.outputFiles[0].text,
  'package.json': JSON.stringify({ ...source, scripts: { start: 'node index.mjs' } }, null, 2),
  'package-lock.json': await readFile(join(folder, 'package-lock.json'), 'utf8'),
  'supervisor.mjs': await readFile(join(root, 'public/install/processor-supervisor.mjs'), 'utf8'),
};
const digest = value => createHash('sha256').update(value).digest('hex');
const files = Object.entries(contents).map(([name, content]) => ({ name, content, sha256: digest(content) }));
const version = digest(files.map(file => `${file.name}:${file.sha256}`).join('\n'));
const output = join(root, 'public', 'install');
await mkdir(output, { recursive: true });
const temporary = join(output, `.processor-runtime-${process.pid}.tmp`);
await writeFile(temporary, JSON.stringify({ version, files }));
await rename(temporary, join(output, 'processor-runtime.json'));
console.log(`Processor runtime prepared: ${version.slice(0, 12)}`);
