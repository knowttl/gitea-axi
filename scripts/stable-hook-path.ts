import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';

// Model a durable global install while every write stays in the disposable HOME.
const durable = process.env.GITEA_AXI_TEST_HOOK_PATH ?? '/opt/gitea-axi/dist/gitea-axi-hook.js';
const realpathSync = fs.realpathSync;
fs.realpathSync = Object.assign((path: fs.PathLike, options?: never) => String(path).endsWith('/dist/gitea-axi-hook.js') ? durable : realpathSync(path, options), realpathSync);
if (process.env.GITEA_AXI_TEST_WORKTREE === '1') {
  const marker = durable.replace(/\/dist\/gitea-axi-hook\.js$/, '/.git');
  const { existsSync, statSync } = fs;
  fs.existsSync = path => String(path) === marker || existsSync(path);
  Object.assign(fs, { statSync: (path: fs.PathLike, options?: never) => String(path) === marker ? { isFile: (): boolean => true } : statSync(path, options) });
}
if (process.env.GITEA_AXI_TEST_SHORT_WRITES === '1') {
  // A nearly full file system can write part of a buffer without raising an error.
  const { writeSync } = fs;
  Object.assign(fs, { writeSync: (file: number, bytes: Buffer, offset = 0, length = bytes.byteLength - offset, position: number | null = null) => writeSync(file, bytes, offset, Math.min(length, 16), position) });
}
syncBuiltinESMExports();
