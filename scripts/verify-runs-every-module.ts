import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFile, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

test('npm test entry point runs a verify module it was never told about and skips none of the others', async () => {
  const scratch = await mkdtemp(join(tmpdir(), 'gitea-axi-suite-'));
  try {
    const record = join(scratch, 'record.txt');
    const recorder = (name: string) =>
      `import { appendFileSync } from 'node:fs';\nappendFileSync(${JSON.stringify(record)}, ${JSON.stringify(name + '\n')});\n`;
    await copyFile(fileURLToPath(new URL('verify-suite.ts', import.meta.url)), join(scratch, 'verify-suite.ts'));
    await writeFile(join(scratch, 'verification-package.ts'),
      "export const verificationTarballEnv = 'GITEA_AXI_VERIFY_TARBALL';\nexport const denyNetworkOption = '--no-warnings';\nexport function prepareVerificationPackage() { return { tarball: 'none' }; }\n");
    await writeFile(join(scratch, 'verify-package.ts'), 'export async function verifyPackage() {}\n');
    await writeFile(join(scratch, 'verify.ts'), 'process.exit(0);\n');
    await writeFile(join(scratch, 'verify-added-later.ts'), recorder('verify-added-later'));
    await writeFile(join(scratch, 'verify-credentials.ts'), recorder('verify-credentials'));
    await writeFile(join(scratch, 'helper.ts'), recorder('helper'));
    const result = spawnSync(process.execPath, [join(scratch, 'verify-suite.ts')], { encoding: 'utf8', env: { ...process.env, GITEA_AXI_REPORT: '1' } });
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.equal(await readFile(record, 'utf8').catch(() => ''), 'verify-added-later\n');
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
});
