import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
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

// Installs resolve every runtime dependency from tarballs packed out of the locked node_modules, so no registry metadata or host npm cache is consulted.
export function offlineConsumerInstallArgs(tarball: string, prefix: string, scratch: string, invocations?: PackageInvocation[]): string[] {
  const lock = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8')) as { packages: Record<string, { version: string; dev?: boolean }> };
  const archives = join(scratch, 'locked-runtime');
  mkdirSync(archives, { recursive: true });
  const dependencies: Record<string, string> = { '@knowttl/gitea-axi': 'file:' + tarball };
  for (const [path, entry] of Object.entries(lock.packages)) {
    if (!path || entry.dev) continue;
    const name = path.replace(/^node_modules\//, '');
    const source = join(root, path);
    const installed = JSON.parse(readFileSync(join(source, 'package.json'), 'utf8')) as { version: string };
    assert.equal(installed.version, entry.version, `Locked version of ${name} must be installed (run npm run setup)`);
    const packed = JSON.parse(runOffline(npm, ['pack', source, '--offline', '--ignore-scripts', '--json', '--pack-destination', archives], root, invocations)) as { filename: string }[];
    dependencies[name] = 'file:' + join(archives, packed[0]!.filename);
  }
  mkdirSync(prefix, { recursive: true });
  writeFileSync(join(prefix, 'package.json'), JSON.stringify({ private: true, dependencies }));
  return ['install', '--offline', '--ignore-scripts', '--no-audit', '--no-fund', '--package-lock=false', '--cache', join(scratch, 'npm-cache'), '--prefix', prefix];
}

export function prepareVerificationPackage(scratch: string) {
  const invocations: PackageInvocation[] = [];
  const runNpm = (args: string[], cwd = root) => runOffline(npm, args, cwd, invocations);
  runNpm(['run', 'build']);
  const packed = JSON.parse(runNpm(['pack', '--offline', '--ignore-scripts', '--json', '--pack-destination', scratch])) as { filename: string }[];
  assert.equal(packed.length, 1, 'Exactly one immutable tarball');
  const prepared = describePackage(join(scratch, packed[0]!.filename));
  runNpm(offlineConsumerInstallArgs(prepared.tarball, prepared.prefix, scratch, invocations), scratch);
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
