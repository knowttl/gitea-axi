import { readFileSync } from 'node:fs';
import { Ajv } from 'ajv';
import { CliError } from './error.js';
import { bytesContainSecret, hostedCall, vendorSecretsVisible } from './credentials.js';
import type { Client } from './transport.js';

export type Row = Record<string, unknown>;
const vendor = JSON.parse(readFileSync(new URL('../schemas/vendor.json', import.meta.url), 'utf8'));
type Route = { path: string; method: string; operation: string; effect: string; body?: 'bytes'; paginated: boolean; multiSegmentParameters?: string[]; integerParameters: string[]; schema: object | null; requestSchema: object | null };
const routes: Route[] = JSON.parse(readFileSync(new URL('../generated/routes.json', import.meta.url), 'utf8'));
routes.sort((a, b) => b.path.replace(/\{[^}]+\}/g, '').length - a.path.replace(/\{[^}]+\}/g, '').length);
const required: Record<string, string[]> = {
  Issue: ['id', 'number', 'title', 'state'], PullRequest: ['id', 'number', 'title', 'state', 'head', 'base'],
  Label: ['id', 'name', 'color'], Repository: ['id', 'full_name', 'default_branch'], User: ['id', 'login'],
  Comment: ['id', 'body', 'user'], PullReview: ['id', 'user', 'state', 'body', 'commit_id'],
  CommitStatus: ['id', 'context', 'status'], Milestone: ['id', 'title'],
  PRBranchInfo: ['sha', 'ref'], CombinedStatus: ['sha', 'statuses', 'total_count'],
  Branch: ['name', 'commit'], PayloadCommit: ['id'],
  Release: ['id', 'tag_name', 'target_commitish', 'name', 'body', 'draft', 'prerelease'],
  Tag: ['name', 'commit'], CommitMeta: ['sha'],
  Secret: ['name'], ActionVariable: ['name', 'data'], Attachment: ['id', 'uuid', 'name', 'size'],
  GitTreeResponse: ['tree', 'truncated'], GitEntry: ['path', 'mode', 'type', 'sha'],
  ActionTask: ['id', 'name', 'status'], ActionTaskResponse: ['workflow_runs', 'total_count'],
};
for (const [name, fields] of Object.entries(required)) {
  if (vendor.definitions[name]) vendor.definitions[name].required = fields;
}
// Gitea's Go pointer fields and nil slices serialize as null, which Swagger 2 cannot express.
for (const definition of Object.values(vendor.definitions) as { properties?: Record<string, { $ref?: string; type?: string; format?: string }> }[]) {
  for (const [key, property] of Object.entries(definition.properties ?? {})) {
    if (property.$ref && !['state', 'status'].includes(key) || property.type === 'array' || property.format === 'date-time') {
      definition.properties![key] = { anyOf: [property, { type: 'null' }] } as typeof property;
    }
  }
}
const requestDefinitions = structuredClone(vendor.definitions);
for (const [name, fields] of Object.entries({
  PullRequest: ['merge_commit_sha'],
  ContentsResponse: ['submodule_git_url', 'target', 'content', 'encoding', 'download_url', 'html_url', 'git_url'],
  FileLinksResponse: ['git', 'html'],
})) {
  for (const field of fields) {
    const properties = vendor.definitions[name].properties;
    properties[field] = { anyOf: [properties[field], { type: 'null' }] };
  }
}
const ajv = new Ajv({ strict: false, validateFormats: false });
const validators = new Map<string, ReturnType<typeof ajv.compile>>();

export function object(value: unknown): Row {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new CliError('INVALID_RESPONSE', 'Expected an object from Gitea');
  return value as Row;
}

// These routes return or set another party's secret, so they follow showSecrets.
// Routes for the account's own access tokens stay refused.
const vendorSecretOperations = new Set(['userGetOauth2Application', 'userGetOAuth2Application', 'userCreateOAuth2Application', 'userUpdateOAuth2Application', 'adminListHooks', 'adminCreateHook', 'adminGetHook', 'adminEditHook',
  'orgListHooks', 'orgCreateHook', 'orgGetHook', 'orgEditHook', 'repoListHooks', 'repoCreateHook', 'repoGetHook', 'repoEditHook',
  'userListHooks', 'userCreateHook', 'userGetHook', 'userEditHook', 'adminGetRunnerRegistrationToken', 'orgGetRunnerRegistrationToken',
  'repoGetRunnerRegistrationToken', 'userGetRunnerRegistrationToken', 'repoAddPushMirror']);
