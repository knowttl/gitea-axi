import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { availableParallelism, tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { prepareVerificationPackage, denyNetworkOption, verificationTarballEnv } from './verification-package.ts';
import { verifyPackage } from './verify-package.ts';

const entry = fileURLToPath(new URL('verify.ts', import.meta.url));

// Check the explicit routes without importing executable scenarios into the suite process.
const manifest = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8')) as { scripts: Record<string, string> };
const commands = [manifest.scripts.test, manifest.scripts['test:full']].join(' ');
const wired = Array.from(commands.matchAll(/scripts\/(verify-[\w.-]+\.ts)\b/g), match => match[1]);
for (const file of [import.meta.filename, entry]) {
  for (const line of (await readFile(file, 'utf8')).split('\n')) {
    const imported = line.match(/^\s*(?:import (?!type ).* from |await import\()['"]\.\/(verify-[\w.-]+\.ts)['"]/);
    const spawned = line.match(/^\s*await run\(process\.execPath, \[['"]scripts\/(verify-[\w.-]+\.ts)['"]/);
    const name = imported?.[1] ?? spawned?.[1];
    if (name) wired.push(name);
  }
}
for (const name of await readdir(new URL('./', import.meta.url))) {
  if (!name.startsWith('verify-') || !name.endsWith('.ts')) continue;
  const count = wired.filter(route => route === name).length;
  assert(count, 'Unwired verification module: ' + name);
  assert.equal(count, 1, 'Duplicate verification route: ' + name);
}

const scratch = await mkdtemp(join(tmpdir(), 'gitea-axi-package-'));
try {
  const prepared = prepareVerificationPackage(scratch);
  await verifyPackage(prepared);
  await import('./verify-runtime.ts');
  await import('./verify-gate.ts');
  await import('./verify-git.ts');
  await import('./verify-live-reads.ts');

  const env = {
    ...process.env,
    [verificationTarballEnv]: prepared.tarball,
    NODE_OPTIONS: [process.env.NODE_OPTIONS, denyNetworkOption].filter(Boolean).join(' '),
  };
  async function verifyScenario(task: string) {
    const child = spawn(process.execPath, [entry, '--task', task], { stdio: 'inherit', env });
    const [code] = await once(child, 'close');
    assert.equal(code, 0, 'Offline verification failed: ' + task);
  }

  await verifyScenario('S1.1');
  const tasks = ['S2.1', 'S2.2', 'S2.3', 'S2.4', 'S3.1', 'S3.2', 'S3.3', 'S3.4', 'S3.5', 'S4.1', 'S4.2', 'S4.3', 'S5.1', 'S5.2', 'S6.1', 'S6.2', 'S6.3', 'S6.4'];
  const width = process.env.GITEA_AXI_REPORT || process.env.GITEA_AXI_ARTIUM_ROOT ? 1 : Math.min(4, availableParallelism());
  const remaining = tasks.values();
  let failure: { error: unknown } | undefined;
  const workers = Array.from({ length: width }, async () => {
    while (!failure) {
      const next = remaining.next();
      if (next.done) return;
      try {
        await verifyScenario(next.value);
      } catch (error) {
        failure ??= { error };
      }
    }
  });
  await Promise.all(workers);
  if (failure) throw failure.error;
} finally {
  await rm(scratch, { recursive: true, force: true });
}
