import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { chmod, cp, lstat, mkdir, mkdtemp, readFile, readdir, readlink, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decode } from '@toon-format/toon';
import { readHost } from './read-host.ts';
import { scenarioPackage } from './verification-package.ts';

type Row = Record<string, unknown>;
interface Baseline { id: string; path: string; expectedOutcome: string; flags: { name: string }[] }
const root = fileURLToPath(new URL('../', import.meta.url));
const task = process.argv[3]!;
assert(['S6.3', 'S6.4'].includes(task));
const scratch = await mkdtemp(join(tmpdir(), 'gitea-s6-discovery-'));
const assertions: string[] = [];
const invocations: { executable: string; args: string[]; code: number | null }[] = [];
const requests: string[] = [];
const canary = 'CANARY-S6-discovery-not-a-real-token';
// Synthetic responses use the retained 1.23.4 Repository and ContentsResponse schemas.
let origin = '';
let denied = false;
const server = createServer((request, response) => {
  requests.push(request.method + ' ' + request.url);
  assert.equal(request.method, 'GET');
  assert.equal(request.headers.authorization, 'token ' + canary);
  if (denied) { response.writeHead(403, { 'content-type': 'application/json' }).end(JSON.stringify({ message: 'denied ' + canary })); return; }
  const path = new URL(request.url!, origin).pathname;
  const data: Record<string, unknown> = {
    '/api/v1/version': { version: '1.23.4' },
    '/swagger.v1.json': { info: { version: '1.23.4' }, paths: { '/version': {} } },
    '/api/v1/repos/sample/demo': { id: 1008, full_name: 'sample/demo', default_branch: 'main' },
    '/api/v1/repos/sample/demo/issues': [],
    '/api/v1/repos/sample/demo/contents': [{ type: 'file', name: 'README.md', path: 'README.md', sha: 'a'.repeat(40), size: 5, encoding: 'base64', content: 'aGVsbG8=' }],
    '/api/v1/repos/sample/demo/contents/README.md': { type: 'file', name: 'README.md', path: 'README.md', sha: 'a'.repeat(40), size: 5, encoding: 'base64', content: 'aGVsbG8=' },
  };
  response.writeHead(Object.hasOwn(data, path) ? 200 : 404, { 'content-type': 'application/json' }).end(JSON.stringify(data[path] ?? {}));
});
async function run(executable: string, args: string[], cwd = root, env: NodeJS.ProcessEnv = process.env, expected = 0) {
  const child = spawn(executable, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let stdout = '', stderr = '';
  child.stdout.on('data', bytes => { stdout += String(bytes); });
  child.stderr.on('data', bytes => { stderr += String(bytes); });
  const [code] = await once(child, 'close') as [number | null];
  invocations.push({ executable, args, code });
  assert.equal(code, expected, stdout + stderr);
  assert(!(stdout + stderr).includes(canary), 'No token in process output');
  return expected === 0 ? stdout : stdout + stderr;
}
function check(name: string, actual: unknown, expected: unknown) { assert.deepEqual(actual, expected, name); assertions.push(name); }
let host: Awaited<ReturnType<typeof readHost>> | undefined;
let fixture: unknown = 'skipped: opt-in frozen Artium fixture required';
let packageSha256 = '';
let result = 'failed';
const coverage: Row[] = [];
try {
  const { bin, installed, sha256, invocations: preparation } = scenarioPackage(scratch);
  invocations.push(...preparation.map(({ executable, argv: args, code }) => ({ executable, args, code })));
  packageSha256 = sha256;
  const binBefore = await readFile(bin);
  const home = join(scratch, 'home'); await mkdir(home);
  const env = { PATH: process.env.PATH, HOME: home, XDG_CONFIG_HOME: home, XDG_STATE_HOME: home, S6_TOKEN: canary,
    NODE_OPTIONS: '--import=' + fileURLToPath(new URL('deny-network.ts', import.meta.url)) };
  const invoke = async (args: string[], code = 0, overrides: NodeJS.ProcessEnv = {}) => decode(await run(process.execPath, [bin, ...args], scratch, { ...env, ...overrides }, code)) as Row;
  const summary = await invoke(['capabilities']);
  check('All baseline leaves, flags, globals and PR fields are accounted for without claiming parity', summary.counts, { commands: 124, commandFlags: 397, globals: 4, prFields: 46, fullParity: 0 });
  const baseline = (JSON.parse(await readFile(join(installed, 'schemas/catalogue.json'), 'utf8')) as { commands: Baseline[] }).commands;
  check('Catalogue IDs are complete and unique', (summary.commands as Row[]).map(row => row.id), Array.from({ length: 124 }, (_, index) => 'C' + String(index + 1).padStart(3, '0')));
  const inventory = JSON.parse(await readFile(join(installed, 'generated/host-inventory.json'), 'utf8')) as { commands: { path: string[]; flags: Record<string, { type: string; gap?: string }>; gap?: string }[] };
  const refusals: [string, string[]][] = [
    ['repo create', ['internal']],
    ['release create', ['latest', 'discussion-category']], ['release edit', ['latest']],
    ['pr merge', ['auto', 'admin', 'delete-branch']], ['run list', ['user']],
    ['search issues', ['review', 'language', 'stars', 'revision', 'draft']],
    ['search prs', ['review', 'language', 'stars', 'revision']],
    ['search repos', ['state', 'label', 'assignee', 'author', 'review', 'revision', 'draft']],
    ['search commits', ['owner', 'state', 'label', 'assignee', 'review', 'language', 'stars', 'draft']],
    ['stack rebase', ['preserve-dates']], ['stack link', ['open']], ['stack submit', ['open']],
  ];
  for (const [path, names] of refusals) {
    const command = inventory.commands.find(command => command.path.join(' ') === path)!;
    const help = await invoke([...path.split(' '), '--help']);
    const row = baseline.find(row => row.path === path)!;
    const detail = await invoke(['capabilities', row.id]);
    const flags = (detail.commands as Row[])[0]!.flags as Row[];
    for (const name of names) {
      const contract = command.flags[name]!.gap;
      assert(contract, path + ' --' + name + ' is a registry gap');
      check(path + ' --' + name + ' help gap', (help.flags as Row[]).find(flag => flag.flag === '--' + name)?.gap, contract);
      if (row.flags.some(flag => flag.name === '--' + name)) {
        const flag = flags.find(flag => flag.name === '--' + name)!;
        check(path + ' --' + name + ' capability gap', flag.status, 'gap');
      }
      const args = [...path.split(' '), '--' + name, ...(command.flags[name]!.type === 'string' ? ['value'] : [])];
      check(path + ' --' + name + ' refuses before input or credentials', ((await invoke(args, 1)).error as Row).code, 'CAPABILITY_GAP');
    }
  }
  for (const row of baseline) {
    const detail = await invoke(['capabilities', row.id]);
    const entry = (detail.commands as Row[])[0]!;
    check(row.id + ' retains source outcome and every captured flag', [entry.expectedOutcome, (entry.flags as Row[]).map(flag => flag.name)], [row.expectedOutcome, row.flags.map(flag => flag.name)]);
    coverage.push({ id: row.id, flags: entry.flags, expectedOutcome: row.expectedOutcome, status: entry.status });
    if (row.path === '--version') continue;
    const path = row.path.startsWith('api ') ? 'api' : row.path === 'update --check' ? 'update' : row.path;
    const command = inventory.commands.find(command => command.path.join(' ') === path)!;
    const help = await invoke([...path.split(' '), '--help']);
    const flags = (help.flags as Row[]).map(flag => flag.flag);
    check(row.id + ' exposes captured flags in installed help', row.flags.every(flag => flags.includes(flag.name === '-X' ? '--method' : flag.name)), true);
    if ((task === 'S6.3' && command.gap) || (task === 'S6.4' && path === 'update')) {
      const before = requests.length;
      check(row.id + ' refuses before credentials or requests', ((await invoke(row.path.split(' '), 1)).error as Row).code, 'CAPABILITY_GAP');
      check(row.id + ' makes no request', requests.length, before);
    }
  }
  check('Unknown capability ID is actionable usage', ((await invoke(['capabilities', 'C125'], 2)).error as Row).code, 'USAGE');
  for (const flags of [['--jq', '.id'], ['--template', '{{.id}}']]) check('Reject unimplemented engine ' + flags[0], ((await invoke(['api', 'GET', 'version', ...flags], 1)).error as Row).code, 'CAPABILITY_GAP');
  for (const args of [['issue', 'create', '--title', 'No creation', '--project', 'board'], ['pr', 'create', '--title', 'No creation', '--draft'], ['pr', 'ready', '7', '--undo'], ['issue', 'transfer', '1', '--to-repo', 'sample/other']]) {
    check('Unsupported workflow refuses before input and effects: ' + args.slice(0, 2).join(' '), ((await invoke(args, 1)).error as Row).code, 'CAPABILITY_GAP');
  }
  check('HEAD is a versioned contract gap', ((await invoke(['api', 'HEAD', 'version'], 1)).error as Row).code, 'CAPABILITY_GAP');
  check('Unknown flag remains usage', ((await invoke(['project', 'list', '--unknown'], 2)).error as Row).code, 'USAGE');
  check('Gap refusals leave disposable configuration untouched', await readdir(home), []);
  check('Update refusals preserve installed executable bytes', await readFile(bin), binBefore);
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const address = server.address(); assert(address && typeof address !== 'string'); origin = 'http://127.0.0.1:' + address.port;
  const config = join(scratch, 'config.json');
  const profile = { origin, tokenOrigin: origin, allowInsecureHttp: true, token: { env: 'S6_TOKEN' } };
  await writeFile(config, JSON.stringify({ version: 1, defaultProfile: 'other', profiles: { test: profile, other: { ...profile, origin: 'https://other.test', tokenOrigin: 'https://other.test', token: { env: 'MISSING_CANARY' } } } }), { mode: 0o600 });
  const preview = await invoke(['issue', 'create', '--title', 'Example', '--repo', 'sample/demo', '--preview', '--allow-write', 'issueCreateIssue', '--config', config, '--profile', 'test']);
  const beforeRelease = requests.length;
  const refusedRelease = await invoke(['release', 'create', 'v1', '--discussion-category', 'announcements', '--config', config, '--profile', 'test'], 1);
  check('Release flag gaps preserve the supported issue creation preview without business writes',
    [preview.operations, preview.steps, (refusedRelease.error as Row).code, requests.length],
    [['issueCreateIssue'], [{ method: 'POST', path: '/api/v1/repos/sample/demo/issues', payload: { title: 'Example' } }], 'CAPABILITY_GAP', beforeRelease]);
  const repo = ['repo', 'view', '-R', 'sample/demo', '--config', config];
  check('Hostname selects matching profile before unrelated default and secrets', (await invoke([...repo, '--hostname', new URL(origin).host])).repository, { id: 1008, full_name: 'sample/demo', default_branch: 'main' });
  check('GH_HOST selects the same bound profile', (await invoke(repo, 0, { GH_HOST: new URL(origin).host })).repository, { id: 1008, full_name: 'sample/demo', default_branch: 'main' });
  const beforeMismatch = requests.length;
  check('Mismatched hostname refuses before secret resolution', ((await invoke([...repo, '--profile', 'test', '--hostname', 'other.test'], 1)).error as Row).code, 'AUTH_BINDING_MISMATCH');
  check('Mismatched hostname dispatches nothing', requests.length, beforeMismatch);
  for (const path of ['contents', 'contents/README.md']) {
    const output = await invoke(['api', 'GET', 'repos/sample/demo/' + path, '--config', config, '--profile', 'test']);
    const entry = (Array.isArray(output.data) ? output.data[0] : output.data) as Row;
    check('OP-027/028 raw contents ' + path, [entry.name, entry.sha, entry.content], ['README.md', 'a'.repeat(40), 'aGVsbG8=']);
  }
  denied = true;
  check('Contents permission failures remain explicit', ((await invoke(['api', 'GET', 'repos/sample/demo/contents', '--config', config, '--profile', 'test'], 1)).error as Row).code, 'PERMISSION_DENIED');
  denied = false;
  if (task === 'S6.3') {
    await run(process.execPath, ['--import', fileURLToPath(new URL('deny-network.ts', import.meta.url)), 'scripts/verify.ts', '--task', 'S2.3']);
    assertions.push('Existing S2.3 installed journeys verify all 46 selected PR fields, numeric IDs and partial commit status rollups');
  } else {
    const agents = join(scratch, 'agents'), staging = join(scratch, 'staging'); await mkdir(agents); await mkdir(staging);
    const agentEnv = { HOME: agents, XDG_CONFIG_HOME: join(agents, '.config'), TMPDIR: staging };
    const stable = '--import=' + fileURLToPath(new URL('stable-hook-path.ts', import.meta.url));
    const durable = { ...agentEnv, NODE_OPTIONS: [env.NODE_OPTIONS, stable].join(' ') };
    const setup = (code: number, overrides: NodeJS.ProcessEnv = durable) => invoke(['setup', 'hooks'], code, overrides);
    const claude = join(agents, '.claude/settings.json'), codexHooks = join(agents, '.codex/hooks.json'), codexConfig = join(agents, '.codex/config.toml');
    const opencode = join(agents, '.config/opencode/plugins/axi-gitea-axi-hook.js');
    const command = '/opt/gitea-axi/dist/gitea-axi-hook.js';
    async function snapshot(): Promise<Row> {
      const rows: Row = {};
      for (const entry of await readdir(agents, { withFileTypes: true, recursive: true })) {
        const path = join(entry.parentPath, entry.name), info = await lstat(path);
        rows[path.slice(agents.length + 1)] = info.isSymbolicLink() ? 'link:' + await readlink(path) : info.isFile() ? [info.mode & 0o7777, (await readFile(path)).toString('base64')] : 'directory';
      }
      return rows;
    }
    async function seed(files: Record<string, string>) {
      await rm(agents, { recursive: true, force: true }); await mkdir(agents);
      for (const [name, text] of Object.entries(files)) { await mkdir(dirname(join(agents, name)), { recursive: true }); await writeFile(join(agents, name), text); }
    }
    async function refused(name: string, files: Record<string, string>, code = 'HOOK_INSTALL_FAILED', overrides: NodeJS.ProcessEnv = durable, secret?: string) {
      await seed(files);
      const before = await snapshot();
      const output = await setup(1, overrides);
      check(name + ' refuses and leaves every agent file and staging untouched', [(output.error as Row).code, await snapshot(), await readdir(staging)], [code, before, []]);
      if (secret) check(name + ' keeps file contents out of the error', JSON.stringify(output).includes(secret), false);
    }
    check('Temporary installs refuse hook registration before agent configuration writes', [((await setup(1, agentEnv)).error as Row).code, await readdir(agents)], ['HOOK_INSTALL_FAILED', []]);
    await refused('Worktree build', {}, 'HOOK_INSTALL_FAILED', { ...durable, GITEA_AXI_TEST_WORKTREE: '1' });
    await refused('Shared memory install', {}, 'HOOK_INSTALL_FAILED', { ...durable, GITEA_AXI_TEST_HOOK_PATH: '/dev/shm/gitea-axi/dist/gitea-axi-hook.js' });
    await refused('Path needing shell quoting', {}, 'HOOK_INSTALL_FAILED', { ...durable, GITEA_AXI_TEST_HOOK_PATH: '/opt/gitea axi/dist/gitea-axi-hook.js' });
    for (const [variable, value] of [['GITEA_AXI_PROFILE', 'artium'], ['GITEA_AXI_CREDENTIAL_REVISION', 'synthetic'], ['GITEA_AXI_HOST_WRITE_OPERATIONS', 'synthetic']] as const) await refused('Hosted ' + variable + ' alone', {}, 'READ_ONLY', { ...durable, [variable]: value });
    const workingDirectory = await readdir(scratch);
    for (const [name, home] of [['Empty', ''], ['Relative', 'relative-home']] as const) {
      await refused(name + ' HOME', {}, 'HOOK_INSTALL_FAILED', { ...durable, HOME: home });
      check(name + ' HOME writes nothing into the working directory', await readdir(scratch), workingDirectory);
    }
    const healthy = { '.codex/hooks.json': '{"hooks":{"Stop":[]}}\n', '.config/opencode/plugins/other.js': 'export default {}\n' };
    for (const [name, files, prepare] of [
      ['missing', {}, async () => {}],
      ['with hooks = false', { '.codex/config.toml': '[features]\nhooks = false\n' }, async () => {}],
      ['invalid', { '.codex/config.toml': 'model = "x"\n[features\n' }, async () => {}],
      ['read only', { '.codex/config.toml': '[features]\nhooks = false\n' }, () => chmod(codexConfig, 0o400)],
      ['symlinked', { '.codex/hooks.json': '{}\n', 'dotfiles/codex.toml': 'features.hooks = false\n' }, () => symlink(join(agents, 'dotfiles/codex.toml'), codexConfig)],
    ] as const) {
      await seed(files); await prepare();
      const config = (rows: Row) => Object.entries(rows).filter(([path]) => path === '.codex/config.toml' || path.startsWith('dotfiles/'));
      const before = await snapshot(), status = ((await setup(0)).hooks as Row).status, after = await snapshot();
      await setup(0);
      check('Codex config.toml ' + name + ' stays byte for byte unchanged and a second run writes nothing', [status, config(after), await snapshot()], ['installed', config(before), after]);
    }
    await refused('Malformed Claude settings', { ...healthy, '.codex/config.toml': 'model = "x"\n', '.claude/settings.json': '{ "private": "CANARY-S6-settings" ' }, 'HOOK_INSTALL_FAILED', durable, 'CANARY-S6-settings');
    await refused('Non-list Claude SessionStart', { ...healthy, '.claude/settings.json': '{"hooks":{"SessionStart":{"matcher":""}}}\n' });
    await refused('Foreign hook mentioning the marker', { ...healthy, '.claude/settings.json': JSON.stringify({ hooks: { SessionStart: [{ matcher: '', hooks: [{ type: 'command', command: 'my-gitea-axi-hook-wrapper' }] }] } }) });
    await refused('Unmanaged OpenCode plugin', { ...healthy, '.config/opencode/plugins/axi-gitea-axi-hook.js': 'export default {}\n' });
    await seed(healthy); await mkdir(join(agents, '.claude')); await symlink(join(agents, 'missing.json'), claude);
    const brokenBefore = await snapshot();
    check('Broken Claude settings symlink refuses untouched', [((await setup(1)).error as Row).code, await snapshot(), await readdir(staging)], ['HOOK_INSTALL_FAILED', brokenBefore, []]);
    await seed({});
    check('An empty home installs every agent without creating Codex config.toml', [((await setup(0)).hooks as Row).status, await readdir(join(agents, '.codex'))], ['installed', ['hooks.json']]);
    const lookalike = '/dev/shm-tools/gitea-axi/dist/gitea-axi-hook.js';
    await seed({});
    check('A permanent folder that only shares the /dev/shm prefix installs', ((await setup(0, { ...durable, GITEA_AXI_TEST_HOOK_PATH: lookalike })).hooks as Row).command, lookalike);
    await seed({ '.claude/settings.json': '{"hooks":{"SessionStart":[]}}\n', '.codex/hooks.json': '{"hooks":{}}\n' });
    check('Empty hook containers are accepted', ((await setup(0)).hooks as Row).status, 'installed');
    for (const [name, text] of [['dotted', 'features.hooks = true\n'], ['inline', 'features = { hooks = true, other = 1 }\n'], ['table', '# keep this comment\n[features]\nhooks = true\n']] as const) {
      await seed({ '.codex/config.toml': text });
      await setup(0);
      check('Codex hooks already enabled in ' + name + ' form are not edited', await readFile(codexConfig, 'utf8'), text);
    }

    await seed({});
    const unrelated = { matcher: 'startup', hooks: [{ type: 'command', command: 'other-tool context' }] };
    await mkdir(join(agents, '.claude')); await mkdir(join(agents, '.codex')); await mkdir(join(agents, 'dotfiles'));
    const linkTarget = join(agents, 'dotfiles/claude-settings.json');
    await writeFile(linkTarget, JSON.stringify({ theme: 'dark', hooks: { SessionStart: [unrelated], PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'guard' }] }] } }));
    await chmod(linkTarget, 0o640);
    await symlink(linkTarget, claude);
    await writeFile(codexConfig, '# user comment\nmodel = "example"\n\n[features]\nother = true\n');
    const registered = await setup(0);
    check('Hook installation reports every agent and the registered command', [(registered.hooks as Row).status, (registered.hooks as Row).command], ['installed', command]);
    const managed = (path: string) => readFile(path, 'utf8').then(text => JSON.parse(text) as { hooks: { SessionStart: { hooks: { command: string }[] }[] } } & Row);
    const sessionStart = { matcher: '', hooks: [{ type: 'command', command, timeout: 10 }] };
    check('Claude receives one valid hook and keeps unrelated settings', await managed(claude),
      { theme: 'dark', hooks: { SessionStart: [unrelated, sessionStart], PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'guard' }] }] } });
    check('Claude settings symlink and file mode are kept', [await readlink(claude), (await stat(linkTarget)).mode & 0o7777], [linkTarget, 0o640]);
    check('Codex receives one valid hook', await managed(codexHooks), { hooks: { SessionStart: [sessionStart] } });
    check('Codex config.toml is left as it was', await readFile(codexConfig, 'utf8'), '# user comment\nmodel = "example"\n\n[features]\nother = true\n');
    const plugin = await readFile(opencode, 'utf8');
    check('OpenCode plugin is managed and runs the hook without a shell', [plugin.includes('axi-sdk-js managed opencode plugin: gitea-axi-hook'), plugin.includes('const command = ' + JSON.stringify(command) + ';'), plugin.includes('shell: false')], [true, true, true]);
    check('No staging or temporary files remain', [await readdir(staging), Object.keys(await snapshot()).filter(name => name.endsWith('.tmp'))], [[], []]);
    const drifted = await managed(claude);
    drifted.hooks.SessionStart.push({ hooks: [{ command: '/usr/lib/node_modules/@knowttl/gitea-axi/dist/gitea-axi-hook.js' }] } as never, { matcher: '', hooks: [{ type: 'command', command, timeout: 99 }] } as never);
    await writeFile(claude, JSON.stringify(drifted));
    await setup(0);
    check('Repair removes duplicate and stale managed hooks and keeps unrelated ones', (await managed(claude)).hooks.SessionStart, [unrelated, { matcher: '', hooks: [{ type: 'command', command, timeout: 10 }] }]);
    const installedFiles = await snapshot();
    await setup(0);
    check('Repeating setup changes no agent configuration bytes', await snapshot(), installedFiles);

    await seed({ '.codex/config.toml': 'model = "x"\n' });
    await chmod(join(agents, '.codex'), 0o500);
    const blocked = await setup(1);
    await chmod(join(agents, '.codex'), 0o700);
    check('A failed replacement names the changed agent and keeps the original', [(blocked.error as Row).code, String((blocked.error as Row).reason).includes('Already updated: claude'),
      await readFile(codexConfig, 'utf8'), await readdir(join(agents, '.codex')), await readdir(staging)], ['HOOK_INSTALL_FAILED', true, 'model = "x"\n', ['config.toml'], []]);

    const large = { theme: 'dark', padding: 'x'.repeat(200) };
    await seed({ '.claude/settings.json': JSON.stringify(large) + '\n' });
    await setup(0, { ...durable, GITEA_AXI_TEST_SHORT_WRITES: '1' });
    check('Short writes never truncate agent configuration', await managed(claude), { ...large, hooks: { SessionStart: [sessionStart] } });

    const hook = join(bin, '../gitea-axi-hook.js');
    const beforeHook = requests.length;
    const summary = decode(await run(process.execPath, [hook], scratch, { ...env, ...agentEnv, GITEA_AXI_CONFIG: config })) as Row;
    check('Session hook reports local profiles without credentials or requests', [summary.gitea, summary.profiles, requests.length],
      ['configured', [{ name: 'test', default: false }, { name: 'other', default: true }], beforeHook]);
    check('Session hook reports missing configuration and exits zero', (decode(await run(process.execPath, [hook], scratch, { ...env, ...agentEnv })) as Row).gitea, 'not configured');
    await writeFile(join(scratch, 'broken.json'), '{', { mode: 0o600 });
    check('Session hook reports invalid configuration and exits zero', (decode(await run(process.execPath, [hook], scratch, { ...env, ...agentEnv, GITEA_AXI_CONFIG: join(scratch, 'broken.json') })) as Row).gitea, 'configuration unavailable');
    const pkg = JSON.parse(await readFile(join(installed, 'package.json'), 'utf8')) as { version: string };
    for (const flag of ['--version', '-v', '-V']) check('Offline version alias ' + flag, await run(process.execPath, [bin, flag], scratch, env), pkg.version + '\n');
    const copy = join(scratch, 'freshness'); await mkdir(copy);
    for (const path of ['src', 'schemas', 'generated', 'evidence/docs', 'scripts/generate.ts', 'tsconfig.json', 'package.json', 'axi-credential.schema.json']) await cp(join(root, path), join(copy, path), { recursive: true });
    await symlink(join(root, 'node_modules'), join(copy, 'node_modules'), 'dir');
    await writeFile(join(copy, 'src/registry.ts'), await readFile(join(copy, 'src/registry.ts'), 'utf8') + '\ncommands.push({path:["freshness-canary"],description:"Registry drift",flags:{},effect:"gap"});\n');
    const stale = await run('npm', ['run', 'generate:check'], copy, process.env, 1);
    assert.match(stale, /Stale generated artifact/);
    await run('npm', ['run', 'generate'], copy);
    await run('npm', ['run', 'generate:check'], copy);
    const generatedHelp = decode(await readFile(join(copy, 'generated/help.txt'), 'utf8')) as { commands: { path: string[] }[] };
    check('Generated help includes new registry command', generatedHelp.commands.at(-1)?.path, ['freshness-canary']);
    const generatedInventory = JSON.parse(await readFile(join(copy, 'generated/host-inventory.json'), 'utf8')) as { commands: { path: string[] }[] };
    check('Generated inventory includes new registry command', generatedInventory.commands.at(-1)?.path, ['freshness-canary']);
    assert((await readFile(join(copy, 'generated/SKILL.md'), 'utf8')).includes('`npx -y @knowttl/gitea-axi freshness-canary --help`'));
    assertions.push('Real generator refuses stale discovery artifacts after registry drift');
  }
  if (process.env.GITEA_AXI_ARTIUM_ROOT) {
    assert(process.env.GITEA_AXI_ARTIUM_MANIFEST, 'Frozen fixture manifest required');
    const bytes = await readFile(process.env.GITEA_AXI_ARTIUM_MANIFEST);
    const manifest = JSON.parse(String(bytes)) as { fixtureCommit: string };
    const head = (await run('git', ['-C', process.env.GITEA_AXI_ARTIUM_ROOT, 'rev-parse', 'HEAD'])).trim();
    check('Exact frozen fixture revision', head, manifest.fixtureCommit);
    fixture = { revision: head, manifestSha256: createHash('sha256').update(bytes).digest('hex') };
    host = await readHost({ host: process.env.GITEA_AXI_ARTIUM_ROOT, bin, scratch, origin, token: canary });
    const before = requests.length;
    for (const args of [['setup', 'hooks'], ['update'], ['update', '--check']]) await host.refuse(args, 'INVALID_INPUT');
    for (const args of [['repo', 'view', '--repo', 'sample/demo', '--config', config], ['repo', 'view', '--repo', 'sample/demo', '--origin', origin]]) await host.refuse(args, 'FLAG_BLOCKED');
    check('Hosted admission refuses hooks, updates and configuration before effects', requests.length, before);
  }
  result = 'passed';
} finally {
  if (host) await host.close();
  if (server.listening) await new Promise<void>(resolve => server.close(() => resolve()));
  const report = process.env.GITEA_AXI_REPORT ?? scratch + '-report.json';
  const operationIds = task === 'S6.3' ? ['001', '002', '027', '028', '034', '038', '066'] : ['001', '002', '004'];
  await writeFile(report, JSON.stringify({ task, result, sourceHead: (await run('git', ['-C', root, 'rev-parse', 'HEAD'])).trim(), packageSha256, assertions, invocations, requests, coverage, artium: fixture,
    operations: operationIds.map(id => 'OP-' + id), outcomes: operationIds.map(id => 'AC-' + id),
    credentialCases: task === 'S6.4' ? ['CS-005', 'CS-007', 'CS-009'] : [], crossCuttingCases: task === 'S6.3' ? ['CX-007'] : [],
    pending: ['C121 baseline dashboard sections', 'native Windows', 'live commissioning'] }, null, 2));
  console.log(task + ' ' + result + '; Artium: ' + (host ? result : fixture) + '; report: ' + report);
  await rm(scratch, { recursive: true, force: true });
}
