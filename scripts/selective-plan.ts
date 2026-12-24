export type SelectiveModule =
  | 'verify-package'
  | 'verify-runtime'
  | 'verify-selective'
  | 'verify-git'
  | 'verify-live-reads'
  | 'verify-gate'
  | 'verify-credentials';

export type VerificationTask =
  | 'S1.1'
  | 'S2.1'
  | 'S2.2'
  | 'S2.3'
  | 'S2.4'
  | 'S3.1'
  | 'S3.2'
  | 'S3.3'
  | 'S3.4'
  | 'S3.5'
  | 'S4.1'
  | 'S4.2'
  | 'S4.3'
  | 'S5.1'
  | 'S5.2'
  | 'S6.1'
  | 'S6.2'
  | 'S6.3'
  | 'S6.4';

export interface SelectiveTarget {
  readonly modules?: readonly SelectiveModule[];
  readonly tasks?: readonly VerificationTask[];
}

export type SelectivePlan =
  | { readonly mode: 'no-changes'; readonly files: readonly string[] }
  | { readonly mode: 'docs-only'; readonly files: readonly string[] }
  | { readonly mode: 'full'; readonly files: readonly string[]; readonly reasons: readonly string[] }
  | {
      readonly mode: 'selective';
      readonly files: readonly string[];
      readonly modules: readonly SelectiveModule[];
      readonly tasks: readonly VerificationTask[];
    };

export const MODULE_ORDER: readonly SelectiveModule[] = [
  'verify-package',
  'verify-runtime',
  'verify-selective',
  'verify-git',
  'verify-live-reads',
  'verify-gate',
  'verify-credentials',
];

export const TASK_ORDER: readonly VerificationTask[] = [
  'S1.1',
  'S2.1',
  'S2.2',
  'S2.3',
  'S2.4',
  'S3.1',
  'S3.2',
  'S3.3',
  'S3.4',
  'S3.5',
  'S4.1',
  'S4.2',
  'S4.3',
  'S5.1',
  'S5.2',
  'S6.1',
  'S6.2',
  'S6.3',
  'S6.4',
];

export const DOCS_EXACT: readonly string[] = [
  'README.md',
  'CONTRIBUTING.md',
  'CHANGELOG.md',
  'LICENSE',
];

export const DOCS_PREFIXES: readonly string[] = [
  'docs/',
];

export const FULL_SUITE_EXACT: readonly string[] = [
  'package.json',
  'package-lock.json',
  '.nvmrc',
  '.npmrc',
  'tsconfig.json',
  'tsconfig.tooling.json',
  'eslint.config.ts',
  'axi-credential.schema.json',
  '.gitattributes',
  '.gitignore',
  '.release-please-manifest.json',
  'release-please-config.json',
  'src/main.ts',
  'src/cli.ts',
  'src/api.ts',
  'src/error.ts',
  'src/transport.ts',
  'src/registry.ts',
  'src/catalogue.ts',
  'src/credentials.ts',
  'src/output.ts',
  'src/private-file.ts',
  'src/reads.ts',
  'src/writes.ts',
  'src/vendor.generated.ts',
  'scripts/verify-suite.ts',
  'scripts/verify.ts',
  'scripts/read-host.ts',
  'scripts/read-host.d.mts',
  'scripts/deny-network.ts',
  'scripts/generate.ts',
  'scripts/check.ts',
  'scripts/test-selective.ts',
  'scripts/selective-plan.ts',
];

export const FULL_SUITE_PREFIXES: readonly string[] = [
  'test/fixtures/',
  'schemas/',
  'generated/',
  'evidence/',
  '.github/',
];