// Outside hosted runs these set a credential without returning one, or return public text, so Gitea's permissions decide.
const ordinaryCredentialRoutes = new Map([['adminCreateUser', 'write'], ['adminEditUser', 'write'], ['adminCreatePublicKey', 'write'],
  ['repoMigrate', 'write'], ['updateUserSecret', 'write'], ['deleteUserSecret', 'write'],
  ['getSigningKey', 'read'], ['repoSigningKey', 'read'], ['getVerificationToken', 'read'],
  ['userGetOauth2Application', 'read'], ['userGetOAuth2Application', 'read']]);
export const vendorSecretRouteHint = 'Routes that return or set another party\'s secret, such as hook secrets, runner registration tokens, push mirror passwords and OAuth2 client secrets, ' +
  'need showSecrets: true in the profile, or GITEA_AXI_SHOW_SECRETS=true for an environment profile.';

// 0.1 refused these routes in every run. A hosted run still does, except that showSecrets opens the admin routes for another party's secret.
const hostedRefusal = (route: Route, vendorSecrets: boolean) => route.path.startsWith('/api/v1/admin/') ? vendorSecrets && vendorSecretOperations.has(route.operation) ? undefined : 'admin' :
  route.body && route.effect === 'read' ? 'download' : undefined;
export function effectFor(method: string, path: string, vendorSecrets = vendorSecretsVisible()) {
  const route = classifiedRoute(method, path);
  const closed = route && hostedCall() ? hostedRefusal(route, vendorSecrets) : undefined;
  if (route && closed) return { ...route, effect: closed };
  const ordinary = route?.effect === 'credential' && !hostedCall() ? ordinaryCredentialRoutes.get(route.operation) : undefined;
  if (ordinary) return { ...route!, effect: ordinary };
  return route?.effect === 'credential' && vendorSecrets && vendorSecretOperations.has(route.operation) ?
    { ...route, effect: method === 'GET' ? 'read' : 'write' } : route;
}

export function vendorSecretRoute(input: string, method = 'GET') {
  try {
    const path = rawPath(input, method, true).path.split('?')[0]!;
    return ['admin', 'credential'].includes(effectFor(method, path, false)?.effect ?? '');
  } catch { return false; }
}

function classifiedRoute(method: string, path: string) {
  path = canonicalPath(path);
  return routes.find(route => route.method === method && new RegExp('^' + route.path.split(/(\{[^}]+\})/).map(part => {
    if (/^\{[^}]+\}$/.test(part)) return route.multiSegmentParameters?.includes(part.slice(1, -1)) ? '[^/]+(?:/[^/]+)*' : '[^/]+';
    return part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }).join('') + '$').test(path.split('?')[0]!));
}

export function canonicalPath(path: string): string {
  const pathname = path.split('?')[0]!;
  if (/%(?:2f|5c)/i.test(pathname)) throw new CliError('READ_ONLY', 'Encoded route separators are refused');
  let decoded: string;
  try { decoded = decodeURIComponent(pathname); } catch { throw new CliError('USAGE', 'Malformed API path', 2); }
  // A hosted run matches and sends the path as written, as in 0.1, so other spellings of a route stay unclassified.
  if (!hostedCall()) decoded = decoded.replace(/\/{2,}/g, '/').replace(/(.)\/$/, '$1');
  return decoded.split('/').map(encodeURIComponent).join('/');
}

export function validatePayload(method: string, path: string, payload: unknown) {
  const route = effectFor(method, path);
  if (!route || route.effect !== 'write') throw new CliError('READ_ONLY', 'Only classified business writes may be enabled');
  if (/\/actions\/secrets\//.test(path) && method === 'PUT' &&
      (typeof object(payload).data !== 'string' || Object.keys(object(payload)).some(key => key !== 'data'))) {
    throw new CliError('USAGE', 'Secret input requires only a string data field', 2);
  }
  const segments = canonicalPath(path).split('/');
  for (const [index, segment] of route.path.split('/').entries()) {
    if (route.integerParameters.some(name => segment === '{' + name + '}') && !/^(?:0|-?[1-9]\d*)$/.test(segments[index]!)) {
      throw new CliError('USAGE', 'Integer route parameters require canonical decimal spelling', 2);
    }
  }
  if (route.requestSchema && !ajv.compile({ ...route.requestSchema, definitions: requestDefinitions })(payload)) {
    throw new CliError('USAGE', 'Invalid request fields for ' + route.operation, 2);
  }
  return route;
}

