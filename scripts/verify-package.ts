import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { prepareVerificationPackage, runOffline } from './verification-package.ts';

const root = fileURLToPath(new URL('../', import.meta.url));

// Published sources pinned by the admission inventory; no external fixture is needed at test time.
const modules = ['main', 'api', 'reads', 'ci', 'search', 'writes', 'output', 'pulls', 'repo-workflows', 'releases',
  'attachments', 'action-values', 'registry', 'credentials', 'repository', 'private-file', 'error', 'transport'];
const data = ['generated/host-inventory.json', 'generated/routes.json', 'schemas/vendor.json', 'axi-credential.schema.json'];

export async function verifyPackage({ scratch, prefix, tarball, installed, bin }: ReturnType<typeof prepareVerificationPackage>) {
  const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8')) as { name: string; version: string; bin: Record<string, string> };
  assert.equal(pkg.name, '@knowttl/gitea-axi');
  assert.deepEqual(pkg.bin, { 'gitea-axi': 'dist/cli.js', 'gitea-axi-hook': 'dist/gitea-axi-hook.js' });
  const licenses = (await readdir(root)).filter(name => /license|notice/i.test(name));
  const required = ['package.json', 'README.md', ...licenses, ...data, 'dist/cli.js', 'dist/gitea-axi-hook.js', ...modules.map(name => `dist/${name}.js`)];
  const allowed = new Set([...required,
    ...['catalogue', 'git', 'hooks', 'local-workflows', 'stacks', 'vendor.generated'].map(name => `dist/${name}.js`),
    'schemas/catalogue.json', 'schemas/responses.json', 'generated/SKILL.md', 'generated/help.txt']);
  const files = runOffline('tar', ['-tzf', tarball], scratch).trim().split('\n');
  for (const name of required) assert(files.includes(`package/${name}`), `Missing published file: ${name}`);
  for (const path of files) {
    assert(allowed.has(path.replace(/^package\//, '')), `Unexpected published file: ${path}`);
  }
  const installedPkg = JSON.parse(await readFile(join(installed, 'package.json'), 'utf8')) as typeof pkg;
  assert.deepEqual([installedPkg.name, installedPkg.version, installedPkg.bin], [pkg.name, pkg.version, pkg.bin]);
  const linkedBin = join(prefix, 'node_modules', '.bin', 'gitea-axi');
  assert.equal(await realpath(linkedBin), bin);
  assert.equal(await realpath(join(prefix, 'node_modules', '.bin', 'gitea-axi-hook')), join(installed, 'dist', 'gitea-axi-hook.js'));
  assert.match(runOffline(linkedBin, ['--help'], scratch), /gitea-axi/);
  assert.equal(runOffline(linkedBin, ['--version'], scratch), pkg.version + '\n');
  for (const path of data) JSON.parse(await readFile(join(installed, path), 'utf8'));
  // Resolve and import in a child rooted at the installed consumer, under the outbound deny preload.
  runOffline(process.execPath, ['--input-type=module', '-e',
    `for (const name of ${JSON.stringify(modules)}) await import(import.meta.resolve('@knowttl/gitea-axi/dist/' + name + '.js'));`], prefix);
  console.log('Package contract passed');
}

if (import.meta.main) {
  const scratch = await mkdtemp(join(tmpdir(), 'gitea-axi-package-'));
  try {
    await verifyPackage(prepareVerificationPackage(scratch));
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}
