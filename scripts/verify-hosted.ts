import './deny-network.ts';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { decode } from '@toon-format/toon';

// A hosted run without the showSecrets setting refuses what 0.1.5 refused and shows no vendor text or secret that 0.1.5 hid.
type Row = Record<string, unknown>;
interface Output { error: { code: string; reason: string }; confirmation: string; data: Row[]; partial: boolean; sections: Record<string, Row> }

// Every route that 0.1.5 refused as an admin, credential or download route, taken from its generated/routes.json.
const refusedByFormer = `
GET admin/cron|POST admin/cron/{task}|GET admin/emails|GET admin/emails/search|GET admin/hooks|POST admin/hooks|GET admin/hooks/{id}|DELETE admin/hooks/{id}
PATCH admin/hooks/{id}|GET admin/orgs|GET admin/runners/registration-token|GET admin/unadopted|POST admin/unadopted/{owner}/{repo}|DELETE admin/unadopted/{owner}/{repo}
GET admin/users|POST admin/users|DELETE admin/users/{username}|PATCH admin/users/{username}|GET admin/users/{username}/badges|POST admin/users/{username}/badges
DELETE admin/users/{username}/badges|POST admin/users/{username}/keys|DELETE admin/users/{username}/keys/{id}|POST admin/users/{username}/orgs
POST admin/users/{username}/rename|POST admin/users/{username}/repos
GET repos/{owner}/{repo}/archive/{archive}|GET repos/{owner}/{repo}/git/commits/{sha}.{diffType}|GET repos/{owner}/{repo}/media/{filepath}
GET repos/{owner}/{repo}/pulls/{index}.{diffType}|GET repos/{owner}/{repo}/raw/{filepath}
POST repos/migrate|GET repos/{owner}/{repo}/signing-key.gpg|GET signing-key.gpg|GET user/gpg_key_token|PUT user/actions/secrets/{secretname}|DELETE user/actions/secrets/{secretname}
GET users/{username}/tokens|POST users/{username}/tokens|DELETE users/{username}/tokens/{token}
GET orgs/{org}/actions/runners/registration-token|GET orgs/{org}/hooks|POST orgs/{org}/hooks|GET orgs/{org}/hooks/{id}|PATCH orgs/{org}/hooks/{id}
GET repos/{owner}/{repo}/actions/runners/registration-token|GET repos/{owner}/{repo}/hooks|POST repos/{owner}/{repo}/hooks|GET repos/{owner}/{repo}/hooks/{id}
PATCH repos/{owner}/{repo}/hooks/{id}|POST repos/{owner}/{repo}/push_mirrors|GET user/actions/runners/registration-token
GET user/applications/oauth2|POST user/applications/oauth2|GET user/applications/oauth2/{id}|PATCH user/applications/oauth2/{id}
GET user/hooks|POST user/hooks|GET user/hooks/{id}|PATCH user/hooks/{id}`.trim().split(/[|\n]/).map(line => line.split(' ') as [string, string]);
// These return another party's secret, so an explicit showSecrets: true opens them: the routes from "GET orgs/{org}/actions/runners/registration-token" on, and these five admin routes.
const openedAdmin = ['GET admin/hooks', 'POST admin/hooks', 'GET admin/hooks/{id}', 'PATCH admin/hooks/{id}', 'GET admin/runners/registration-token'];
const openedBySwitch = refusedByFormer.filter((route, index) => index >= refusedByFormer.findIndex(([, path]) => path.startsWith('orgs/')) || openedAdmin.includes(route.join(' ')));

const root = fileURLToPath(new URL('../', import.meta.url));
const scratch = await mkdtemp(join(root, '.hosted-check-'));
const token = 'gT4kQ9/zR+7mW2xBLp8vN3sD6hJ';
const vendor = 'VENDOR-TEXT-5150';
const base = '/api/v1/repos/sample/demo';
const user = { id: 1, login: 'sample' };
const issue = { id: 101, number: 1, title: 'Selected', body: 'Before', state: 'open', labels: [], assignees: [], user };
const refusals: Record<string, [string, string]> = {
  json: ['application/json', JSON.stringify({ message: vendor })], text: ['text/plain', vendor], html: ['text/html', `<html>${vendor}</html>`],
  string: ['application/json', JSON.stringify(vendor)], cut: ['application/json', `{"message":"${vendor}`], list: ['application/json', JSON.stringify([{ message: vendor }])],
};
const requests: string[] = [];
// Gitea refuses a write whose text says so, for example "refuse 403 json".
const written: string[] = [];
let title = 'Selected', failure = '', link = '';

