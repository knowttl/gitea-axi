import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readdirSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { availableParallelism, tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { prepareVerificationPackage, denyNetworkOption, verificationTarballEnv } from './verification-package.ts';
import { verifyPackage } from './verify-package.ts';

const entryPoints = [
  'verify-suite.ts',
  'verify-package.ts',
  'verify-credentials.ts',
  'verify-discovery.ts',
  'verify-local.ts',
  'verify-transfers-values.ts',
  'verify-repositories-releases.ts',
  'verify-pulls.ts',
  'verify-stage-five.ts',
  'verify-writes.ts',
  'verify-reads.ts',
];
const entry = fileURLToPath(new URL('verify.ts', import.meta.url));
const scratch = await mkdtemp(join(tmpdir(), 'gitea-axi-package-'));
try {
  const prepared = prepareVerificationPackage(scratch);
  await verifyPackage(prepared);
  const directory = new URL('./', import.meta.url);
  const discovered = readdirSync(directory)
    .filter((name) => /^verify-.+\.ts$/.test(name) && !entryPoints.includes(name))
    .sort();
  for (const name of discovered) await import(new URL(name, directory).href);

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