export function routeFor(path: string, vendorSecrets = vendorSecretsVisible()) {
  const route = effectFor('GET', path, vendorSecrets);
  if (route?.effect === 'admin') throw new CliError('READ_ONLY', 'Administrative API routes are refused; only metadata reads are available');
  if (route?.effect === 'download') throw new CliError('READ_ONLY', 'Text and binary download routes are refused; only JSON metadata reads are available');
  if (route?.effect === 'credential') throw new CliError('READ_ONLY', 'Routes that return a credential are refused');
  if (!route || route.effect !== 'read') throw new CliError('READ_ONLY', 'Only classified reads are available');
  return route;
}

export function validate(path: string, value: unknown): unknown {
  const route = routeFor(path);
  if (route.schema) {
    let validator = validators.get(route.path);
    if (!validator) {
      const schema = route.operation === 'repoGetContents' ? { anyOf: [route.schema, { type: 'array', items: route.schema }] } : route.schema;
      validator = ajv.compile({ ...schema, definitions: vendor.definitions });
      validators.set(route.path, validator);
    }
    if (!validator(value)) throw new CliError('INVALID_RESPONSE', route.operation + ' returned invalid fields');
  }
  if (/\/actions\/secrets(?:\?|$)/.test(path) && Array.isArray(value)) {
    return value.map(row => ({ name: object(row).name, ...(object(row).created_at ? { created_at: object(row).created_at } : {}) }));
  }
  return value;
}