const server = createServer((request, response) => {
  void (async () => {
    const url = new URL(request.url!, 'http://127.0.0.1'), path = url.pathname, method = request.method!;
    let body = '';
    for await (const chunk of request) body += String(chunk);
    requests.push(method + ' ' + request.url!);
    const json = (data: unknown, status = 200, headers: Row = {}) => response.writeHead(status, { 'content-type': 'application/json', ...headers } as Record<string, string>).end(JSON.stringify(data));
    if (method !== 'GET') written.push(body);
    const refuse = /refuse (\d+) (\w+)/.exec(body);
    if (refuse) {
      const [type, text] = refusals[refuse[2]!]!;
      response.writeHead(Number(refuse[1]), { 'content-type': type }).end(text);
      return;
    }
    if (failure && path === base + '/labels') return json({ message: failure }, 500);
    const hook = { id: 7, type: 'gitea', active: true, config: { url: 'https://hooks.example.test/x', secret: 'ADMIN-SECRET-7713' } };
    if (path === '/api/v1/admin/hooks') return method === 'GET' ? json([hook]) : json(hook, 201);
    if (path === '/api/v1/admin/hooks/7') return json(hook);
    if (path === '/api/v1/admin/runners/registration-token') return json({ token: 'ADMIN-SECRET-7713' });
    if (path === '/api/v1/version') return json({ version: '1.23.4' });
    if (path === base) return json({ id: 1, name: 'demo', full_name: 'sample/demo', owner: user, default_branch: 'main', private: false });
    if (path === base + '/issues') return method === 'GET' ? json([{ ...issue, title }], 200, link ? { link } : {}) : json({ ...issue, ...JSON.parse(body) as Row, id: 102, number: 2 }, 201);
    if (path === base + '/issues/1') return json({ ...issue, ...(method === 'PATCH' ? JSON.parse(body) as Row : {}) });
    if (path === base + '/issues/1/comments') return method === 'GET' ? json([]) : json({ id: 5, body: 'Done', user }, 201);
    if ([base + '/labels', base + '/pulls', base + '/releases'].includes(path)) return json([]);
    json({ message: 'unknown fake route' }, 404);
  })();
});

