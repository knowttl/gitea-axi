import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { assertSupportedRuntime } from './runtime-support.ts';

const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8')) as { engines: { node: string; npm: string }; packageManager: string };
const nvmrc = (await readFile(new URL('../.nvmrc', import.meta.url), 'utf8')).trim();
const check = (node: string, npm: string) => assertSupportedRuntime({ node, npm }, pkg.engines);

assert.doesNotThrow(() => check('v' + nvmrc, pkg.packageManager.replace('npm@', '')), 'The development default must be supported');
assert.doesNotThrow(() => check('v24.21.0', '11.19.0'), 'A newer supported patch of Node and npm must pass');
assert.doesNotThrow(() => check('v24.11.0', '11.9.0'), 'The declared minimums must pass');
assert.doesNotThrow(() => check('v24.99.99', '11.99.99'), 'Higher minor and patch versions below the next major must pass');

assert.throws(() => check('v25.0.0', '11.19.0'), { message: 'Node v25.0.0 is outside the supported range >=24.11.0 <25' });
assert.throws(() => check('v24.10.9', '11.19.0'), { message: 'Node v24.10.9 is outside the supported range >=24.11.0 <25' });
assert.throws(() => check('v24.21.0', '12.0.0'), { message: 'npm 12.0.0 is outside the supported range >=11.9.0 <12' });
assert.throws(() => check('v24.21.0', '11.8.9'), { message: 'npm 11.8.9 is outside the supported range >=11.9.0 <12' });
assert.throws(() => check('24.21', '11.19.0'), /Unreadable version/, 'A malformed version must fail loudly');
assert.throws(() => assertSupportedRuntime({ node: 'v24.21.0', npm: '11.19.0' }, { node: '^24', npm: '>=11.9.0 <12' }), /Unsupported engines range/, 'An unparseable engines range must fail loudly');
assert.throws(() => assertSupportedRuntime({ node: 'v24.21.0', npm: '11.19.0' }, { node: '>=24.011.0 <25', npm: '>=11.9.0 <12' }), /Unsupported engines range/, 'A padded minimum is not a valid engines range');
assert.throws(() => assertSupportedRuntime({ node: 'v24.21.0', npm: '11.19.0' }, { node: '>=24.11.0 <025', npm: '>=11.9.0 <12' }), /Unsupported engines range/, 'A padded upper bound is not a valid engines range');
