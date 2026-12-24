import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SELECTIVE_TARGETS, TASK_ORDER } from './selective-plan.ts';

const scripts = import.meta.dirname;
const manifest = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8')) as typeof import('../package.json');
const suite = 'verify-suite.ts';
const planner = 'verify-selective.ts';
const entry = (name: string) => ['node', '--import', './scripts/deny-network.ts', 'scripts/' + name];
assert.deepEqual(manifest.scripts.test.trim().split(/\s+/), entry(suite));
assert.deepEqual(manifest.scripts['test:full'].split('&&').map(step => step.trim().split(/\s+/)), [
  ['npm', 'run', 'typecheck'], ['npm', 'run', 'lint'], entry(planner), ['npm', 'test'],
]);

// Regression #81: observe both dispatchers through the jobs they actually reach.
const scratch = await mkdtemp(join(tmpdir(), 'gitea-axi-dispatch-'));
try {
  const jobs = join(scratch, 'scripts');
  await mkdir(jobs);
  for (const name of [suite, 'verify.ts', 'deny-network.ts']) {
    await copyFile(join(scripts, name), join(jobs, name));
  }
  const files = (await readdir(scripts)).filter(name => name.startsWith('verify-') && name.endsWith('.ts'));
  const expected: string[] = [];
  for (const name of files) {
    if (name === suite) continue;
    if (name === 'verify-core.ts' || name === 'verify-package.ts') {
      expected.push(name === 'verify-core.ts' ? name + ' --task S1.1' : name);
      continue;
    }
    await writeFile(join(jobs, name), `export {}; console.log(${JSON.stringify(name)}, ...process.argv.slice(2));`);
    if (name === planner) continue;
    // S1.1 runs its child checks without forwarding --task.
    const tasks = SELECTIVE_TARGETS['scripts/' + name]?.tasks?.filter(task => task !== 'S1.1');
    if (tasks?.length) {
      for (const task of tasks) expected.push(name + ' --task ' + task);
    } else {
      expected.push(name);
    }
  }
  await writeFile(join(jobs, 'verify-package.ts'), `
    export function verifyPackage() { console.log('verify-package.ts'); }
  `);
  await writeFile(join(jobs, 'verify-core.ts'), `
    import { execFileSync } from 'node:child_process';
    export async function verifyCore(runChecks) {
      console.log('verify-core.ts', ...process.argv.slice(2));
      await runChecks((file, args) => execFileSync(file, args, { stdio: 'inherit' }));
    }
  `);
  // Give each dynamic import its own fake instance so the ESM cache cannot hide duplicate routes.
  await writeFile(join(jobs, 'test-dispatch.ts'), `
    import { registerHooks } from 'node:module';
    let id = 0;
    registerHooks({
      resolve(specifier, context, next) {
        const result = next(specifier, context);
        if (specifier.startsWith('./verify-')) return { ...result, url: result.url + '?job=' + id++ };
        return result;
      }
    });
  `);
  await writeFile(join(jobs, 'verification-package.ts'), `
    export const denyNetworkOption = '--import=./scripts/deny-network.ts --import=./scripts/test-dispatch.ts';
    export const verificationTarballEnv = 'GITEA_AXI_VERIFY_TARBALL';
    export function prepareVerificationPackage() { return { tarball: 'local' }; }
  `);
  const result = spawnSync(process.execPath, entry(suite).slice(1), {
    cwd: scratch, encoding: 'utf8',
  });
  if (result.error) throw result.error;
  assert.equal(result.status, 0, result.stderr);
  const observed = result.stdout.trim().split(/\r?\n/);
  const tasks = observed.filter(line => line.includes(' --task ')).map(line => line.split(' ')[2]);
  assert.equal(tasks[0], 'S1.1');
  assert.deepEqual(tasks.sort(), [...TASK_ORDER].sort());
  assert.deepEqual(observed.sort(), expected.sort());
} finally {
  await rm(scratch, { recursive: true, force: true });
}