try {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
  // Each run gets its own home, so runs can overlap and no attempt guard leaks into the next case.
  let homes = 0;
  async function home(extra: Row = {}) {
    const directory = join(scratch, 'home-' + homes++);
    await mkdir(directory);
    await writeFile(join(directory, 'config.json'), JSON.stringify({ version: 1, profiles: { artium: { origin, tokenOrigin: origin, token: { env: 'TEST_TOKEN' }, allowInsecureHttp: true, ...extra } } }), { mode: 0o600 });
    return directory;
  }
  const plain = await home();
  async function invoke(argv: string[], code = 0, directory = plain, extra: NodeJS.ProcessEnv = {}) {
    const child = spawn(process.execPath, ['dist/cli.js', ...argv], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'], env: {
      NODE_OPTIONS: process.env.NODE_OPTIONS, PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, HOME: directory, APPDATA: directory, XDG_CONFIG_HOME: directory,
      GITEA_AXI_CONFIG: join(directory, 'config.json'), GITEA_AXI_PROFILE: 'artium', GITEA_AXI_WRITE_LOG: join(directory, 'state', 'writes.log'), GITEA_AXI_HOSTED: '1', TEST_TOKEN: token, ...extra } });
    let stdout = '', stderr = '';
    child.stdout.on('data', chunk => { stdout += chunk; });
    child.stderr.on('data', chunk => { stderr += chunk; });
    const [actual] = await once(child, 'close');
    assert.equal(actual, code, argv.join(' ') + '\n' + stdout + stderr);
    return { text: stdout + stderr, value: decode(stdout) as unknown as Output };
  }

  // One hidden part never uncovers another: a JWT that carries the token in base64, and a private key right after AccountKey=.
  const keyText = 'MIIEvQIBADANBgkqhkiG9w0BAQEFAASC';
  const jwtPayload = Buffer.from('{"sub":"claims-of-the-user","k":"' + token + '"}').toString('base64url');
  const texts: [string, string, string[]][] = [
    ['JWT with the stored token', `CONTROL eyJhbGciOiJIUzI1NiJ9.${jwtPayload}.c2lnbmF0dXJlLXBhcnQ END`, [jwtPayload.slice(0, 16), 'eyJhbGciOiJIUzI1NiJ9', 'c2lnbmF0dXJlLXBhcnQ']],
    ['private key after AccountKey=', `CONTROL AccountKey=-----BEGIN PRIVATE KEY-----\n${keyText}\n-----END PRIVATE KEY----- END`, [keyText.slice(0, 16)]],
  ];
  for (const [label, text, parts] of texts) {
    title = failure = text;
    const output = await invoke(['issue', 'list', '--repo', 'sample/demo']);
    const [error, partial] = await Promise.all([invoke(['label', 'list', '--repo', 'sample/demo'], 1), invoke(['--repo', 'sample/demo'])]);
    assert.equal(partial.value.partial, true);
    assert.equal(partial.value.sections.labels!.status, 'error');
    for (const [place, result] of [['output', output], ['error', error], ['partial result', partial]] as const) {
      assert.match(result.text, /CONTROL .*\[REDACTED\].* END/, label + ' reaches the ' + place);
      for (const part of parts) assert.equal(result.text.includes(part), false, `${label} in the ${place} shows ${part}: ${result.text}`);
    }
  }
  title = 'Selected';
  failure = '';

  // A named write that Gitea refuses prints no text from Gitea, now or later, and a repeat stays refused.
  const create = (text: string) => ['issue', 'create', '--repo', 'sample/demo', '--title', text, '--body', 'Text', '--allow-write', 'issueCreateIssue'];
  const close = (text: string) => ['issue', 'close', '1', '--repo', 'sample/demo', '--comment', text, '--allow-write', 'issueEditIssue,issueCreateComment'];
  const hostedWrites = { GITEA_AXI_HOST_WRITE_OPERATIONS: 'issueCreateIssue,issueEditIssue,issueCreateComment' };
  async function refusedWrite(first: boolean, status: number, body: string) {
    const text = `refuse ${status} ${body}`, label = (first ? 'issue create, ' : 'issue close, ') + text, command = (first ? create : close)(text + (first ? '' : ' later'));
    const directory = await home();
    const { confirmation } = (await invoke([...command, '--preview'], 0, directory, hostedWrites)).value;
    const result = await invoke([...command, '--confirm', confirmation], 1, directory, hostedWrites);
    assert.equal(result.value.error.code, !first ? 'WRITE_INCOMPLETE' : status === 401 ? 'AUTH_REQUIRED' : 'PERMISSION_DENIED', label);
    assert.match(result.value.error.reason, first ? new RegExp(`^Gitea refused the write, so nothing changed: HTTP ${status}$`) : new RegExp(`step 2 was refused \\(HTTP ${status}\\)`), label);
    const again = await invoke([...command, '--confirm', confirmation], 1, directory, hostedWrites);
    assert.equal(again.value.error.code, 'WRITE_OUTCOME_UNKNOWN', label + ', repeat');
    assert.equal((await invoke([...command, '--preview'], 1, directory, hostedWrites)).value.error.code, 'WRITE_OUTCOME_UNKNOWN', label + ', new preview');
    assert.equal(written.filter(sent => sent.includes(text + (first ? '"' : ' later'))).length, 1, label + ', the repeat sends nothing');
    const reconciled = await invoke(['write', 'reconcile', confirmation], 0, directory, hostedWrites);
    const log = await readFile(join(directory, 'state', 'writes.log'), 'utf8');
    assert.match(log, /"state":"refused"/, label);
    for (const [place, shown] of [['answer', result.text], ['repeat', again.text], ['reconcile', reconciled.text], ['log', log]] as const) assert.equal(shown.includes(vendor), false, label + ' in the ' + place);
  }
  const kinds = Object.keys(refusals).map((body, index) => [index % 2 ? 401 : 403, body] as const);
  for (const kind of [kinds.slice(0, 3), kinds.slice(3)]) await Promise.all(kind.flatMap(([status, body]) => [refusedWrite(true, status, body), refusedWrite(false, status, body)]));
  // The same texts do reach a run that is not hosted, and a hosted run of a raw write keeps the JSON message as in 0.1.5.
  const alone = await home(), aloneEnv = { GITEA_AXI_HOSTED: undefined, GITEA_AXI_PROFILE: 'artium-local', GITEA_AXI_CONFIG: join(alone, 'config.json') };
  await writeFile(join(alone, 'config.json'), (await readFile(join(alone, 'config.json'), 'utf8')).replace('"artium"', '"artium-local"'));
  const refused = create('refuse 403 json');
  const { confirmation } = (await invoke([...refused, '--preview'], 0, alone, aloneEnv)).value;
  assert.match((await invoke([...refused, '--confirm', confirmation], 1, alone, aloneEnv)).value.error.reason, new RegExp(vendor));
  assert.ok((await invoke([...refused, '--preview'], 0, alone, aloneEnv)).value.confirmation, 'Outside hosted runs a refused write can be repeated');
  assert.match((await invoke(['api', 'POST', 'repos/sample/demo/issues', '--raw-field', 'title=refuse 403 json'], 1, plain, hostedWrites)).value.error.reason, new RegExp(vendor));

  // A raw write with thousands of secret fields is sent at once. 0.2.1 needed a minute here, so hosts stopped it before it sent anything.
  const many = Array.from({ length: 4_000 }, (_, index) => ({ token: 'many-value-' + String(index).padStart(6, '0') })), manyBody = join(plain, 'many.json');
  await writeFile(manyBody, JSON.stringify({ title: 'CONTROL ' + many[2_718]!.token + ' END', rows: many }), { mode: 0o600 });
  const beforeMany = written.length, start = performance.now();
  const manyResult = await invoke(['api', 'POST', 'repos/sample/demo/issues', '--input', manyBody], 0, plain, hostedWrites);
  const elapsed = performance.now() - start;
  assert.ok(elapsed < 20_000, `A raw write with ${many.length} secret fields took ${Math.round(elapsed)} ms`);
  assert.equal(written.length, beforeMany + 1);
  assert.match(manyResult.text, /CONTROL \[REDACTED\] END/);
  assert.equal(manyResult.text.includes('many-value-'), false, 'A sent secret value stays hidden');

  // Refusals through the CLI, before anything is sent.
  const everything = { GITEA_AXI_HOST_WRITE_OPERATIONS: 'adminRenameUser,adminEditUser,adminCreateHook' }, writes = { allowWrites: true, operations: ['adminRenameUser', 'adminEditUser', 'adminCreateHook'] };
  const shown = await home({ showSecrets: true, writes }), notShown = await home({ showSecrets: false, writes });
  const admin = 'Administrative API routes are refused', download = 'Text and binary download routes are refused; only JSON metadata reads are available';
  const sentBefore = requests.length;
  const cases: [string[], string, string][] = [
    [['api', 'admin/users'], 'READ_ONLY', admin + '; only metadata reads are available'],
    [['api', 'POST', 'admin/users/sample/rename', '--raw-field', 'new_username=other'], 'READ_ONLY', admin], [['api', 'PATCH', 'admin/users/sample', '--field', 'must_change_password=true'], 'READ_ONLY', admin],
    [['api', 'repos/sample/demo/raw/a.txt'], 'READ_ONLY', download], [['api', 'repos/sample/demo/archive/main.zip'], 'READ_ONLY', download], [['api', 'repos/sample/demo/pulls/1.diff'], 'READ_ONLY', download],
    [['api', 'repos/sample/demo/issues/'], 'READ_ONLY', 'Only classified reads are available'], [['api', 'repos/sample//demo/issues'], 'READ_ONLY', 'Only classified reads are available'],
    [['api', 'POST', 'repos/sample/demo/issues/', '--raw-field', 'title=Raw'], 'READ_ONLY', 'Unclassified API route'],
    [['api', 'PATCH', 'user/settings', '--field', 'must_change_password=true'], 'CONFIG_INVALID', 'Secret fields require protected --input'],
  ];
  for (const [argv, code, reason] of cases) {
    for (const result of await Promise.all([plain, shown].map(directory => invoke(argv, 1, directory, everything)))) assert.deepEqual(result.value.error, { code, operation: 'api', reason }, argv.join(' '));
  }
  // The setting opens admin hooks and the admin runner token, and the write checks still apply.
  const hookBody = join(shown, 'hook.json'), createHook = ['api', 'POST', 'admin/hooks', '--input', hookBody], reads = ['admin/hooks', 'admin/hooks/7', 'admin/runners/registration-token'];
  await writeFile(hookBody, JSON.stringify({ type: 'gitea', config: { url: 'https://hooks.example.test/x', content_type: 'json' } }), { mode: 0o600 });
  for (const directory of [plain, notShown]) {
    for (const path of reads) assert.deepEqual((await invoke(['api', path], 1, directory, everything)).value.error, { code: 'READ_ONLY', operation: 'api', reason: admin + '; only metadata reads are available' }, path);
    assert.deepEqual((await invoke(createHook, 1, directory, everything)).value.error, { code: 'READ_ONLY', operation: 'api', reason: admin });
  }
  assert.equal((await invoke(createHook, 1, shown, { GITEA_AXI_HOST_WRITE_OPERATIONS: 'adminEditUser' })).value.error.reason, 'Write policy must explicitly allow adminCreateHook');
  assert.equal((await invoke(createHook, 1, shown, { ...everything, GITEA_AXI_READ_ONLY: 'true' })).value.error.code, 'READ_ONLY');
  assert.equal(requests.length, sentBefore, 'A refused call sends nothing');
  for (const path of reads) assert.match((await invoke(['api', path], 0, shown)).text, /ADMIN-SECRET-7713/, path + ' with showSecrets: true');
  assert.match((await invoke(createHook, 0, shown, everything)).text, /ADMIN-SECRET-7713/);
  assert.equal(requests.length, sentBefore + reads.length + 1);

  // A next link is checked like a call, so the vendor cannot hand out another spelling of the collection.
  link = `<${origin}${base}/issues?page=2&limit=1>; rel="next"`;
  assert.equal(((await invoke(['api', 'repos/sample/demo/issues'])).value as unknown as { next: string }).next, base + '/issues?page=2&limit=1', 'A normal next link is passed on');
  for (const target of [`${origin}${base}/issues/?page=2`, `${origin}${base}//issues?page=2`, `${origin}/api/v1/admin/users?page=2`, `https://other.example.test${base}/issues?page=2`]) {
    link = `<${target}>; rel="next"`;
    assert.equal((await invoke(['api', 'repos/sample/demo/issues'], 1)).value.error.code, 'UNSAFE_PAGINATION', target);
  }

  // Every route and several spellings, in process. The control count shows that the classifier still allows ordinary routes.
  const load = async (part: string) => await import(pathToFileURL(join(root, 'dist', part + '.js')).href) as unknown;
  const api = await load('api') as { rawPath(input: string, method: string): { path: string } };
  const credentials = await load('credentials') as { showVendorSecrets(setting: boolean | undefined): void };
  const routes = JSON.parse(await readFile(join(root, 'generated/routes.json'), 'utf8')) as { method: string; path: string }[];
  const fill = (path: string) => path.replace(/\{(\w+)\}/g, (_, name: string) => ['index', 'id'].includes(name) ? '7' : name === 'diffType' ? 'diff' : name === 'archive' ? 'main.zip' : 'xyz');
  const allowed = (method: string, path: string) => {
    try { return Boolean(api.rawPath(path, method)); } catch (error) { assert.equal((error as { code?: string }).code, 'READ_ONLY', String(error)); return false; }
  };
  assert.equal(refusedByFormer.length, 60);
  process.env.GITEA_AXI_HOSTED = '1';
  for (const setting of [undefined, false, true]) {
    credentials.showVendorSecrets(setting);
    const refused = new Set((setting ? refusedByFormer.filter(route => !openedBySwitch.includes(route)) : refusedByFormer).map(([method, path]) => method + ' /api/v1/' + path));
    let open = 0;
    for (const { method, path } of routes) {
      const short = fill(path).slice('/api/v1/'.length);
      for (const spelling of ['/api/v1/' + short, short, '/' + short, short + '?limit=1', short.replace(/s/, '%73')]) {
        assert.equal(allowed(method, spelling), !refused.has(method + ' ' + path), `${method} ${spelling}, showSecrets ${setting}`);
        open++;
      }
      for (const spelling of [short + '/', short + '//', short.replace('/', '//'), '/api/v1//' + short].filter(spelling => spelling !== short)) assert.equal(allowed(method, spelling), false, `${method} ${spelling}, showSecrets ${setting}`);
    }
    assert.ok(open > 2_000);
  }
  delete process.env.GITEA_AXI_HOSTED;
  credentials.showVendorSecrets(undefined);
  assert.ok(allowed('GET', 'admin/users') && allowed('GET', 'repos/sample//demo/raw/a.txt'), 'Outside hosted runs nothing changed');
  console.log(JSON.stringify({ task: 'hosted', result: 'passed' }));
} finally {
  server.close();
  await rm(scratch, { recursive: true, force: true });
}
