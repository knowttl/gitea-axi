import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFile, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SELECTIVE_TARGETS, TASK_ORDER } from './selective-plan.ts';
import { coreChecks, scenarioModules } from './verification-routes.ts';

const scripts = import.meta.dirname;
const manifest = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8')) as typeof import('../package.json');
const suite = 'verify-suite.ts';
const planner = 'verify-selective.ts';
const entry = (name: string) => ['node', '--import', './scripts/deny-network.ts', 'scripts/' + name];
assert.deepEqual(manifest.scripts.test.trim().split(/\s+/), entry(suite));
assert.deepEqual(manifest.scripts['test:full'].split('&&').map(step => step.trim().split(/\s+/)), [
  ['npm', 'run', 'typecheck'], ['npm', 'run', 'lint'], entry(planner), ['npm', 'test'],
]);

// Run the suite entry with recording substitutes for expensive verification jobs.
const scratch = await mkdtemp(join(tmpdir(), 'gitea-axi-dispatch-'));
try {
  const files = (await readdir(scripts)).filter(name => name.startsWith('verify-') && name.endsWith('.ts'));
  assert.deepEqual(Object.values(scenarioModules).flat().sort(), TASK_ORDER.filter(task => task !== 'S1.1').sort());
  for (const [name, tasks] of Object.entries(scenarioModules)) {
    assert.deepEqual(tasks, SELECTIVE_TARGETS['scripts/' + name]?.tasks, name);
  }
  for (const name of files) {
    if (name === suite) continue;
    await writeFile(join(scratch, name), name === 'verify-package.ts'
      ? 'export function verifyPackage() { console.log("verify-package.ts"); }'
      : `export {}; console.log(${JSON.stringify(name)});`);
  }
  await copyFile(join(scripts, suite), join(scratch, suite));
  // Give each dynamic import its own fake instance so the ESM cache cannot hide duplicate routes.
  await writeFile(join(scratch, 'test-dispatch.ts'), `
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
  await copyFile(join(scripts, 'deny-network.ts'), join(scratch, 'deny-network.ts'));
  await writeFile(join(scratch, 'verification-package.ts'), `
    export const denyNetworkOption = '--import=' + new URL('deny-network.ts', import.meta.url).href;
    export const verificationTarballEnv = 'GITEA_AXI_VERIFY_TARBALL';
    export function prepareVerificationPackage() { return { tarball: 'local' }; }
  `);
  await writeFile(join(scratch, 'verify.ts'), 'console.log(process.argv.slice(2).join(" "));');
  const result = spawnSync(process.execPath, ['--import', './deny-network.ts', suite], {
    cwd: scratch, encoding: 'utf8',
  });
  if (result.error) throw result.error;
  assert.equal(result.status, 0, result.stderr);
  const observed = result.stdout.trim().split(/\r?\n/);
  const tasks = observed.filter(line => line.startsWith('--task '));
  assert.equal(tasks[0], '--task S1.1');
  assert.deepEqual(tasks.sort(), TASK_ORDER.map(task => '--task ' + task).sort());
  const jobs = observed.filter(line => !line.startsWith('--task '));
  assert.deepEqual([suite, planner, ...jobs, ...coreChecks, ...Object.keys(scenarioModules)].sort(), files.sort());
} finally {
  await rm(scratch, { recursive: true, force: true });
}
