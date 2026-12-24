import assert from 'node:assert/strict';

const coreChecks = ['verify-credentials.ts', 'verify-access.ts', 'verify-hosted.ts', 'verify-hiding.ts'];

const scenarioModules = {
  'verify-reads.ts': ['S2.1', 'S2.2', 'S2.3', 'S2.4'],
  'verify-writes.ts': ['S3.1', 'S3.2'],
  'verify-pulls.ts': ['S3.3', 'S3.4'],
  'verify-repositories-releases.ts': ['S3.5', 'S4.1'],
  'verify-transfers-values.ts': ['S4.2', 'S4.3'],
  'verify-stage-five.ts': ['S5.1', 'S5.2'],
  'verify-local.ts': ['S6.1', 'S6.2'],
  'verify-discovery.ts': ['S6.3', 'S6.4'],
};

const args = process.argv.slice(2);
if (args.length === 2 && args[0] === '--task') {
  for (const [name, tasks] of Object.entries(scenarioModules)) {
    if (!tasks.includes(args[1]!)) continue;
    await import('./' + name);
    process.exit(0);
  }
}
assert.deepEqual(args, ['--task', 'S1.1'], 'Select exactly --task S1.1; missing or empty scenario selection fails');

const { verifyCore } = await import('./verify-core.ts');
let ranCoreChecks = false;
await verifyCore(async run => {
  assert(!ranCoreChecks, 'S1.1 requested the core checks more than once');
  ranCoreChecks = true;
  for (const name of coreChecks) await run(process.execPath, ['scripts/' + name]);
});
assert(ranCoreChecks, 'S1.1 skipped the core checks');