export function rawPath(input: string, method = 'GET', vendorSecrets = vendorSecretsVisible()) {
  if (/^[a-z]+:/i.test(input) || input.startsWith('//') || input.includes('#')) throw new CliError('USAGE', 'Use a relative API path without traversal', 2);
  const separator = input.indexOf('?');
  const pathname = canonicalPath(separator < 0 ? input : input.slice(0, separator));
  const query = separator < 0 ? '' : input.slice(separator + 1);
  const decoded = decodeURIComponent(pathname);
  if (/[\\#\s%]/.test(decoded) || decoded.split('/').some(part => part === '.' || part === '..')) throw new CliError('USAGE', 'Use a relative API path without traversal', 2);
  for (const key of new URLSearchParams(query).keys()) {
    if (/token|secret|password|authorization|api.?key/i.test(key)) throw new CliError('USAGE', 'Secret query fields are refused', 2);
  }
  const path = pathname === '/swagger.v1.json' ? pathname : pathname?.startsWith('/api/v1/') ? pathname : '/api/v1/' + pathname?.replace(/^\//, '');
  const requestPath = path + (query ? '?' + query : '');
  if (method === 'GET') {
    const route = path === '/swagger.v1.json' ? undefined : routeFor(path, vendorSecrets);
    return { path: requestPath, sensitive: false, ...(route?.body ? { body: route.body } : {}) };
  }
  const route = effectFor(method, path, vendorSecrets);
  if (route?.effect === 'admin') throw new CliError('READ_ONLY', 'Administrative API routes are refused');
  if (route?.effect === 'credential') throw new CliError('READ_ONLY', 'Routes that create or return a credential are refused');
  if (route?.effect !== 'write') throw new CliError('READ_ONLY', 'Unclassified API route');
  return { path: requestPath, operation: route.operation, sensitive: ['updateRepoSecret', 'deleteRepoSecret', 'updateOrgSecret', 'deleteOrgSecret', 'updateUserSecret', 'deleteUserSecret'].includes(route.operation) };
}

export async function read(client: Client, path: string, signal?: AbortSignal): Promise<unknown> {
  routeFor(path.split('?')[0]!);
  const value = await client.get(path, signal);
  return validate(path.split('?')[0]!, value);
}

export async function resolveCommit(client: Client, base: string, ref: string): Promise<Row> {
  const rows = await read(client, base + '/commits?sha=' + encodeURIComponent(ref) + '&limit=1');
  if (!Array.isArray(rows) || rows.length !== 1) throw new CliError('NOT_FOUND_OR_HIDDEN', 'The selected commit ref is missing or hidden');
  const row = object(rows[0]);
  if (typeof row.sha !== 'string' || !/^[a-f0-9]{40}$/.test(row.sha)) throw new CliError('INVALID_RESPONSE', 'Expected an immutable commit identity');
  return row;
}

export interface Page { items: Row[]; total: number | null; next: string | null; truncated: boolean }

function nextPage(headers: Headers, path: string, origin: string): string | null {
  const target = headers.get('link')?.split(',').find(part => /rel="?next"?/.test(part))?.match(/<([^>]+)>/)?.[1];
  if (!target) return null;
  const url = new URL(target, new URL(path, origin));
  if (url.origin !== origin || url.pathname !== new URL(path, origin).pathname || url.username || url.password || url.hash) {
    throw new CliError('UNSAFE_PAGINATION', 'Pagination must stay on the selected origin and collection');
  }
  return rawPath(url.pathname + url.search).path;
}

export async function rawRead(client: Client, path: string, body?: 'bytes') {
  if (body) {
    const bytes = (await client.request(path, 'bytes')).data as Buffer;
    const text = new TextDecoder('utf-8', { fatal: true });
    try { return { data: text.decode(bytes), encoding: 'utf8', bytes: bytes.byteLength }; }
    catch {
      if (bytesContainSecret(bytes)) throw new CliError('SECRET_IN_RESPONSE', 'The binary response contains a configured credential, so it is withheld. Download it outside gitea-axi');
      return { data: bytes.toString('base64'), encoding: 'base64', bytes: bytes.byteLength };
    }
  }
  const response = await client.request(path);
  const data = path === '/swagger.v1.json' ? response.data : validate(new URL(path, client.origin).pathname, response.data);
  const count = response.headers.get('x-total-count');
  return { data, total: count && /^\d+$/.test(count) ? Number(count) : null, next: nextPage(response.headers, path, client.origin), truncated: false };
}

export async function collect(client: Client, path: string, envelope?: string, signal?: AbortSignal): Promise<Page> {
  const paginated = routeFor(path).paginated;
  let next: string | null = paginated ? path + (path.includes('?') ? '&' : '?') + 'limit=50&page=1' : path;
  const seenPages = new Set<string>();
  const items = new Map<string, Row>();
  let total: number | null = null;
  while (next && seenPages.size < 20 && items.size < 1000 && Date.now() < client.deadline) {
    if (seenPages.has(next)) throw new CliError('INVALID_RESPONSE', 'Gitea repeated a pagination URL');
    seenPages.add(next);
    const response = await client.request(next, false, undefined, signal);
    const data = validate(new URL(next, client.origin).pathname, response.data);
    const rows = envelope ? object(data)[envelope] : data;
    if (!Array.isArray(rows)) throw new CliError('INVALID_RESPONSE', 'Expected a Gitea list' + (envelope ? ' envelope ' + envelope : ''));
    for (const value of rows) {
      const row = object(value);
      const id = /\/(?:tags|actions\/(?:secrets|variables))$/.test(path.split('?')[0]!) ? row.name : row.id ?? row.number ?? row.sha ?? row.ref ?? row.sub_url ?? row.filename ?? (row.user && row.content ? String(object(row.user).id) + ':' + row.content : undefined);
      if (typeof id !== 'number' && typeof id !== 'string') throw new CliError('INVALID_RESPONSE', 'List record has no identity');
      items.set(String(id), row);
    }
    const count = response.headers.get('x-total-count');
    if (count && /^\d+$/.test(count)) total = Number(count);
    if (envelope && typeof object(data).total_count === 'number') total = object(data).total_count as number;
    const link = response.headers.get('link');
    next = nextPage(response.headers, path, client.origin);
    if (paginated && !next && !link && rows.length >= 50) {
      const url = new URL([...seenPages].at(-1)!, client.origin);
      url.searchParams.set('page', String(Number(url.searchParams.get('page')) + 1));
      next = url.pathname + url.search;
    }
  }
  return { items: [...items.values()].slice(0, 1000), total: total ?? (!paginated && !next ? items.size : null), next, truncated: next !== null || items.size > 1000 };
}
