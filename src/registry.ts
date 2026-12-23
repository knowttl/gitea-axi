import { baseline, commandGap, flagGap } from './catalogue.js';

export const command = {
  path: ['repo', 'view'],
  description: 'Read repository identity and default branch with server contract metadata.',
  commandIds: ['C075'],
  operations: ['OP-001', 'OP-002', 'OP-004'],
  outcomes: ['AC-001', 'AC-002', 'AC-004'],
  effect: 'read',
  flags: {
    repo: { type: 'string', short: 'R', default: 'matching local origin remote', description: 'Repository as OWNER/NAME' },
    origin: { type: 'string', default: 'selected profile', description: 'Gitea origin; HTTPS by default' },
    'allow-insecure-http': {
      type: 'boolean', default: false,
      description: 'Allow HTTP only for the explicitly selected origin',
    },
    help: { type: 'boolean', default: false, description: 'Show command help' },
  },
  examples: [
    'gitea-axi repo view --repo sample-owner/sample-repo --origin https://gitea.example.test',
    'gitea-axi repo view --help',
  ],
} as const;

export const limits = { timeoutMs: 30_000, responseBytes: 2_000_000 } as const;

const globalFlags = {
  json: { type: 'boolean', description: 'Emit JSON instead of TOON; help follows this format, version remains plain text' },
  origin: command.flags.origin, 'allow-insecure-http': command.flags['allow-insecure-http'], help: command.flags.help,
  config: { type: 'string', description: 'Absolute configuration path' },
  profile: { type: 'string', description: 'Select one file profile' },
  hostname: { type: 'string', description: 'Select exactly one matching configured host:port; otherwise GH_HOST' },
} as const;
const repo = { repo: { type: 'string', short: 'R', description: 'OWNER/NAME; otherwise a matching local origin remote' } } as const;
const list = {
  limit: { type: 'string', description: 'Maximum returned records, default 30, maximum 1000' },
  state: { type: 'string', description: 'open, closed or all; default open' },
  sort: { type: 'string', description: 'created, updated or number; default created' },
  order: { type: 'string', description: 'asc or desc; default desc' },
  fields: { type: 'string', description: 'Comma-separated selected fields' },
} as const;
const detail = {
  fields: list.fields, full: { type: 'boolean', description: 'Full body within response ceiling' },
  comments: { type: 'boolean', description: 'Include comments' },
} as const;
const writeFlags = {
  'allow-write': { type: 'string', description: 'Comma-separated exact vendor operation IDs authorized for this workflow' },
  preview: { type: 'boolean', description: 'Preview and bind this exact write without dispatch' },
  confirm: { type: 'string', description: 'Execute the unchanged preview confirmation ID once' },
} as const;
const text = { type: 'string' } as const;
const repeated = { type: 'string', multiple: true } as const;
const issueBody = { body: text, 'body-file': { type: 'string', description: 'Body from an owned file or - for bounded stdin' } } as const;
const issueEdit = { title: text, ...issueBody, milestone: text };
const mutationDefinitions = [
  ['issue upload', { file: repeated, 'content-type': text }], ['pr upload', { file: repeated, 'content-type': text }], ['release upload', { file: repeated, 'content-type': text }],
  ['secret set', { org: text, input: { ...text, description: 'Protected value file or - for stdin; values never accepted in argv' } }],
  ['secret delete', { org: text }],
  ['variable set', { org: text, body: text, input: { ...text, description: 'Value file or - for stdin; preserves empty values' } }],
  ['variable delete', { org: text }],
  ['repo create', { public: { type: 'boolean' }, private: { type: 'boolean' }, internal: { type: 'boolean' }, description: text, template: text,
    source: text, push: { type: 'boolean' }, remote: text, clone: { type: 'boolean' } }],
  ['repo edit', { description: text, visibility: text, 'default-branch': text, 'enable-issues': { type: 'boolean' }, 'enable-wiki': { type: 'boolean' } }],
  ['repo fork', { org: text, clone: { type: 'boolean' }, remote: text, source: text, push: { type: 'boolean' } }],
  ['release create', { attach: repeated, 'content-type': text, title: { ...text, short: 't' }, notes: { ...text, short: 'n' }, 'notes-file': { ...text, short: 'F' }, ...issueBody,
    draft: { type: 'boolean', short: 'd' }, prerelease: { type: 'boolean', short: 'p' }, target: text,
    'generate-notes': { type: 'boolean' }, 'notes-start-tag': text, 'notes-from-tag': { type: 'boolean' }, 'verify-tag': { type: 'boolean' },
    'fail-on-no-commits': { type: 'boolean' }, latest: { type: 'boolean' }, 'discussion-category': text }],
  ['release edit', { attach: repeated, 'content-type': text, title: text, notes: { ...text, short: 'n' }, 'notes-file': { ...text, short: 'F' }, ...issueBody, draft: { type: 'boolean' }, prerelease: { type: 'boolean' }, latest: { type: 'boolean' } }],
  ['release delete', {}],
  ['pr create', { ...issueEdit, attach: repeated, 'content-type': text, base: text, head: text, assignee: repeated, label: repeated, reviewer: repeated, 'team-reviewer': repeated }],
  ['pr edit', { ...issueEdit, attach: repeated, 'content-type': text, base: text, 'add-label': repeated, 'remove-label': repeated, 'add-assignee': repeated, 'remove-assignee': repeated, 'add-reviewer': repeated, 'remove-reviewer': repeated, 'add-team-reviewer': repeated, 'remove-team-reviewer': repeated }],
  ['pr close', { comment: text }], ['pr reopen', {}], ['pr comment', { ...issueBody, attach: repeated, 'content-type': text }],
  ['pr update-branch', {}],
  ['pr merge', { method: text, merge: { type: 'boolean' }, squash: { type: 'boolean' }, rebase: { type: 'boolean' }, 'match-head-commit': text,
    auto: { type: 'boolean' }, admin: { type: 'boolean' }, 'delete-branch': { type: 'boolean' }, subject: text, ...issueBody }],
  ['pr review', { approve: { type: 'boolean' }, 'request-changes': { type: 'boolean' }, comment: { type: 'boolean' }, 'match-head-commit': text, ...issueBody }],
  ['issue create', { ...issueEdit, attach: repeated, 'content-type': text, assignee: repeated, label: repeated }],
  ['issue edit', { ...issueEdit, attach: repeated, 'content-type': text, 'add-label': repeated, 'remove-label': repeated, 'add-assignee': repeated, 'remove-assignee': repeated }],
  ['issue close', { comment: text }], ['issue reopen', {}], ['issue comment', { ...issueBody, attach: repeated, 'content-type': text }],
  ['issue delete', {}], ['issue pin', {}], ['issue unpin', {}],
  ['label create', { name: text, color: text, description: text }],
  ['label edit', { name: text, color: text, description: text }], ['label delete', {}],
] as const;
const definitions = [
  ['issue download', { ...repo, dir: text, output: text, 'asset-id': text, pattern: repeated, sha256: text, 'content-type': text, clobber: { type: 'boolean' } }],
  ['pr download', { ...repo, dir: text, output: text, 'asset-id': text, pattern: repeated, sha256: text, 'content-type': text, clobber: { type: 'boolean' } }],
  ['release download', { ...repo, dir: text, output: text, 'asset-id': text, pattern: repeated, sha256: text, 'content-type': text, clobber: { type: 'boolean' } }],
  ['secret list', { ...repo, org: text, limit: list.limit }], ['variable list', { ...repo, org: text, limit: list.limit }],
  ['dashboard', repo], ['auth status', {}], ['profile list', {}], ['config path', {}], ['doctor', {}],
  ['repo list', { limit: list.limit, org: { type: 'string', description: 'List repositories belonging to this organization' } }],
  ['org view', {}], ['issue list', { ...repo, ...list, assignee: { type: 'string' }, author: { type: 'string' }, label: { type: 'string' }, milestone: { type: 'string' } }],
  ['issue view', { ...repo, ...detail }], ['label list', { ...repo, limit: list.limit }],
  ['pr list', { ...repo, ...list, assignee: { type: 'string' }, author: { type: 'string' }, label: { type: 'string' }, milestone: { type: 'string' } }],
  ['pr view', { ...repo, ...detail, reviews: { type: 'boolean' }, checks: { type: 'boolean' } }],
  ['pr checks', { ...repo, watch: { type: 'boolean' }, timeout: { type: 'string', description: 'Watch deadline seconds, required with --watch' }, interval: { type: 'string', description: 'Watch interval seconds, default 5' } }],
  ['pr diff', { ...repo, full: detail.full }],
  ['release list', { ...repo, limit: { ...list.limit, description: 'Maximum returned records, default 10, maximum 1000' }, 'exclude-drafts': { type: 'boolean' }, 'exclude-pre-releases': { type: 'boolean' } }],
  ['release view', { ...repo, full: detail.full }], ['api', {
    method: { type: 'string', short: 'X', description: 'HTTP method; cannot combine with a positional method' },
    field: { type: 'string', multiple: true, description: 'Repeatable key=value; numbers, booleans and null become JSON values' },
    'raw-field': { type: 'string', multiple: true, description: 'Repeatable key=value string' },
    input: { type: 'string', description: 'Protected JSON request file; use - for stdin' } }],
  ['write reconcile', {}],
] as const;
export interface Command {
  path: readonly string[];
  description: string;
  flags: Record<string, { type: 'string' | 'boolean'; description?: string; multiple?: boolean; short?: string; gap?: string }>;
  effect: string;
  callEffects?: { selector: string; default: string; read: string[]; write: string[] };
  gap?: string;
}
export const commands: Command[] = [
  { ...command, flags: { ...command.flags, ...globalFlags } },
  ...definitions.map(([name, flags]) => ({ path: name.split(' '), description: name === 'dashboard' ? 'Bounded repository dashboard with explicit partial results' : name,
    flags: { ...globalFlags, ...flags }, effect: name === 'api' ? 'write' : name.endsWith(' download') ? 'local-write' : 'read',
    ...(name === 'api' ? { callEffects: { selector: 'HTTP method: the first of two positionals, otherwise --method or -X', default: 'GET', read: ['GET'], write: ['POST', 'PUT', 'PATCH', 'DELETE'] } } : {}) })),
  ...mutationDefinitions.map(([name, flags]) => ({ path: name.split(' '), description: name === 'pr review' ? 'pr review (unresolved vendor events and atomic stale-head refusal; no posting)' : name,
    flags: { ...globalFlags, ...repo, ...writeFlags, ...flags }, effect: 'write' })),
];

