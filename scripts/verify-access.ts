import './deny-network.ts';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { decode } from '@toon-format/toon';

type Row = Record<string, unknown>;
interface Output { error: { code: string; reason: string }; data: unknown; secrets?: { hidden: boolean; help: string }; confirmation: string; states: string[] }

const root = fileURLToPath(new URL('../', import.meta.url));
const scratch = await mkdtemp(join(root, '.access-check-'));
const token = 'CANARY-access-"/%-token';
const secretHint = 'Set showSecrets: true in the profile, or GITEA_AXI_SHOW_SECRETS=true for an environment profile, to show vendor secrets.';
const base = '/api/v1/repos/sample/demo';
const hook = { id: 7, type: 'gitea', active: true, events: ['push'], config: { url: 'https://hooks.example.test/x', content_type: 'json', secret: 'HOOK-SECRET-4821' } };
const encoded = [0, 1, 2].flatMap(offset => ['base64', 'base64url'].map(encoding =>
  Buffer.concat([Buffer.alloc(offset, 7), Buffer.from(token), Buffer.from([9])]).toString(encoding as BufferEncoding)));
const requests: { method: string; path: string }[] = [];
let version: Row = { version: '1.23.4' };
let refuse: { status: number; type: string; body: string; path: RegExp } | undefined;
let labels: Row[] = [{ id: 10, name: 'existing', color: 'aabbcc', description: '', exclusive: false, is_archived: false, url: '', token: 'LABEL-TOKEN-5521' }];
const release = { id: 3, tag_name: 'v1', target_commitish: 'main', name: 'v1', body: 'Notes', draft: false, prerelease: false, created_at: '2026-01-01T00:00:00Z' };
const issue = { id: 101, number: 1, title: 'Selected', body: 'Before', state: 'open', labels: [], assignees: [], user: { id: 1, login: 'sample' } };

const server = createServer(async (request, response) => {
  const path = new URL(request.url!, 'http://127.0.0.1').pathname;
  const method = request.method!;
  let body = '';
  for await (const chunk of request) body += String(chunk);
  requests.push({ method, path });
  if (refuse && method !== 'GET' && refuse.path.test(path)) { response.writeHead(refuse.status, { 'content-type': refuse.type }).end(refuse.body); return; }
  const json = (data: unknown, status = 200) => response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(data));
  if (path === '/api/v1/version') return json(version);
  if (path === base + '/hooks' && method === 'GET') return json([hook]);
  if (path === base + '/hooks' && method === 'POST') return json({ ...hook, id: 8, config: { ...hook.config, ...(JSON.parse(body) as { config: Row }).config } }, 201);
  const app = { id: 1, name: 'app', client_id: 'CLIENT-ID-1', redirect_uris: ['https://app.example.test/cb'], confidential_client: true, created: '2026-01-01T00:00:00Z' };
  const text = (data: string) => response.writeHead(200, { 'content-type': 'text/plain' }).end(data);
  if (path === '/api/v1/admin/users' && method === 'POST') return json({ id: 3, ...JSON.parse(body) as Row }, 201);
  if (path === '/api/v1/admin/users/new' && method === 'PATCH') return json({ id: 3, login: 'new', ...JSON.parse(body) as Row });
  if (path === '/api/v1/admin/users/new/keys' && method === 'POST') return json({ id: 4, key: 'ssh-ed25519 AAAAPUBLIC', fingerprint: 'SHA256:x' }, 201);
  if (path === '/api/v1/repos/migrate' && method === 'POST') return json({ id: 9, full_name: 'sample/moved', default_branch: 'main', original_url: 'https://source.example.test/x', echo: body }, 201);
  if (path === '/api/v1/user/actions/secrets/DEPLOY' && ['PUT', 'DELETE'].includes(method)) return response.writeHead(204).end();
  if (path === '/api/v1/signing-key.gpg' && method === 'GET') return text('-----BEGIN PGP PUBLIC KEY BLOCK-----\nPUBLIC\n-----END PGP PUBLIC KEY BLOCK-----\n');
  if (path === '/api/v1/user/gpg_key_token' && method === 'GET') return text('CHALLENGE-TEXT-8812');
  if (path === '/api/v1/user/applications/oauth2' && method === 'GET') return json([{ ...app, client_secret: 'LISTED-SECRET-5510' }]);
  if (path === '/api/v1/user/applications/oauth2' && method === 'POST') return json({ ...app, client_secret: 'OAUTH-SECRET-6612' }, 201);
  if (path === '/api/v1/user/applications/oauth2/1' && method === 'DELETE') return response.writeHead(204).end();
  if (path === base + '/labels' && method === 'GET') return json(labels);
  if (path === base + '/labels' && method === 'POST') {
    const label = { ...labels[0], ...JSON.parse(body) as Row, id: 11 };
    labels = [...labels, label];
    return json(label, 201);
  }
  if (path === base + '/releases' && method === 'GET') return json([release]);
  if (path === base + '/releases/3' && method === 'GET') return json(release);
  if (path === base + '/issues/1' && method === 'GET') return json(issue);
  if (path === base + '/issues/1' && method === 'PATCH') return json({ ...issue, ...JSON.parse(body) as Row });
  if (path === base + '/issues/1/comments' && method === 'GET') return json([]);
  if (path === base + '/issues/1/comments' && method === 'POST') return json({ id: 5, body: 'Done', user: issue.user }, 201);
  if (path === base + '/issues' && method === 'POST') return json({ ...issue, id: 102, number: 2 }, 201);
  json({ message: 'unknown fake route' }, 404);
});

