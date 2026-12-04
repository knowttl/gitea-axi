import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
export const verificationTarballEnv = 'GITEA_AXI_VERIFY_TARBALL';
export const denyNetworkOption = '--import=' + new URL('deny-network.ts', import.meta.url).href;

export function runOffline(executable: string, args: string[], cwd: string): string {
  const env = { ...process.env, NODE_OPTIONS: [process.env.NODE_OPTIONS, denyNetworkOption].filter(Boolean).join(' ') };
  const result = spawnSync(executable, args, { cwd, env, encoding: 'utf8', maxBuffer: 4_000_000 });
  if (result.error) throw result.error;
  assert.equal(result.status, 0, `${executable} ${args.join(' ')}\n${result.stdout}\n${result.stderr}`);
  return result.stdout;
}

function describePackage(tarball: string) {
  const scratch = dirname(tarball);
  const prefix = join(scratch, 'prefix');
  const installed = join(prefix, 'node_modules', '@knowttl', 'gitea-axi');
  const bytes = readFileSync(tarball);
  return {
    scratch, prefix, installed, tarball, bin: join(installed, 'dist', 'cli.js'),
    sha256: createHash('sha256').update(bytes).digest('hex'),
    integrity: 'sha512-' + createHash('sha512').update(bytes).digest('base64'),
  };
}

export function prepareVerificationPackage(scratch: string) {
  runOffline(npm, ['run', 'build'], root);
  const packed = JSON.parse(runOffline(npm, ['pack', '--offline', '--ignore-scripts', '--json', '--pack-destination', scratch], root)) as { filename: string }[];
  assert.equal(packed.length, 1, 'Exactly one immutable tarball');
  const prepared = describePackage(join(scratch, packed[0]!.filename));
  runOffline(npm, ['install', '--offline', '--ignore-scripts', '--no-audit', '--no-fund', '--package-lock=false', '--prefix', prepared.prefix, prepared.tarball], scratch);
  return prepared;
}

export function sharedVerificationPackage() {
  const tarball = process.env[verificationTarballEnv];
  return tarball ? describePackage(tarball) : undefined;
}

export function scenarioPackage(scratch: string) {
  return sharedVerificationPackage() ?? prepareVerificationPackage(scratch);
}
