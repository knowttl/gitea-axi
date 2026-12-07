import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

test('every verify script is selected by npm test', () => {
  const dir = new URL('./', import.meta.url);
  const entries = ['verify-suite.ts', 'verify.ts'].map((name) => readFileSync(new URL(name, dir), 'utf8')).join('\n');
  const scripts = readdirSync(dir).filter((name) => /^verify-.+\.ts$/.test(name) && name !== 'verify-suite.ts');
  const missing = scripts.filter((name) => !entries.includes(name));
  assert.deepEqual(missing, []);
});