try {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
  const config = join(scratch, 'config.json');
  const log = join(scratch, 'state', 'writes.log');
  const env = {
    NODE_OPTIONS: process.env.NODE_OPTIONS, PATH: process.env.PATH, SystemRoot: process.env.SystemRoot,
    HOME: scratch, APPDATA: scratch, XDG_CONFIG_HOME: scratch, GITEA_AXI_CONFIG: config, GITEA_AXI_PROFILE: 'test',
    GITEA_AXI_WRITE_LOG: log, TEST_TOKEN: token,
  };
  const profile = { origin, tokenOrigin: origin, token: { env: 'TEST_TOKEN' }, allowInsecureHttp: true };
  const configure = (extra: Row) => writeFile(config, JSON.stringify({ version: 1, profiles: { test: { ...profile, ...extra } } }), { mode: 0o600 });
  async function invoke(argv: string[], code = 0, extra: NodeJS.ProcessEnv = {}) {
    const child = spawn(process.execPath, ['dist/cli.js', ...argv], { cwd: root, env: { ...env, ...extra }, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '';
    child.stdout.on('data', chunk => { stdout += chunk; });
    child.stderr.on('data', chunk => { stderr += chunk; });
    const [actual] = await once(child, 'close');
    assert.equal(actual, code, argv.join(' ') + '\n' + stdout + stderr);
    return decode(stdout) as unknown as Output;
  }
  const sent = (method: string, path: string) => requests.filter(request => request.method === method && request.path === path).length;
  const rawWrite = ['api', 'POST', 'repos/sample/demo/issues', '--raw-field', 'title=Raw'];

  // Write settings: absent allows, allowWrites false refuses, a list restricts, and true without a list allows every write.
  for (const [label, writes, allowed] of [['no setting', undefined, true], ['allowWrites false', { allowWrites: false }, false],
    ['empty list', { allowWrites: true, operations: [] }, false], ['other operation', { allowWrites: true, operations: ['issueEditIssue'] }, false],
    ['allow all', { allowWrites: true }, true], ['exact operation', { allowWrites: true, operations: ['issueCreateIssue'] }, true]] as const) {
    await configure(writes ? { writes } : {});
    const before = sent('POST', base + '/issues');
    const result = await invoke(rawWrite, allowed ? 0 : 1);
    assert.equal(sent('POST', base + '/issues') - before, allowed ? 1 : 0, label + ' decides raw writes');
    if (!allowed) assert.equal(result.error.code, 'READ_ONLY', label);
    const namedAllowed = allowed && label !== 'exact operation';
    const named = await invoke(['label', 'create', '--repo', 'sample/demo', '--name', 'n' + label.length, '--color', 'ff0000', '--allow-write', 'issueCreateLabel', '--preview'],
      namedAllowed ? 0 : 1);
    assert.equal(Boolean(named.confirmation), namedAllowed, label + ' decides named writes');
  }
  await configure({});
  assert.equal((await invoke(rawWrite, 1, { GITEA_AXI_READ_ONLY: 'true' })).error.code, 'READ_ONLY', 'GITEA_AXI_READ_ONLY always wins');
  // Hosted runs keep today's behaviour: a missing setting still needs the hosted operation list.
  for (const [hosted, allowed] of [['', false], ['issueEditIssue', false], ['issueCreateIssue', true]] as const) {
    const before = sent('POST', base + '/issues');
    await invoke(rawWrite, allowed ? 0 : 1, { GITEA_AXI_HOST_WRITE_OPERATIONS: hosted });
    assert.equal(sent('POST', base + '/issues') - before, allowed ? 1 : 0, 'hosted list ' + JSON.stringify(hosted));
  }
  assert.equal((await invoke(['setup', 'hooks'], 1, { GITEA_AXI_HOSTED: '1' })).error.code, 'READ_ONLY', 'GITEA_AXI_HOSTED marks a hosted run');
  const environmentProfile = { GITEA_AXI_CONFIG: join(scratch, 'none.json'), GITEA_AXI_PROFILE: '', GITEA_AXI_ORIGIN: origin, GITEA_AXI_TOKEN_ORIGIN: origin,
    GITEA_AXI_TOKEN: JSON.stringify({ env: 'TEST_TOKEN' }), GITEA_AXI_ALLOW_INSECURE_HTTP: 'true' };
  for (const value of ['1', 'yes']) {
    assert.equal((await invoke(['api', 'version'], 1, { ...environmentProfile, GITEA_AXI_SHOW_SECRETS: value })).error.code, 'CONFIG_INVALID');
  }
  version = { version: '1.23.4', password: 'VENDOR-PASS-77' };
  for (const [value, shown] of [['true', true], ['false', false], [undefined, false], ['', false]] as const) {
    const output = await invoke(['api', 'version'], 0, { ...environmentProfile, ...(value === undefined ? {} : { GITEA_AXI_SHOW_SECRETS: value }) });
    assert.equal(JSON.stringify(output).includes('VENDOR-PASS-77'), shown, 'GITEA_AXI_SHOW_SECRETS=' + value);
  }
  // A hosted run without the setting prints exactly what main prints, and an explicit setting is honoured there.
  const hostedProfile = { ...environmentProfile, GITEA_AXI_HOSTED: '1' };
  const unset = await invoke(['api', 'version'], 0, hostedProfile);
  assert.deepEqual(await invoke(['api', 'version'], 0, { ...hostedProfile, GITEA_AXI_SHOW_SECRETS: '' }), unset, 'An empty switch value counts as unset');
  assert.deepEqual(unset, { data: { version: '1.23.4', password: '[REDACTED]' }, total: null, next: null, truncated: false }, 'Hosted output without the setting matches main');
  assert.deepEqual((await invoke(['api', 'repos/sample/demo/hooks'], 1, hostedProfile)).error,
    { code: 'READ_ONLY', operation: 'api', reason: 'Routes that return a credential are refused' }, 'Hosted refusal without the setting matches main');
  assert.deepEqual((await invoke(['api', 'version'], 0, { ...hostedProfile, GITEA_AXI_SHOW_SECRETS: 'false' })).secrets, { hidden: true, help: secretHint });
  assert.equal(JSON.stringify(await invoke(['api', 'version'], 0, { ...hostedProfile, GITEA_AXI_SHOW_SECRETS: 'true' })).includes('VENDOR-PASS-77'), true);
  // A hosted run refuses a write setting without an operation list, and keeps an exact list.
  for (const [writes, allowed] of [[{ allowWrites: true }, false], [{ allowWrites: true, operations: ['issueCreateIssue'] }, true]] as const) {
    await configure({ writes });
    const before = sent('POST', base + '/issues');
    await invoke(rawWrite, allowed ? 0 : 1, { GITEA_AXI_HOSTED: '1' });
    assert.equal(sent('POST', base + '/issues') - before, allowed ? 1 : 0, 'hosted ' + JSON.stringify(writes));
  }
  await configure({ showSecrets: 'yes' });
  assert.equal((await invoke(['api', 'version'], 1)).error.code, 'CONFIG_INVALID');

  // Secrets off: vendor secret fields are hidden with the notice, and routes for another party's secrets stay refused.
  await configure({});
  version = { version: '1.23.4', password: 'VENDOR-PASS-77', note: [token, ...encoded, '[REDACTED]'].join(' ') };
  const hidden = await invoke(['api', 'version']);
  assert.equal(JSON.stringify(hidden).includes('VENDOR-PASS-77'), false);
  assert.deepEqual(hidden.secrets, { hidden: true, help: secretHint });
  for (const form of [token, ...encoded.map(text => text.slice(4, -4))]) assert.equal(JSON.stringify(hidden).includes(form), false, form);
  version = { version: '1.23.4', note: ['[REDACTED]', token, 'eyJhbGciOiJub25lIn0.eyJzdWIiOiJ4In0.c2ln'].join(' ') };
  assert.equal((await invoke(['api', 'version'])).secrets, undefined, 'Vendor text, the stored token and a JWT never raise the notice');
  const hooksBefore = sent('GET', base + '/hooks');
  const refused = await invoke(['api', 'repos/sample/demo/hooks'], 1);
  assert.equal(refused.error.code, 'READ_ONLY');
  assert.match(refused.error.reason, /showSecrets: true/);
  assert.equal(sent('GET', base + '/hooks'), hooksBefore, 'A refused secret route sends nothing');
  assert.equal((await invoke(['api', 'users/sample/tokens'], 1, {})).error.code, 'READ_ONLY');
  await configure({ showSecrets: false, writes: { allowWrites: true } });
  assert.equal((await invoke(['api', 'repos/sample/demo/hooks'], 1)).error.code, 'READ_ONLY', 'An explicit false keeps the route refused');

  // The stored token stays hidden in percent-escaped form with any hex case, also right after a percent sign.
  const escaped = encodeURIComponent(token);
  const cases = [escaped, escaped.replace(/%[0-9A-F]{2}/g, hex => hex.toLowerCase()), escaped.replace(/%2F/g, '%2f')];
  version = { version: '1.23.4', note: ['%', '%2', '%2f', '%%', '100%a', ''].flatMap(prefix => cases.map(form => prefix + form)).join(' ') };
  const percent = JSON.stringify(await invoke(['api', 'version']));
  for (const form of cases) assert.equal(percent.includes(form), false, 'Percent-escaped token ' + form);
  assert.equal(percent.includes('CANARY-access-'), false);

  // Secrets on: another party's secrets show, while the stored token and the account's own credential routes stay hidden.
  await configure({ showSecrets: true });
  version = { version: '1.23.4', password: 'VENDOR-PASS-77', access_token: 'ACCESS-1', note: [token, ...encoded].join(' ') };
  const shown = await invoke(['api', 'version']);
  assert.equal(JSON.stringify(shown).includes('VENDOR-PASS-77'), true);
  assert.equal(JSON.stringify(shown).includes('ACCESS-1'), false);
  assert.equal(shown.secrets, undefined);
  for (const form of [token, ...encoded.map(text => text.slice(4, -4))]) assert.equal(JSON.stringify(shown).includes(form), false, form);
  assert.equal(JSON.stringify(await invoke(['api', 'repos/sample/demo/hooks'])).includes('HOOK-SECRET-4821'), true);
  for (const path of ['users/sample/tokens']) {
    assert.equal((await invoke(['api', path], 1)).error.code, 'READ_ONLY', path + ' stays refused');
  }
  const input = join(scratch, 'hook.json');
  await writeFile(input, JSON.stringify({ type: 'gitea', active: true, config: { url: 'https://hooks.example.test/y', content_type: 'json', secret: 'CALLER-SECRET-9931' } }), { mode: 0o600 });
  const createdHook = await invoke(['api', 'POST', 'repos/sample/demo/hooks', '--input', input]);
  assert.equal(JSON.stringify(createdHook).includes('CALLER-SECRET-9931'), false, 'The caller\'s own secret stays hidden when echoed');
  assert.equal((await invoke(['api', 'POST', 'repos/sample/demo/hooks', '--input', input], 1, { GITEA_AXI_HOST_WRITE_OPERATIONS: 'issueCreateIssue' })).error.code, 'READ_ONLY');
  const preview = await invoke(['label', 'create', '--repo', 'sample/demo', '--name', 'shown', '--color', 'ff0000', '--allow-write', 'issueCreateLabel', '--preview']);
  assert.equal(JSON.stringify(preview).includes('LABEL-TOKEN-5521'), false, 'A write preview hides secrets with the switch on');
  assert.equal(preview.secrets, undefined, 'A write preview says nothing about the switch');
  assert.equal(JSON.stringify(await invoke(['api', 'repos/sample/demo/labels'])).includes('LABEL-TOKEN-5521'), true, 'An ordinary read follows the switch');

  // Outside hosted runs Gitea's permissions decide credential changes that return no secret, and public key text is a read.
  await configure({});
  const userInput = join(scratch, 'user.json');
  await writeFile(userInput, JSON.stringify({ login: 'new', email: 'new@example.test', password: 'USER-PASS-3301' }), { mode: 0o600 });
  const migrateInput = join(scratch, 'migrate.json');
  await writeFile(migrateInput, JSON.stringify({ clone_addr: 'https://source.example.test/x', repo_name: 'moved', auth_token: 'MIGRATE-TOKEN-4410' }), { mode: 0o600 });
  const secretInput = join(scratch, 'secret.json');
  await writeFile(secretInput, JSON.stringify({ data: 'ACTION-SECRET-2207' }), { mode: 0o600 });
  const keyInput = join(scratch, 'key.json');
  await writeFile(keyInput, JSON.stringify({ title: 'laptop', key: 'ssh-ed25519 AAAAPUBLIC' }), { mode: 0o600 });
  const oauthInput = join(scratch, 'oauth.json');
  await writeFile(oauthInput, JSON.stringify({ name: 'app', redirect_uris: ['https://app.example.test/cb'] }), { mode: 0o600 });
  const ordinary = [['POST', 'admin/users', ['--input', userInput]], ['PATCH', 'admin/users/new', ['--field', 'must_change_password=true']],
    ['POST', 'admin/users/new/keys', ['--input', keyInput]], ['POST', 'repos/migrate', ['--input', migrateInput]],
    ['PUT', 'user/actions/secrets/DEPLOY', ['--input', secretInput]], ['DELETE', 'user/actions/secrets/DEPLOY', []],
    ['DELETE', 'user/applications/oauth2/1', []]] as const;
  for (const [method, path, extra] of ordinary) {
    const before = sent(method, '/api/v1/' + path);
    const result = await invoke(['api', method, path, ...extra]);
    assert.equal(sent(method, '/api/v1/' + path) - before, 1, method + ' ' + path + ' is an ordinary write');
    for (const secret of ['USER-PASS-3301', 'MIGRATE-TOKEN-4410', 'ACTION-SECRET-2207']) assert.equal(JSON.stringify(result).includes(secret), false, secret + ' stays hidden in the echo');
    assert.equal(result.secrets, undefined, 'The caller\'s own secret raises no notice');
  }
  const argvBefore = requests.length;
  assert.equal((await invoke(['api', 'PATCH', 'admin/users/new', '--raw-field', 'password=ARGV-PASS-1'], 1)).error.code, 'CONFIG_INVALID', 'A password is never an argument');
  assert.equal((await invoke(['api', 'PUT', 'user/actions/secrets/DEPLOY', '--raw-field', 'data=ARGV-SECRET-1'], 1)).error.code, 'CONFIG_INVALID', 'An Actions secret is never an argument');
  assert.equal(requests.length, argvBefore);
  await configure({ writes: { allowWrites: false } });
  assert.equal((await invoke(['api', 'POST', 'admin/users', '--input', userInput], 1)).error.code, 'READ_ONLY', 'The normal write setting applies');
  await configure({});
  assert.match(String((await invoke(['api', 'signing-key.gpg'])).data), /PUBLIC/);
  assert.equal((await invoke(['api', 'user//gpg_key_token/'])).data, 'CHALLENGE-TEXT-8812', 'The challenge text is a read after path normalizing');
  // OAuth2 applications: reads hide the client secret, create needs the switch, and the account's own tokens stay refused.
  const apps = await invoke(['api', 'user/applications/oauth2']);
  assert.equal(JSON.stringify(apps).includes('LISTED-SECRET-5510'), false);
  assert.deepEqual(apps.secrets, { hidden: true, help: secretHint });
  const oauthBefore = sent('POST', '/api/v1/user/applications/oauth2');
  assert.match((await invoke(['api', 'POST', 'user/applications/oauth2', '--input', oauthInput], 1)).error.reason, /OAuth2 client secrets/);
  assert.equal(sent('POST', '/api/v1/user/applications/oauth2'), oauthBefore, 'A refused client secret route sends nothing');
  await configure({ showSecrets: true });
  assert.equal(JSON.stringify(await invoke(['api', 'POST', 'user/applications/oauth2', '--input', oauthInput])).includes('OAUTH-SECRET-6612'), true);
  for (const [method, path] of [['GET', 'users/sample/tokens'], ['POST', 'users/sample/tokens'], ['DELETE', 'users/sample/tokens/1'], ['GET', 'users/sample//tokens/']] as const) {
    const before = requests.length;
    assert.equal((await invoke(['api', method, path, ...(method === 'POST' ? ['--input', oauthInput] : [])], 1)).error.code, 'READ_ONLY', method + ' ' + path + ' stays refused');
    assert.equal(requests.length, before);
  }
  // Hosted runs keep main's refusals and texts for every route opened above, also with an operation list or the switch on.
  const hostedWrites = { ...hostedProfile, GITEA_AXI_HOST_WRITE_OPERATIONS: 'adminCreateUser,adminEditUser,adminCreatePublicKey,repoMigrate,updateUserSecret,userCreateOAuth2Application' };
  for (const shownSetting of [undefined, 'true'] as const) {
    const hostedEnv = { ...hostedWrites, ...(shownSetting ? { GITEA_AXI_SHOW_SECRETS: shownSetting } : {}) };
    const before = requests.length;
    for (const [method, path, extra] of ordinary.filter(([, path]) => !path.includes('oauth2'))) {
      assert.deepEqual((await invoke(['api', method, path, ...extra], 1, hostedEnv)).error,
        { code: 'READ_ONLY', operation: 'api', reason: path.startsWith('admin/') ? 'Administrative API routes are refused' : 'Routes that create or return a credential are refused' }, 'hosted ' + method + ' ' + path);
    }
    for (const path of ['signing-key.gpg', 'user/gpg_key_token']) {
      assert.deepEqual((await invoke(['api', path], 1, hostedEnv)).error, { code: 'READ_ONLY', operation: 'api', reason: 'Routes that return a credential are refused' }, 'hosted ' + path);
    }
    assert.equal(requests.slice(before).some(request => request.path !== '/api/v1/version'), false, 'Hosted refusals send nothing');
  }
  assert.deepEqual((await invoke(['api', 'POST', 'user/applications/oauth2', '--input', oauthInput], 1, hostedWrites)).error,
    { code: 'READ_ONLY', operation: 'api', reason: 'Routes that create or return a credential are refused' }, 'Hosted OAuth2 create without the setting matches main');
  assert.equal(JSON.stringify(await invoke(['api', 'POST', 'user/applications/oauth2', '--input', oauthInput], 0, { ...hostedWrites, GITEA_AXI_SHOW_SECRETS: 'true' })).includes('OAUTH-SECRET-6612'), true,
    'An explicit showSecrets: true opens a route refused only for its vendor secret, also hosted');
  assert.deepEqual((await invoke(['api', 'user/applications/oauth2'], 1, hostedProfile)).error,
    { code: 'READ_ONLY', operation: 'api', reason: 'Routes that return a credential are refused' }, 'Hosted OAuth2 list without the setting matches main');
  assert.equal(JSON.stringify(await invoke(['api', 'user/applications/oauth2'], 0, { ...hostedProfile, GITEA_AXI_SHOW_SECRETS: 'true' })).includes('LISTED-SECRET-5510'), true);

  // A hosted run without an explicit switch refuses a credential route at once, before any other check, as main did.
  await configure({});
  const getRefusal = { code: 'READ_ONLY', operation: 'api', reason: 'Routes that return a credential are refused' };
  const postRefusal = { code: 'READ_ONLY', operation: 'api', reason: 'Routes that create or return a credential are refused' };
  const hookPost = ['api', 'POST', 'repos/sample/demo/hooks', '--input', join(scratch, 'hook.json')];
  await writeFile(join(scratch, 'hook.json'), JSON.stringify({ type: 'gitea', config: { url: 'https://hooks.example.test/x', content_type: 'json' } }), { mode: 0o600 });
  await writeFile(join(scratch, 'broken.json'), '{', { mode: 0o600 });
  await writeFile(join(scratch, 'open.json'), JSON.stringify({ version: 1, profiles: { test: profile } }), { mode: 0o644 });
  for (const [label, extra] of [['invalid config', { GITEA_AXI_CONFIG: join(scratch, 'broken.json') }], ['insecure config', { GITEA_AXI_CONFIG: join(scratch, 'open.json') }],
    ['missing profile', { GITEA_AXI_PROFILE: 'missing' }], ['read-only', { GITEA_AXI_READ_ONLY: 'true' }], ['hosted list', { GITEA_AXI_HOST_WRITE_OPERATIONS: '' }]] as const) {
    assert.deepEqual((await invoke(['api', 'repos/sample/demo/hooks'], 1, { GITEA_AXI_HOSTED: '1', ...extra })).error, getRefusal, 'hosted GET, ' + label);
    assert.deepEqual((await invoke(hookPost, 1, { GITEA_AXI_HOSTED: '1', ...extra })).error, postRefusal, 'hosted POST, ' + label);
  }
  await configure({ showSecrets: true });
  assert.equal((await invoke(hookPost, 1, { GITEA_AXI_HOSTED: '1', GITEA_AXI_HOST_WRITE_OPERATIONS: '' })).error.reason, 'Write policy must explicitly allow repoCreateHook',
    'With the switch explicitly on the usual checks follow');
  // A hosted run without the setting prints client_secret as main did.
  await configure({});
  version = { version: '1.23.4', client_secret: 'CLIENT-SECRET-3301' };
  assert.equal(JSON.stringify(await invoke(['api', 'version'], 0, { GITEA_AXI_HOSTED: '1' })).includes('CLIENT-SECRET-3301'), true, 'hosted unset prints client_secret');
  assert.equal(JSON.stringify(await invoke(['api', 'version'])).includes('CLIENT-SECRET-3301'), false, 'standalone hides client_secret');
  // Only a really hidden value raises the notice.
  version = { version: '1.23.4', password: '[REDACTED]' };
  assert.equal((await invoke(['api', 'version'])).secrets, undefined, 'An exact [REDACTED] from the vendor raises no notice');
  version = { version: '1.23.4', password: '[REDACTED]real' };
  assert.deepEqual((await invoke(['api', 'version'])).secrets, { hidden: true, help: secretHint });
  // Text is hidden before it is cut, so a cut reason or body never shows the start of the token.
  for (const at of [985, 990, 995, 999]) {
    refuse = { status: 403, type: 'text/plain', body: 'x'.repeat(at) + token + ' tail', path: /\/issues$/ };
    const reason = (await invoke(rawWrite, 1)).error.reason;
    assert.doesNotMatch(reason, /CANARY|\[(?:R(?:E(?:D(?:A(?:C(?:T(?:E(?:D)?)?)?)?)?)?)?)?$/, 'reason cut at ' + at);
    refuse = { status: 403, type: 'application/json', body: JSON.stringify({ message: 'y'.repeat(at) + token }), path: /\/issues$/ };
    assert.doesNotMatch((await invoke(rawWrite, 1)).error.reason, /CANARY/, 'JSON reason cut at ' + at);
    issue.body = 'z'.repeat(at) + token + 'z'.repeat(200);
    assert.doesNotMatch(JSON.stringify(await invoke(['issue', 'view', '1', '--repo', 'sample/demo'])), /CANARY/, 'issue body cut at ' + at);
    release.body = 'r'.repeat(at + 500) + token + 'r'.repeat(200);
    assert.doesNotMatch(JSON.stringify(await invoke(['release', 'view', 'v1', '--repo', 'sample/demo'])), /CANARY/, 'release body cut at ' + at);
  }
  refuse = undefined;
  issue.body = 'Before';

  // A definite 401 or 403 changed nothing, and its plain text reason is passed on.
  await configure({});
  refuse = { status: 403, type: 'text/plain', body: 'Forbidden\nby branch policy', path: /\/issues$/ };
  const denied = await invoke(rawWrite, 1);
  assert.equal(denied.error.code, 'PERMISSION_DENIED');
  assert.match(denied.error.reason, /^Gitea refused the write, so nothing changed: .*HTTP 403: Forbidden by branch policy$/);
  const hostedDenied = await invoke(rawWrite, 1, { GITEA_AXI_HOST_WRITE_OPERATIONS: 'issueCreateIssue' });
  assert.match(hostedDenied.error.reason, /HTTP 403$/, 'A hosted run without the switch prints no vendor text that main never printed');
  refuse = { status: 401, type: 'application/json', body: '{"message":"token expired"}', path: /\/labels$/ };
  const named = ['label', 'create', '--repo', 'sample/demo', '--name', 'refused', '--color', '00ff00', '--allow-write', 'issueCreateLabel'];
  const refusedLabel = await invoke([...named, '--confirm', (await invoke([...named, '--preview'])).confirmation], 1);
  assert.equal(refusedLabel.error.code, 'AUTH_REQUIRED');
  assert.match(refusedLabel.error.reason, /^Gitea refused the write, so nothing changed: .*HTTP 401: token expired$/);
  assert.match(await readFile(log, 'utf8'), /"state":"refused"/);
  assert.ok((await invoke([...named, '--preview'])).confirmation, 'A refused write leaves no unresolved attempt');
  // A refusal after an earlier step changed something never says nothing changed.
  refuse = { status: 403, type: 'application/json', body: '{"message":"locked"}', path: /\/issues\/1\/comments$/ };
  const close = ['issue', 'close', '1', '--repo', 'sample/demo', '--comment', 'Done', '--allow-write', 'issueEditIssue,issueCreateComment'];
  const partial = await invoke([...close, '--confirm', (await invoke([...close, '--preview'])).confirmation], 1);
  assert.equal(partial.error.code, 'WRITE_INCOMPLETE', partial.error.reason);
  assert.doesNotMatch(partial.error.reason, /nothing changed/);
  refuse = undefined;

  // A write that fails before it is handed to the network is reported and journaled as not sent.
  const create = ['label', 'create', '--repo', 'sample/demo', '--name', 'unsent', '--color', '0000ff', '--allow-write', 'issueCreateLabel'];
  const confirmation = (await invoke([...create, '--preview'])).confirmation;
  await chmod(log, 0o644);
  const posts = sent('POST', base + '/labels');
  const unsent = await invoke([...create, '--confirm', confirmation], 1);
  assert.equal(unsent.error.code, 'WRITE_NOT_SENT');
  assert.match(unsent.error.reason, /nothing changed/);
  assert.equal(sent('POST', base + '/labels'), posts);
  await chmod(log, 0o600);
  assert.deepEqual((await invoke(['write', 'reconcile', confirmation])).states, ['not-sent']);

  // The redactor stays linear and covers every character the former patterns covered.
  const credentials = await import(pathToFileURL(join(root, 'dist/credentials.js')).href) as {
    redact(value: unknown): unknown; registerSecret(value: string): void; showVendorSecrets(shown: boolean): void; previewHidesSecrets(): void;
    replacementPasses(): number; bytesContainSecret(bytes: Buffer): boolean; cutHidden(hidden: string, maximum: number): string;
    vendorSecretNotice(): boolean; redactJwts(text: string, replace?: (match: string) => string): string;
    redactPrivateKeys(text: string, replace?: (match: string) => string): string };
  const formerPem = /-----BEGIN [^-]*PRIVATE KEY-----[\s\S]*?-----END [^-]*PRIVATE KEY-----/g;
  const formerJwt = /\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g;
  const pieces = ['-----BEGIN ', '-----END ', 'PRIVATE KEY-----', 'RSA ', '-', ' ', '\n', 'eyJ', '.', 'a', 'Z9', '_', 'x'];
  let seed = 11;
  const random = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
  for (let round = 0; round < 20_000; round++) {
    let text = '';
    for (let count = Math.floor(random() * 24); count > 0; count--) text += pieces[Math.floor(random() * pieces.length)];
    const mask = (match: string) => '\u0000'.repeat(match.length);
    const before = text.replace(formerPem, mask).replace(formerJwt, mask);
    const after = credentials.redactJwts(credentials.redactPrivateKeys(text, mask), mask);
    assert.equal(after.length, text.length);
    for (let index = 0; index < text.length; index++) {
      if (before[index] === '\u0000') assert.equal(after[index], '\u0000', `Former redaction kept at ${index}: ${JSON.stringify(text)}`);
    }
  }
  // The stored token stays hidden with escaped slashes and in RFC 3986 percent form.
  const spelled = "tok'!(1)*/end-1234";
  credentials.registerSecret(spelled);
  const strict = encodeURIComponent(spelled).replace(/[!'()*]/g, character => '%' + character.charCodeAt(0).toString(16).toUpperCase());
  for (const form of [spelled.replaceAll('/', '\\/'), strict, strict.toLowerCase()]) {
    assert.equal(JSON.stringify(credentials.redact({ text: 'x ' + form + ' y' })).includes('end-1234'), false, 'Spelled token ' + form);
  }
  for (let index = 0; index < 300; index++) credentials.registerSecret('registered-secret-value-' + index);
  for (const text of ['-----BEGIN '.repeat(100_000), `-----BEGIN ${'-----END -'.repeat(100_000)}`, 'eyJ'.repeat(300_000),
    '-eyJa'.repeat(100_000), `${'-----BEGIN RSA PRIVATE KEY-----x'.repeat(30_000)}`, 'registered-secret-value-'.repeat(40_000)]) {
    const start = performance.now();
    credentials.redact({ text });
    const elapsed = performance.now() - start;
    assert.ok(elapsed < 2_000, `Redaction took ${Math.round(elapsed)} ms on ${text.length} characters`);
  }
  // A bounded diff is redacted before it is cut, so no part of the token or its marker survives the cut.
  const output = await import(pathToFileURL(join(root, 'dist/output.js')).href) as { diffOutput(text: string, full: boolean): { diff: string; truncated: boolean } };
  credentials.registerSecret('DIFFTOKEN-0123456789');
  for (let cut = 9_990; cut < 10_001; cut++) {
    const diff = output.diffOutput('+'.repeat(cut) + 'DIFFTOKEN-0123456789' + '+'.repeat(20_000), false);
    assert.equal(diff.truncated, true);
    assert.doesNotMatch(diff.diff, /DIFFTOKEN|\[(?:R(?:E(?:D(?:A(?:C(?:T(?:E(?:D)?)?)?)?)?)?)?)?$/, 'cut at ' + cut);
  }
  // Many secret fields cost one pattern test each, not one pass per registered form.
  credentials.showVendorSecrets(true);
  for (let index = 0; index < 100; index++) credentials.registerSecret('known-secret-value-' + index);
  const passes = credentials.replacementPasses();
  const fields = Array.from({ length: 25_000 }, (_, index) => ({ password: 'field-value-' + index, note: 'note ' + index }));
  const shownFields = credentials.redact({ fields, last: 'known-secret-value-7' }) as { fields: Row[]; last: string };
  assert.equal(credentials.replacementPasses() - passes, 1, 'Only the string that holds a known secret gets a replacement pass');
  assert.equal(shownFields.last, '[REDACTED]');
  assert.equal(shownFields.fields[0]!.password, 'field-value-0');
  // A large registered input keeps the combined search small, and a text that shares only its start stays visible.
  const large = 'large-input-' + 'x'.repeat(200_000);
  credentials.registerSecret(large);
  assert.equal(JSON.stringify(credentials.redact({ text: 'a ' + large + ' b' })), JSON.stringify({ text: 'a [REDACTED] b' }));
  const sameStart = large.slice(0, 1_000) + 'y';
  assert.equal((credentials.redact({ text: sameStart }) as { text: string }).text, sameStart);
  // The stored token stays hidden after JSON escaping with escaped slashes, also in downloads, and credential keys stay hidden.
  const quoted = 'quote"and/slash-5678';
  credentials.registerSecret(quoted);
  const escapedSlash = JSON.stringify(quoted).slice(1, -1).replaceAll('/', '\\/');
  assert.equal(JSON.stringify(credentials.redact({ text: 'x ' + escapedSlash + ' y' })).includes('slash-5678'), false, 'JSON-escaped token with escaped slashes');
  assert.equal(JSON.stringify(credentials.redact({ text: 'x ' + quoted.replaceAll('/', '\\/') + ' y' })).includes('slash-5678'), false, 'Plain token with escaped slashes');
  for (const form of [escapedSlash, strict, strict.toLowerCase()]) assert.equal(credentials.bytesContainSecret(Buffer.from('x' + form + 'x')), true, 'Download form ' + form);
  assert.deepEqual(credentials.redact({ authorization_header: 'Basic abc' }), { authorization_header: '[REDACTED]' });
  assert.equal(JSON.stringify(credentials.redact({ text: 'ssh://user:SSH-PASS-1@host.example.test/x git://u:GIT-PASS-2@host.example.test/y' })).match(/SSH-PASS|GIT-PASS/), null);
  process.env.GITEA_AXI_HOSTED = '1';
  assert.equal(JSON.stringify(credentials.redact({ text: 'ssh://user:SSH-PASS-1@host.example.test/x' })).includes('SSH-PASS-1'), true, 'Hosted runs keep the earlier ssh URL text');
  delete process.env.GITEA_AXI_HOSTED;
  assert.equal(credentials.cutHidden('a'.repeat(995) + '[REDACTED]tail', 1000), 'a'.repeat(995));
  assert.deepEqual(credentials.redact({ secret: 'shown' }), { secret: 'shown' });
  credentials.previewHidesSecrets();
  assert.deepEqual(credentials.redact({ secret: 'shown' }), { secret: '[REDACTED]' });
  assert.equal(credentials.vendorSecretNotice(), false, 'A preview raises no notice');
  console.log(JSON.stringify({ task: 'access', result: 'passed' }));
} finally {
  server.close();
  await rm(scratch, { recursive: true, force: true });
}