const strings = (...names: string[]) => Object.fromEntries(names.map(name => [name, { type: 'string' as const }]));
const booleans = (...names: string[]) => Object.fromEntries(names.map(name => [name, { type: 'boolean' as const }]));
const stageFive: [string, Command['flags'], string][] = [
  ['run list', strings('workflow', 'branch', 'status', 'event', 'user', 'commit', 'limit', 'fields'), 'read'],
  ['run view', { ...strings('job', 'conclusion'), ...booleans('log', 'verbose', 'log-failed') }, 'read'],
  ['run watch', strings('timeout', 'interval'), 'read'],
  ['run rerun', { ...strings('job'), ...booleans('failed', 'debug') }, 'pending-write'],
  ['run cancel', {}, 'pending-write'], ['run delete', {}, 'pending-write'],
  ['run download', strings('name', 'dir'), 'local-write'],
  ['workflow list', { ...strings('limit'), ...booleans('all') }, 'read'],
  ['workflow view', booleans('yaml'), 'read'],
  ['workflow run', strings('ref', 'field'), 'pending-write'],
  ['workflow enable', {}, 'pending-write'], ['workflow disable', {}, 'pending-write'],
  ...['issues', 'prs', 'repos', 'commits', 'code'].map((kind): [string, Command['flags'], string] => [
    'search ' + kind,
    { ...strings('owner', 'state', 'label', 'assignee', 'author', 'sort', 'order', 'limit', 'fields', 'review', 'language', 'stars', 'revision'), ...booleans('draft') },
    'read',
  ]),
];
commands.push(...stageFive.map(([name, flags, effect]) => ({ path: name.split(' '), description: name + (effect === 'pending-write' ? ' (pending shared write gate)' : ''), flags: { ...globalFlags, ...repo, ...flags }, effect })));

