import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
export const verificationTarballEnv = 'GITEA_AXI_VERIFY_TARBALL';
export const denyNetworkOption = '--import=' + new URL('deny-network.ts', import.meta.url).href;
const invocationFile = 'package-invocations.json';

interface PackageInvocation {
  executable: string; argv: string[]; cwd: string; code: number; signal: NodeJS.Signals | null; stdout: string; stderr: string;
}

export function runOffline(executable: string, args: string[], cwd: string, invocations?: PackageInvocation[]): string {
  const env = { ...process.env, NODE_OPTIONS: [process.env.NODE_OPTIONS, denyNetworkOption].filter(Boolean).join(' ') };
  const result = spawnSync(executable, args, { cwd, env, encoding: 'utf8', maxBuffer: 4_000_000 });
  if (result.error) throw result.error;
  assert.equal(result.status, 0, `${executable} ${args.join(' ')}\n${result.stdout}\n${result.stderr}`);
  invocations?.push({ executable, argv: args, cwd, code: result.status, signal: result.signal, stdout: result.stdout, stderr: result.stderr });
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
  const invocations: PackageInvocation[] = [];
  const runNpm = (args: string[], cwd = root) => runOffline(npm, args, cwd, invocations);
  runNpm(['run', 'build']);
  const packed = JSON.parse(runNpm(['pack', '--offline', '--ignore-scripts', '--json', '--pack-destination', scratch])) as { filename: string }[];
  assert.equal(packed.length, 1, 'Exactly one immutable tarball');
  const prepared = describePackage(join(scratch, packed[0]!.filename));
  const cache = runNpm(['config', 'get', 'cache'], scratch).trim();
  runNpm(['install', '--offline', '--ignore-scripts', '--no-audit', '--no-fund', '--package-lock=false', '--cache', cache, '--prefix', prepared.prefix, prepared.tarball], scratch);
  writeFileSync(join(scratch, invocationFile), JSON.stringify(invocations));
  return { ...prepared, invocations };
}

export function sharedVerificationPackage() {
  const tarball = process.env[verificationTarballEnv];
  if (!tarball) return undefined;
  const prepared = describePackage(tarball);
  const invocations = JSON.parse(readFileSync(join(prepared.scratch, invocationFile), 'utf8')) as PackageInvocation[];
  return { ...prepared, invocations };
}

export function scenarioPackage(scratch: string) {
  return sharedVerificationPackage() ?? prepareVerificationPackage(scratch);
}