export const SELECTIVE_TARGETS: Readonly<Record<string, SelectiveTarget>> = {
  'src/ci.ts': { modules: ['verify-live-reads'], tasks: ['S5.1'] },
  'src/search.ts': { tasks: ['S5.2'] },
  'src/releases.ts': { modules: ['verify-live-reads'], tasks: ['S4.1'] },
  'src/action-values.ts': { tasks: ['S4.3'] },
  'src/attachments.ts': { modules: ['verify-live-reads'], tasks: ['S4.2'] },
  'src/pulls.ts': { tasks: ['S3.3', 'S3.4', 'S6.1', 'S6.2'] },
  'src/repo-workflows.ts': { tasks: ['S3.5', 'S6.1', 'S6.2'] },
  'src/repository.ts': { tasks: ['S1.1', 'S2.1', 'S2.2', 'S6.3', 'S6.4'] },
  'src/git.ts': { modules: ['verify-git'], tasks: ['S6.1', 'S6.2'] },
  'src/local-workflows.ts': { tasks: ['S6.1', 'S6.2'] },
  'src/stacks.ts': { tasks: ['S6.2'] },
  'src/hooks.ts': { tasks: ['S6.4'] },
  'src/gitea-axi-hook.ts': { modules: ['verify-package'], tasks: ['S6.4'] },
  'scripts/runtime-support.ts': { modules: ['verify-runtime'], tasks: ['S1.1'] },
  'scripts/verify-runtime.ts': { modules: ['verify-runtime'] },
  'scripts/verify-selective.ts': { modules: ['verify-selective'] },
  'scripts/verify-package.ts': { modules: ['verify-package'] },
  'scripts/verify-git.ts': { modules: ['verify-git'] },
  'scripts/verify-live-reads.ts': { modules: ['verify-live-reads'] },
  'scripts/verify-gate.ts': { modules: ['verify-gate'] },
  'scripts/verify-credentials.ts': { modules: ['verify-credentials'], tasks: ['S1.1'] },
  'scripts/verify-access.ts': { tasks: ['S1.1'] },
  'scripts/verify-hosted.ts': { tasks: ['S1.1'] },
  'scripts/verify-hiding.ts': { tasks: ['S1.1'] },
  'scripts/former-hiding.ts': { tasks: ['S1.1'] },
  'scripts/verify-reads.ts': { tasks: ['S2.1', 'S2.2', 'S2.3', 'S2.4'] },
  'scripts/verify-writes.ts': { tasks: ['S3.1', 'S3.2'] },
  'scripts/verify-pulls.ts': { tasks: ['S3.3', 'S3.4'] },
  'scripts/verify-repositories-releases.ts': { tasks: ['S3.5', 'S4.1'] },
  'scripts/verify-transfers-values.ts': { tasks: ['S4.2', 'S4.3'] },
  'scripts/verify-stage-five.ts': { tasks: ['S5.1', 'S5.2'] },
  'scripts/verify-local.ts': { tasks: ['S6.1', 'S6.2'] },
  'scripts/verify-discovery.ts': { tasks: ['S6.3', 'S6.4'] },
  'scripts/stable-hook-path.ts': { tasks: ['S6.4'] },
};

const docsExactSet = new Set<string>(DOCS_EXACT);
const fullSuiteExactSet = new Set<string>(FULL_SUITE_EXACT);

function isDocsPath(file: string): boolean {
  return docsExactSet.has(file) || DOCS_PREFIXES.some(prefix => file.startsWith(prefix));
}

function isFullSuitePath(file: string): boolean {
  return fullSuiteExactSet.has(file) || FULL_SUITE_PREFIXES.some(prefix => file.startsWith(prefix));
}

export function planSelectiveTests(changedFiles: readonly string[]): SelectivePlan {
  const files = [...new Set(changedFiles.filter(Boolean))].sort();
  if (files.length === 0) {
    return { mode: 'no-changes', files };
  }

  const reasons: string[] = [];
  for (const file of files) {
    if (isFullSuitePath(file)) {
      reasons.push(`shared file: ${file}`);
    } else if (!isDocsPath(file) && !Object.hasOwn(SELECTIVE_TARGETS, file)) {
      reasons.push(`unmapped file: ${file}`);
    }
  }
  if (reasons.length > 0) {
    return { mode: 'full', files, reasons };
  }

  const nonDocFiles = files.filter(file => !isDocsPath(file));
  if (nonDocFiles.length === 0) {
    return { mode: 'docs-only', files };
  }

  const modules = new Set<SelectiveModule>();
  const tasks = new Set<VerificationTask>();
  for (const file of nonDocFiles) {
    const target = SELECTIVE_TARGETS[file];
    if (!target) continue;
    for (const moduleName of target.modules ?? []) modules.add(moduleName);
    for (const task of target.tasks ?? []) tasks.add(task);
  }
  if (nonDocFiles.length < files.length) modules.add('verify-gate');

  return {
    mode: 'selective',
    files,
    modules: MODULE_ORDER.filter(moduleName => modules.has(moduleName)),
    tasks: TASK_ORDER.filter(task => tasks.has(task)),
  };
}
