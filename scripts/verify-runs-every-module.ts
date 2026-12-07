import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { runVerifyModules } from './run-verify-modules.ts';

test('the suite runs every discovered verify module except the named entry points', async () => {
  const scratch = await mkdtemp(join(tmpdir(), 'gitea-axi-modules-'));
  try {
    const record = join(scratch, 'record.txt');
    const recorder = (name: string) =>
      `import { appendFileSync } from 'node:fs';\nappendFileSync(${JSON.stringify(record)}, ${JSON.stringify(name + '\n')});\n`;
    await writeFile(join(scratch, 'verify-added-later.ts'), recorder('verify-added-later'));
    await writeFile(join(scratch, 'verify-entry-point.ts'), recorder('verify-entry-point'));
    await writeFile(join(scratch, 'helper.ts'), recorder('helper'));
    await runVerifyModules(pathToFileURL(scratch + '/'), ['verify-entry-point.ts']);
    assert.equal(await readFile(record, 'utf8').catch(() => ''), 'verify-added-later\n');
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
});