const workspace = { workspace: { ...text, description: 'Absolute native Git repository root; clone uses an existing absolute parent directory' } };
const stackDefinitions: [string, Command['flags']][] = [
  ['view', {}], ['init', strings('base')], ['add', { ...strings('message'), ...booleans('all', 'update') }],
  ['checkout', {}], ['push', strings('remote')], ['submit', { ...strings('remote'), ...booleans('open') }],
  ['sync', { ...strings('remote'), ...booleans('prune') }],
  ['rebase', { ...strings('remote'), ...booleans('downstack', 'upstack', 'no-trunk', 'continue', 'abort', 'committer-date-is-author-date', 'preserve-dates') }],
  ['link', { ...strings('base', 'remote'), ...booleans('open') }], ['unstack', booleans('local')],
  ['merge', { ...strings('merge-method'), ...booleans('merge', 'squash', 'rebase') }],
  ...['up', 'down', 'top', 'bottom', 'trunk'].map((name): [string, Command['flags']] => [name, {}]),
];
commands.push(...stackDefinitions.map(([name, flags]) => ({ path: ['stack', name], description: 'Owned local stack ' + name,
  flags: { ...globalFlags, ...workspace, ...writeFlags, ...flags }, effect: name === 'view' ? 'local-read' : 'local-write' })));
