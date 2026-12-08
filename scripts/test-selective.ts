import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { planSelectiveTests } from './selective-plan.ts';
import type { SelectiveModule } from './selective-plan.ts';

const root = fileURLToPath(new URL('../', import.meta.url));
const denyNetworkUrl = new URL('deny-network.ts', import.meta.url).href;
const verifyScript = fileURLToPath(new URL('verify.ts', import.meta.url));
const verifySuiteScript = fileURLToPath(new URL('verify-suite.ts', import.meta.url));

const modulePaths: Readonly<Record<SelectiveModule, string>> = {
  'verify-package': fileURLToPath(new URL('verify-package.ts', import.meta.url)),
  'verify-runtime': fileURLToPath(new URL('verify-runtime.ts', import.meta.url)),
  'verify-selective': fileURLToPath(new URL('verify-selective.ts', import.meta.url)),
  'verify-git': fileURLToPath(new URL('verify-git.ts', import.meta.url)),
  'verify-live-reads': fileURLToPath(new URL('verify-live-reads.ts', import.meta.url)),
  'verify-gate': fileURLToPath(new URL('verify-gate.ts', import.meta.url)),
  'verify-credentials': fileURLToPath(new URL('verify-credentials.ts', import.meta.url)),
};

function parseArgs(argv: readonly string[]): { base: string; dryRun: boolean; files?: readonly string[] } {
  let base = 'origin/main';
  let dryRun = false;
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
    } else if (arg === '--dry-run') {
      dryRun = true;
    } else {
      throw new Error(`Unsupported argument: ${arg}`);
    }
  }
  return files === undefined ? { base, dryRun } : { base, dryRun, files };
}

function git(args: readonly string[], cwd: string): { status: number | null; stdout: string; stderr: string } {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8' });
  if (result.error) throw result.error;
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

function collectChangedFiles(base: string, cwd: string): { ok: true; files: string[] } | { ok: false; reason: string } {
  const topLevel = git(['rev-parse', '--show-toplevel'], cwd);
  const repoDir = topLevel.status === 0 ? topLevel.stdout.trim() : cwd;
  const mergeBase = git(['merge-base', base, 'HEAD'], repoDir);
  if (mergeBase.status !== 0) {
    return { ok: false, reason: `base ref ${base} is unavailable` };
  }
  const baseCommit = mergeBase.stdout.trim();
  const diff = git(['diff', '--no-renames', '--name-only', '-z', baseCommit], repoDir);
  if (diff.status !== 0) {
    return { ok: false, reason: `git diff against ${base} failed` };
  }
  const untracked = git(['ls-files', '--others', '--exclude-standard', '-z'], repoDir);
  if (untracked.status !== 0) {
    return { ok: false, reason: 'git ls-files failed' };
  }
  const files = [
    ...diff.stdout.split('\0'),
    ...untracked.stdout.split('\0'),
  ].filter(Boolean);
  return { ok: true, files };
}

function runStep(executable: string, args: readonly string[], label: string, guardNetwork = true): void {
  const existing = process.env.NODE_OPTIONS;
  const preload = '--import=' + denyNetworkUrl;
  const nodeOptions = existing?.includes(preload)
    ? existing
    : [existing, preload].filter(Boolean).join(' ');
  const env: NodeJS.ProcessEnv = guardNetwork ? { ...process.env, NODE_OPTIONS: nodeOptions } : { ...process.env };
  const result = spawnSync(executable, args, { cwd: root, stdio: 'inherit', env });
  if (result.error) throw result.error;
  assert.equal(result.status, 0, `${label} failed`);
}

function runNpmScript(script: string, guardNetwork = true): void {
  const npmExecPath = process.env.npm_execpath;
  if (npmExecPath && /\.[cm]?js$/i.test(npmExecPath)) {
    runStep(process.execPath, [npmExecPath, 'run', script], script, guardNetwork);
    return;
  }
  if (process.platform === 'win32') {
    runStep(process.env.ComSpec ?? 'cmd.exe', ['/d', '/s', '/c', 'npm', 'run', script], script, guardNetwork);
    return;
  }
  runStep('npm', ['run', script], script, guardNetwork);
}

function runChecks(): void {
  runNpmScript('setup', false);
  runNpmScript('typecheck');
  runNpmScript('lint');
}

function runFullSuite(): void {
  runChecks();
  runStep(process.execPath, ['--import', denyNetworkUrl, modulePaths['verify-selective']], 'verify-selective');
  runStep(process.execPath, ['--import', denyNetworkUrl, verifySuiteScript], 'full test suite');
}

const options = parseArgs(process.argv.slice(2));
const collected = options.files === undefined
  ? collectChangedFiles(options.base, process.cwd())
  : { ok: true as const, files: [...options.files] };

if (!collected.ok) {
  console.log(`Selective test: ${collected.reason}; falling back to full suite.`);
  if (!options.dryRun) runFullSuite();
  process.exit(0);
}

const plan = planSelectiveTests(collected.files);

if (plan.mode === 'no-changes') {
  console.log(`Selective test: no changes against ${options.base}; skipping test suite.`);
  process.exit(0);
}

if (plan.mode === 'docs-only') {
  console.log(`Selective test: docs-only diff (${plan.files.join(', ')}); skipping test suite.`);
  if (!options.dryRun) runStep(process.execPath, ['--import', denyNetworkUrl, modulePaths['verify-gate']], 'verify-gate');
  process.exit(0);
}

if (plan.mode === 'full') {
  console.log(`Selective test: falling back to full suite (${plan.reasons.join('; ')}).`);
  if (!options.dryRun) runFullSuite();
  process.exit(0);
}

console.log(
  `Selective test: running typecheck, lint, modules=[${plan.modules.join(', ')}], tasks=[${plan.tasks.join(', ')}] for ${plan.files.join(', ')}.`,
);
if (options.dryRun) process.exit(0);
runChecks();
for (const moduleName of plan.modules) {
  runStep(process.execPath, ['--import', denyNetworkUrl, modulePaths[moduleName]], moduleName);
}
for (const task of plan.tasks) {
  runStep(process.execPath, ['--import', denyNetworkUrl, verifyScript, '--task', task], `task ${task}`);
}
