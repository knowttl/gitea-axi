import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { planSelectiveTests } from './selective-plan.ts';

const manifest = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8')) as { scripts: Record<string, string> };
assert.equal(manifest.scripts.setup, 'npm ci --ignore-scripts');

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

const literalBackslashPlan = planSelectiveTests(['docs\\check.ts']);
assert.equal(literalBackslashPlan.mode, 'full');
assert.deepEqual(literalBackslashPlan.reasons, ['unmapped file: docs\\check.ts']);

const trailingSpacePlan = planSelectiveTests(['README.md ']);
assert.equal(trailingSpacePlan.mode, 'full');
assert.deepEqual(trailingSpacePlan.reasons, ['unmapped file: README.md ']);

assert.deepEqual(planSelectiveTests(['src/ci.ts']), {
  mode: 'selective',
  files: ['src/ci.ts'],
  modules: ['verify-live-reads'],
  tasks: ['S5.1'],
});

assert.deepEqual(planSelectiveTests(['src/search.ts', 'README.md']), {
  mode: 'selective',
  files: ['README.md', 'src/search.ts'],
  modules: ['verify-gate'],
  tasks: ['S5.2'],
});

assert.deepEqual(planSelectiveTests(['src/git.ts', 'src/stacks.ts']), {
  mode: 'selective',
  files: ['src/git.ts', 'src/stacks.ts'],
  modules: ['verify-git'],
  tasks: ['S6.1', 'S6.2'],
});

assert.deepEqual(planSelectiveTests(['scripts/verify-gate.ts']), {
  mode: 'selective',
  files: ['scripts/verify-gate.ts'],
  modules: ['verify-gate'],
  tasks: [],
});

const mixedShared = planSelectiveTests(['src/search.ts', 'package-lock.json']);
assert.equal(mixedShared.mode, 'full');
assert.deepEqual(mixedShared.reasons, ['shared file: package-lock.json']);

const testSelectiveScript = fileURLToPath(new URL('test-selective.ts', import.meta.url));
const denyNetworkScript = fileURLToPath(new URL('deny-network.ts', import.meta.url));
const scratch = await mkdtemp(join(tmpdir(), 'gitea selective space '));

function runGit(args: readonly string[], cwd: string): void {
  const result = spawnSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: {
      PATH: process.env.PATH,
      SystemRoot: process.env.SystemRoot,
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null',
    },
  });
  if (result.error) throw result.error;
  assert.equal(result.status, 0, result.stdout + result.stderr);
}

function runSelectiveDryRun(cwd: string): string {
  const result = spawnSync(process.execPath, [testSelectiveScript, '--base', 'main', '--dry-run'], {
    cwd,
    encoding: 'utf8',
  });
  if (result.error) throw result.error;
  assert.equal(result.status, 0, result.stdout + result.stderr);
  return result.stdout;
}

try {
  const repo = join(scratch, 'repo with spaces');
  await mkdir(join(repo, 'src'), { recursive: true });
  await mkdir(join(repo, 'docs'), { recursive: true });
  await writeFile(join(repo, 'src', 'search.ts'), 'export const search = 1;\n');
  await writeFile(join(repo, 'package-lock.json'), '{"name":"demo","lockfileVersion":3}\n');
  await writeFile(join(repo, 'docs', 'keep.md'), 'keep\n');
  runGit(['init', '--initial-branch=main'], repo);
  runGit(['add', '.'], repo);
  runGit(['-c', 'user.name=Synthetic', '-c', 'user.email=synthetic@example.invalid', 'commit', '-m', 'Initial'], repo);
  runGit(['checkout', '-b', 'topic'], repo);

  runGit(['mv', 'src/search.ts', 'docs/moved-search.md'], repo);
  const movedLeafOutput = runSelectiveDryRun(repo);
  assert.match(movedLeafOutput, /tasks=\[S5\.2\]/, movedLeafOutput);
  assert.match(movedLeafOutput, /src\/search\.ts/, movedLeafOutput);
  assert.doesNotMatch(movedLeafOutput, /docs-only/, movedLeafOutput);

  runGit(['reset', '--hard', 'main'], repo);
  runGit(['mv', 'package-lock.json', 'docs/moved-lock.md'], repo);
  const movedSharedOutput = runSelectiveDryRun(repo);
  assert.match(movedSharedOutput, /falling back to full suite/, movedSharedOutput);
  assert.match(movedSharedOutput, /shared file: package-lock\.json/, movedSharedOutput);

  if (process.platform !== 'win32') {
    runGit(['reset', '--hard', 'main'], repo);
    await writeFile(join(repo, 'docs\\check.ts'), 'export const check = 1;\n');
    const backslashOutput = runSelectiveDryRun(repo);
    assert.match(backslashOutput, /falling back to full suite/, backslashOutput);
    assert.match(backslashOutput, /unmapped file: docs\\check\.ts/, backslashOutput);

    await rm(join(repo, 'docs\\check.ts'));
    await writeFile(join(repo, 'README.md '), 'trailing space\n');
    const trailingSpaceOutput = runSelectiveDryRun(repo);
    assert.match(trailingSpaceOutput, /falling back to full suite/, trailingSpaceOutput);
    assert.match(trailingSpaceOutput, /unmapped file: README\.md /, trailingSpaceOutput);
  }

  const spacedDeny = join(scratch, 'deny-network.ts');
  await copyFile(denyNetworkScript, spacedDeny);
  const preloadUrl = pathToFileURL(spacedDeny).href;
  assert(preloadUrl.includes('%20'), 'Expected percent-encoded space in file URL');
  const preloadCheck = spawnSync(process.execPath, ['-e', 'console.log("ok")'], {
    cwd: scratch,
    encoding: 'utf8',
    env: { ...process.env, NODE_OPTIONS: '--import=' + preloadUrl },
  });
  if (preloadCheck.error) throw preloadCheck.error;
  assert.equal(preloadCheck.status, 0, preloadCheck.stdout + preloadCheck.stderr);
  assert.equal(preloadCheck.stdout.trim(), 'ok');

  console.log('Selective test plan verification passed');
} finally {
  await rm(scratch, { recursive: true, force: true });
}
