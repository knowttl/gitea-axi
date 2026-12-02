import assert from 'node:assert/strict';
import { planSelectiveTests } from './selective-plan.ts';

assert.deepEqual(planSelectiveTests([]), { mode: 'no-changes', files: [] });

assert.deepEqual(planSelectiveTests(['README.md', 'docs/catalogue-contract.md', 'CONTRIBUTING.md']), {
  mode: 'docs-only',
  files: ['CONTRIBUTING.md', 'README.md', 'docs/catalogue-contract.md'],
});

const sharedFiles = [
  'package.json',
  'package-lock.json',
  '.nvmrc',
  'tsconfig.json',
  'tsconfig.tooling.json',
  'eslint.config.ts',
  'axi-credential.schema.json',
  'src/main.ts',
  'src/cli.ts',
  'src/api.ts',
  'src/error.ts',
  'src/transport.ts',
  'src/registry.ts',
  'src/catalogue.ts',
  'src/credentials.ts',
  'src/output.ts',
  'src/private-file.ts',
  'src/reads.ts',
  'src/writes.ts',
  'src/vendor.generated.ts',
  'scripts/verify-suite.ts',
  'scripts/verify.ts',
  'scripts/read-host.ts',
  'scripts/deny-network.ts',
  'scripts/generate.ts',
  'scripts/test-selective.ts',
  'scripts/selective-plan.ts',
  'test/fixtures/S2/reads.json',
  'schemas/responses.json',
  'generated/routes.json',
  'evidence/hashes.json',
  '.github/workflows/release-please.yml',
];

for (const file of sharedFiles) {
  const plan = planSelectiveTests([file]);
  assert.equal(plan.mode, 'full', `Expected full-suite fallback for shared file ${file}`);
  assert.deepEqual(plan.reasons, [`shared file: ${file}`]);
}

const unmappedPlan = planSelectiveTests(['src/future-feature.ts']);
assert.equal(unmappedPlan.mode, 'full');
assert.deepEqual(unmappedPlan.reasons, ['unmapped file: src/future-feature.ts']);

assert.deepEqual(planSelectiveTests(['src/ci.ts']), {
  mode: 'selective',
  files: ['src/ci.ts'],
  modules: ['verify-live-reads'],
  tasks: ['S5.1'],
});

assert.deepEqual(planSelectiveTests(['src/search.ts', 'README.md']), {
  mode: 'selective',
  files: ['README.md', 'src/search.ts'],
  modules: [],
  tasks: ['S5.2'],
});

assert.deepEqual(planSelectiveTests(['src/git.ts', 'src/stacks.ts']), {
  mode: 'selective',
  files: ['src/git.ts', 'src/stacks.ts'],
  modules: ['verify-git'],
  tasks: ['S6.1', 'S6.2'],
});

const mixedShared = planSelectiveTests(['src/search.ts', 'package-lock.json']);
assert.equal(mixedShared.mode, 'full');
assert.deepEqual(mixedShared.reasons, ['shared file: package-lock.json']);

console.log('Selective test plan verification passed');