commands.push(...['repo clone', 'pr checkout', 'pr revert'].map(name => ({ path: name.split(' '), description: name + ' in an explicit standalone workspace',
  flags: { ...globalFlags, ...repo, ...workspace, ...writeFlags }, effect: 'local-write' })));
for (const command of commands) {
  if (['repo create', 'repo fork'].includes(command.path.join(' '))) Object.assign(command.flags, workspace);
}

commands.push({ path: ['setup', 'hooks'], description: 'Install or repair gitea-axi SessionStart context hooks for Claude Code, Codex and OpenCode', flags: { help: globalFlags.help, json: globalFlags.json }, effect: 'local-write' });
commands.push({ path: ['capabilities'], description: 'Inspect all baseline command IDs, flags, globals and PR fields without claiming full parity', flags: { help: globalFlags.help, json: globalFlags.json }, effect: 'local-read' });
const refusedFlags: [string, string[]][] = [
  ['repo create', ['internal']],
  ['release create', ['latest', 'discussion-category']],
  ['release edit', ['latest']],
  ['pr merge', ['auto', 'admin', 'delete-branch']],
  ['run list', ['user']],
  ['search issues', ['review', 'language', 'stars', 'revision', 'draft']],
  ['search prs', ['review', 'language', 'stars', 'revision']],
  ['search repos', ['state', 'label', 'assignee', 'author', 'review', 'revision', 'draft']],
  ['search commits', ['owner', 'state', 'label', 'assignee', 'review', 'language', 'stars', 'draft']],
  ['stack rebase', ['preserve-dates']],
  ['stack link', ['open']],
  ['stack submit', ['open']],
];
for (const [path, names] of refusedFlags) {
  const command = commands.find(command => command.path.join(' ') === path)!;
  for (const name of names) command.flags[name] = { ...command.flags[name]!, gap: flagGap(path, name) };
}
// Retain unsupported leaves and options in the same registry that owns help and admission metadata.
const booleanFlags = new Set(['comments', 'full', 'public', 'secret', 'files', 'raw', 'web', 'no-type', 'draft', 'failed', 'fail-fast', 'patch', 'undo', 'all', 'prune', 'open', 'local', 'merge', 'squash', 'rebase', 'downstack', 'upstack', 'no-trunk', 'continue', 'abort', 'committer-date-is-author-date', 'preserve-dates', 'check', 'closed', 'clear', 'remove']);
for (const row of baseline) {
  if (row.path === '--version' || row.path.startsWith('api ') || row.path === 'update --check') continue;
  if (!commands.some(command => command.path.join(' ') === row.path)) {
    const gap = commandGap(row.path);
    if (!gap) throw new Error('Missing capability decision for ' + row.id);
    commands.push({ path: row.path.split(' '), description: row.path + ' (compatibility gap)', flags: { ...globalFlags, ...repo }, effect: 'gap', gap });
  }
}
for (const row of baseline) {
  const path = row.path.startsWith('api ') ? 'api' : row.path === 'update --check' ? 'update' : row.path;
  const command = commands.find(command => command.path.join(' ') === path);
  if (!command) continue;
  for (const flag of row.flags) {
    const name = flag.name === '-X' ? 'method' : flag.name.replace(/^--/, '');
    if (!command.flags[name]) command.flags[name] = { type: booleanFlags.has(name) ? 'boolean' : 'string', description: 'Compatibility gap: ' + flagGap(path, name), gap: flagGap(path, name) };
  }
}
