import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { planSelectiveTests } from './selective-plan.ts';
import type { SelectiveModule } from './selective-plan.ts';

const root = fileURLToPath(new URL('../', import.meta.url));
const denyNetwork = fileURLToPath(new URL('deny-network.ts', import.meta.url));
const verifyScript = fileURLToPath(new URL('verify.ts', import.meta.url));
const verifySuiteScript = fileURLToPath(new URL('verify-suite.ts', import.meta.url));
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';

const modulePaths: Readonly<Record<SelectiveModule, string>> = {
  'verify-package': fileURLToPath(new URL('verify-package.ts', import.meta.url)),
  'verify-runtime': fileURLToPath(new URL('verify-runtime.ts', import.meta.url)),
  'verify-selective': fileURLToPath(new URL('verify-selective.ts', import.meta.url)),
  'verify-git': fileURLToPath(new URL('verify-git.ts', import.meta.url)),
  'verify-live-reads': fileURLToPath(new URL('verify-live-reads.ts', import.meta.url)),
  'verify-credentials': fileURLToPath(new URL('verify-credentials.ts', import.meta.url)),
};

function parseArgs(argv: readonly string[]): { base: string; files?: readonly string[] } {
  let base = 'origin/main';
  let files: string[] | undefined;
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index]!;
    if (arg === '--base') {
      const value = argv[++index];
      assert(value, 'Missing value for --base');
      base = value;
    } else if (arg === '--files') {
      const value = argv[++index];
      assert(value !== undefined, 'Missing value for --files');
      files = value ? value.split(',').filter(Boolean) : [];
    } else {
      throw new Error(`Unsupported argument: ${arg}`);
    }
  }
  return files === undefined ? { base } : { base, files };
}

function git(args: readonly string[]): { status: number | null; stdout: string; stderr: string } {
  const result = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  if (result.error) throw result.error;
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

function collectChangedFiles(base: string): { ok: true; files: string[] } | { ok: false; reason: string } {
  const mergeBase = git(['merge-base', base, 'HEAD']);
  if (mergeBase.status !== 0) {
    return { ok: false, reason: `base ref ${base} is unavailable` };
  }
  const baseCommit = mergeBase.stdout.trim();
  const diff = git(['diff', '--name-only', baseCommit]);
  if (diff.status !== 0) {
    return { ok: false, reason: `git diff against ${base} failed` };
  }
  const untracked = git(['ls-files', '--others', '--exclude-standard']);
  if (untracked.status !== 0) {
    return { ok: false, reason: 'git ls-files failed' };
  }
  const files = [
    ...diff.stdout.split('\n'),
    ...untracked.stdout.split('\n'),
  ].map(line => line.trim()).filter(Boolean);
  return { ok: true, files };
}

function runStep(executable: string, args: readonly string[], label: string): void {
  const existing = process.env.NODE_OPTIONS;
  const preload = '--import=' + denyNetwork;
  const nodeOptions = existing?.includes(preload)
    ? existing
    : [existing, preload].filter(Boolean).join(' ');
  const env: NodeJS.ProcessEnv = { ...process.env, NODE_OPTIONS: nodeOptions };
  const result = spawnSync(executable, args, { cwd: root, stdio: 'inherit', env });
  if (result.error) throw result.error;
  assert.equal(result.status, 0, `${label} failed`);
}

function runChecks(): void {
  runStep(npm, ['run', 'typecheck'], 'typecheck');
  runStep(npm, ['run', 'lint'], 'lint');
}

function runFullSuite(): void {
  runChecks();
  runStep(process.execPath, ['--import', denyNetwork, verifySuiteScript], 'full test suite');
}

const options = parseArgs(process.argv.slice(2));
const collected = options.files === undefined
  ? collectChangedFiles(options.base)
  : { ok: true as const, files: [...options.files] };

if (!collected.ok) {
  console.log(`Selective test: ${collected.reason}; falling back to full suite.`);
  runFullSuite();
  process.exit(0);
}

const plan = planSelectiveTests(collected.files);

if (plan.mode === 'no-changes') {
  console.log(`Selective test: no changes against ${options.base}; skipping test suite.`);
  process.exit(0);
}

if (plan.mode === 'docs-only') {
  console.log(`Selective test: docs-only diff (${plan.files.join(', ')}); skipping test suite.`);
  process.exit(0);
}

if (plan.mode === 'full') {
  console.log(`Selective test: falling back to full suite (${plan.reasons.join('; ')}).`);
  runFullSuite();
  process.exit(0);
}

console.log(
  `Selective test: running typecheck, lint, modules=[${plan.modules.join(', ')}], tasks=[${plan.tasks.join(', ')}] for ${plan.files.join(', ')}.`,
);
runChecks();
for (const moduleName of plan.modules) {
  runStep(process.execPath, ['--import', denyNetwork, modulePaths[moduleName]], moduleName);
}
for (const task of plan.tasks) {
  runStep(process.execPath, ['--import', denyNetwork, verifyScript, '--task', task], `task ${task}`);
}
