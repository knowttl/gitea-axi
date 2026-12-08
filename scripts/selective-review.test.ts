import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { planSelectiveTests } from './selective-plan.ts';

const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { scripts: Record<string, string> };

test('selective plan runs the retired-gate guard when docs ship with a mapped source file', () => {
  assert.deepEqual(planSelectiveTests(['src/search.ts', 'README.md']), {
    mode: 'selective',
    files: ['README.md', 'src/search.ts'],
    modules: ['verify-gate'],
    tasks: ['S5.2'],
  });
});

test('clean dependency preparation is a package script', () => {
  assert.equal(manifest.scripts.setup, 'npm ci --ignore-scripts');
});
