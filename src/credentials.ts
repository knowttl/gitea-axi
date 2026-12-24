import { readFileSync, existsSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { Ajv } from 'ajv';
import { CliError } from './error.js';
import { readPrivateFile } from './private-file.js';

interface Profile {
  origin: string;
  tokenOrigin: string;
  token: { env: string } | { file: string };
  allowInsecureHttp?: boolean;
  writes?: WriteSetting;
  showSecrets?: boolean;
}
const schema = JSON.parse(readFileSync(new URL('../axi-credential.schema.json', import.meta.url), 'utf8'));
const validate = new Ajv({ strict: false, allErrors: true }).compile<Profile>(schema);
function validateProfile(profile: unknown): asserts profile is Profile {
  if (validate(profile)) return;
  const value = profile && typeof profile === 'object' ? profile : undefined;
  const token = value && 'token' in value ? value.token : undefined;
  const branch = token && typeof token === 'object' ? 'env' in token ? '0' : 'file' in token ? '1' : undefined : undefined;
  const http = value && 'origin' in value && typeof value.origin === 'string' && value.origin.startsWith('http:');
  const errors = (validate.errors ?? []).filter(error => {
    const alternative = error.schemaPath.match(/^#\/properties\/token\/oneOf\/(\d+)\//)?.[1];
    return (!alternative || alternative === branch) && (!error.schemaPath.startsWith('#/then/') || http) && error.keyword !== 'if' && error.keyword !== 'oneOf';
  });
  const priority: Record<string, number> = { required: 0, additionalProperties: 1 };
  const error = errors.find(error => error.schemaPath === '#/required') ?? errors.sort((a, b) => (priority[a.keyword] ?? 2) - (priority[b.keyword] ?? 2) || b.instancePath.split('/').length - a.instancePath.split('/').length)[0] ?? validate.errors?.find(error => error.keyword === 'oneOf');
  const property = error?.keyword === 'required' ? error.params.missingProperty : error?.keyword === 'additionalProperties' ? error.params.additionalProperty : undefined;
  const field = [...(error?.instancePath.split('/').slice(1) ?? []), ...(property ? [String(property)] : [])].join('.');
  if (field === 'allowInsecureHttp' && error?.schemaPath.startsWith('#/then/')) throw new CliError('CONFIG_INVALID', 'HTTP requires allowInsecureHttp: true on the selected profile');
  const correction = error?.keyword === 'additionalProperties' ? 'remove this unknown field' :
    field === 'token.file' ? 'set an absolute local file path' :
    field === 'token.env' ? 'set a valid environment variable name' :
    field === 'token' ? 'set exactly one of env (an environment variable name) or file (an absolute local path)' :
    field === 'allowInsecureHttp' ? 'set true or false' :
    error?.keyword === 'required' ? 'set this required field' : 'use a value matching the credential profile schema';
  throw new CliError('CONFIG_INVALID', 'Invalid profile field: ' + (field || 'profile') + '; ' + correction);
}
// Hosted runners set any of these, and local effects (workspaces, agent configuration) are standalone only.
export const hostedCall = () => process.env.GITEA_AXI_HOSTED === '1' || process.env.GITEA_AXI_PROFILE === 'artium' ||
  process.env.GITEA_AXI_CREDENTIAL_REVISION !== undefined || process.env.GITEA_AXI_HOST_WRITE_OPERATIONS !== undefined;
const secrets = new Set<string>();
const forms = new Set<string>();
// The forms 0.1 looked for, in its order. New forms stay out, because hiding one earlier can keep a 0.1 pattern from matching.
const formerForms = new Set<string>();
// Longest first, with one pattern that finds any of them. Built at the first search after a change, because one request can register thousands of values.
let search: { forms: string[]; anyForm: RegExp | undefined } | undefined;
let formPasses = 0;
export const replacementPasses = () => formPasses;
export const minimumScannedSecretLength = 8;
// encodeURIComponent leaves ! ' ( ) * alone, and RFC 3986 strict encoders escape them too.
const urlForms = (value: string) => {
  const encoded = encodeURIComponent(value);
  return [encoded, encoded.replace(/[!'()*]/g, character => '%' + character.charCodeAt(0).toString(16).toUpperCase())];
};
export function registerSecret(value: string, former = true) {
  if (!value) return;
  secrets.add(value);
  const json = JSON.stringify(value).slice(1, -1);
  const added = [value, json, value.replaceAll('/', '\\/'), json.replaceAll('/', '\\/')], plain = [value, json];
  try { added.push(...urlForms(value)); plain.push(encodeURIComponent(value)); } catch { /* A lone surrogate has no URL form. */ }
  if (former) for (const form of plain) formerForms.add(form);
  if (value.length >= minimumScannedSecretLength) added.push(...base64Cores(Buffer.from(value)));
  for (const form of added) if (form) forms.add(form);
  search = undefined;
}

function formSearch() {
  if (search) return search;
  const sorted = [...forms].sort((a, b) => b.length - a.length);
  return search = { forms: sorted, anyForm: sorted.length ? new RegExp(sorted.map(formSource).join('|')) : undefined };
}

export type WriteSetting = { allowWrites: boolean; operations?: string[] };
// Absent allows every write, allowWrites: false refuses every write, and a list allows only its exact operations.
export function profileAllows(writes: WriteSetting | undefined, operation: string): boolean {
  // A hosted run keeps a partial setting closed, so only a missing setting or an exact list lets a hosted write through.
  return !writes || (writes.allowWrites && (writes.operations === undefined ? !hostedCall() : writes.operations.includes(operation)));
}

// The caller's own secret input stays hidden when Gitea echoes it, whatever the switch says. 0.1 did not look for it.
export function registerInputSecrets(value: unknown): void {
  if (Array.isArray(value)) value.forEach(registerInputSecrets);
  else if (value && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) {
      if (typeof item === 'string' && /secret|token|password|authorization|api.?key/i.test(key)) registerSecret(item, false);
      else registerInputSecrets(item);
    }
  }
}

export const secretHint = 'Set showSecrets: true in the profile, or GITEA_AXI_SHOW_SECRETS=true for an environment profile, to show vendor secrets.';
let vendorSecretsShown = false;
let vendorSecretsSet = false;
let hiddenVendorSecret = false;
// One command runs per process, so the selected profile decides for the whole output.
export function showVendorSecrets(shown: boolean | undefined) { vendorSecretsShown = shown === true; vendorSecretsSet = shown !== undefined; }
// A hosted run without the setting prints exactly what earlier releases printed.
export const vendorSecretsUnset = () => !vendorSecretsSet && hostedCall();
let previewing = false;
// A write preview holds the caller's own request and current state, so it hides secrets with the switch on too.
export function previewHidesSecrets() { previewing = true; }
export const vendorSecretsVisible = () => vendorSecretsShown;
const controls = new Set<string>();
export function controlText(value: string) {
  controls.add(value);
  return value;
}

function base64Cores(form: Buffer): string[] {
  return [0, 1, 2].flatMap(offset => {
    const encoded = Buffer.concat([Buffer.alloc(offset), form]).toString('base64');
    const core = encoded.slice(Math.ceil(offset * 8 / 6), Math.floor((offset + form.length) * 8 / 6));
    return [core, core.replaceAll('+', '-').replaceAll('/', '_'), encodeURIComponent(core), core.replaceAll('/', '\\/')];
  });
}

// A form's percent escapes match with their hex digits in any case and every other character exactly.
// The search starts at the longest part without such digits, so the text is never rewritten to match.
type Form = { text: string; anyCase: Set<number>; anchor: string; offset: number };
const compiled = new Map<string, Form>();
function anyCasePositions(text: string) {
  const anyCase = new Set<number>();
  for (const { index } of text.matchAll(/%[0-9a-f]{2}/gi)) {
    for (const at of [index + 1, index + 2]) if (/[a-f]/i.test(text[at]!)) anyCase.add(at);
  }
  return anyCase;
}

// One pattern finds every registered form, so a string without one skips the per-form replacement.
// It looks only at the start of each form, so a long registered input keeps the pattern small.
const searchedFormPrefix = 64;
function formSource(text: string) {
  const anyCase = anyCasePositions(text);
  return text.slice(0, searchedFormPrefix).split('').map((character, index) => anyCase.has(index) ? '[' + character.toLowerCase() + character.toUpperCase() + ']' : character.replace(/[.*+?^${}()|[\]\\/-]/, '\\$&')).join('');
}

function compileForm(text: string): Form {
  const known = compiled.get(text);
  if (known) return known;
  const anyCase = anyCasePositions(text);
  let offset = 0, length = 0;
  for (let start = 0, at = 0; at <= text.length; at++) {
    if (at < text.length && !anyCase.has(at)) continue;
    if (at - start > length) { offset = start; length = at - start; }
    start = at + 1;
  }
  const form = { text, anyCase, anchor: text.slice(offset, offset + length), offset };
  compiled.set(text, form);
  return form;
}

function formAt(text: string, at: number, form: Form): boolean {
  if (at < 0 || at + form.text.length > text.length) return false;
  for (let index = 0; index < form.text.length; index++) {
    const found = text[at + index]!, wanted = form.text[index]!;
    if (found !== wanted && !(form.anyCase.has(index) && found.toLowerCase() === wanted.toLowerCase())) return false;
  }
  return true;
}

function indexOfForm(text: string, form: Form, from: number): number {
  for (let at = text.indexOf(form.anchor, from + form.offset); at !== -1; at = text.indexOf(form.anchor, at + 1)) {
    if (formAt(text, at - form.offset, form)) return at - form.offset;
  }
  return -1;
}

type Add = (start: number, end: number) => void;
type Rule = (text: string, add: Add) => void;

// Reports every place of one form. With step 1 also where it overlaps itself.
function findForm(text: string, form: string, add: Add, step = form.length, exact = false): void {
  const wanted = !exact && form.includes('%') ? compileForm(form) : undefined;
  const next = (from: number) => wanted ? indexOfForm(text, wanted, from) : text.indexOf(form, from);
  for (let at = next(0); at !== -1; at = next(at + step)) add(at, at + form.length);
}

// Replaces each range once. Ranges that overlap become one, and only the first `maximum` characters of the text are used.
function replaceRanges(text: string, ranges: [number, number][], replace: (length: number) => string, maximum = text.length): string {
  let result = '', last = 0, from = -1, to = -1;
  const flush = () => { if (from !== -1) { result += text.slice(last, from) + replace(to - from); last = to; } };
  for (const [start, end] of ranges.sort((a, b) => a[0] - b[0])) {
    if (start >= maximum) break;
    if (from !== -1 && (start < to || start === from || start === end && start === to)) { to = Math.max(to, end); continue; }
    flush();
    [from, to] = [start, end];
  }
  flush();
  return result + text.slice(last, Math.max(last, maximum));
}

// Runs rules in turn. Each one sees what the earlier ones hid as blanks of the same length, so every place it finds is a
// place in the original text. No rule matches a blank as a letter, space or delimiter, as none did for [REDACTED].
const blank = '\uE000';
function findInOrder(text: string, rules: Rule[], add: Add): void {
  for (const rule of rules) {
    const hits: [number, number][] = [];
    rule(text, (start, end) => { hits.push([start, end]); add(start, end); });
    if (hits.length) text = replaceRanges(text, hits, length => blank.repeat(length));
  }
}

function utf16be(form: string) {
  const bytes = Buffer.from(form, 'utf16le');
  for (let index = 0; index < bytes.length; index += 2) [bytes[index], bytes[index + 1]] = [bytes[index + 1]!, bytes[index]!];
  return bytes;
}

export function bytesContainSecret(bytes: Buffer): boolean {
  const text = bytes.toString('latin1');
  const lower = text.toLowerCase();
  return [...secrets].filter(secret => secret.length >= minimumScannedSecretLength).some(secret =>
    [secret, JSON.stringify(secret).slice(1, -1), secret.replaceAll('/', '\\/'), JSON.stringify(secret).slice(1, -1).replaceAll('/', '\\/'), ...urlForms(secret)].some(form => {
      const utf8 = Buffer.from(form);
      return [utf8, Buffer.from(form, 'utf16le'), utf16be(form)].some(encoded => bytes.includes(encoded)) || indexOfForm(text, compileForm(form), 0) !== -1
        || lower.includes(utf8.toString('hex')) || base64Cores(utf8).some(core => text.includes(core));
    }));
}

const credentialKey = /^(?:access_token|refresh_token|authorization|authorization_header|private_key)$/i;
const vendorSecretKey = /^(?:token|password|secret|client_secret)$/i;
// A hosted run without the setting hides exactly the names earlier releases hid.
const unsetVendorSecretKey = /^(?:token|password|secret)$/i;

// Each scan moves forward only, so redaction stays linear on hostile text.
export function redactPrivateKeys(text: string, replace: (match: string, at: number) => string = () => '[REDACTED]'): string {
  const begin = '-----BEGIN ', label = /[^-]*PRIVATE KEY-----/y, end = /-----END [^-]*PRIVATE KEY-----/g;
  let result = '', last = 0;
  for (let start = text.indexOf(begin); start >= 0; start = text.indexOf(begin, Math.max(last, start + 1))) {
    label.lastIndex = start + begin.length;
    if (!label.test(text)) continue;
    end.lastIndex = label.lastIndex;
    const close = end.exec(text);
    if (!close) break;
    result += text.slice(last, start) + replace(text.slice(start, end.lastIndex), start);
    last = end.lastIndex;
  }
  return result + text.slice(last);
}

export function redactJwts(text: string, replace: (match: string, at: number) => string = () => '[REDACTED]'): string {
  return text.replace(/\beyJ[A-Za-z0-9_-]+(\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)?\b/g, (run, rest: string | undefined, at: number) => rest === undefined ? run : replace(run, at));
}

// Hides what a pattern matches after its first group.
const after = (pattern: RegExp): Rule => (text, add) => {
  for (const { 0: match, 1: prefix, index } of text.matchAll(pattern)) add(index + prefix!.length, index + match.length);
};
const whole = (find: typeof redactJwts): Rule => (text, add) => { find(text, (match, at) => { add(at, at + match.length); return match; }); };
const parameterRule = after(/([?&](?:token|access_token|api_key|sig)=)[^&#\s]*/gi), userinfoRule = after(/(https?:\/\/)[^/\s@]+(?=@)/gi),
  accountKeyRule = after(/(AccountKey=)[^;\s]+/gi), jwtRule = whole(redactJwts), privateKeyRule = whole(redactPrivateKeys);
const sshRule = after(/\b((?:ssh|git(?:\+ssh)?):\/\/)[^/\s@:]*:[^/\s@]*(?=@)/gi);
// The patterns of 0.1 in its order. A hosted run keeps hiding at least what they hid, so they do not change.
const formerPatterns = [parameterRule, userinfoRule, jwtRule, privateKeyRule, accountKeyRule];

// Everything is found in the original text and replaced once, so hiding one part never uncovers another.
// The rules also run in turn, because a known secret next to a JWT can keep the pattern from matching. A hosted run
// without the setting adds the 0.1 rules, with the forms 0.1 knew.
function redactText(value: string, maximum = value.length): string {
  // Callers register only generated control text, never payloads or upstream response text.
  const preserved = [...controls].filter(text => value.includes(text)).sort((a, b) => b.length - a.length);
  const ranges: [number, number][] = [];
  let offset = 0;
  const add: Add = (start, end) => { ranges.push([offset + start, offset + end]); };
  const parts = preserved.length ? value.split(new RegExp('(' + preserved.map(text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')')) : [value];
  for (const part of parts) {
    if (!controls.has(part)) findSecrets(part, add);
    offset += part.length;
  }
  return replaceRanges(value, ranges, () => '[REDACTED]', maximum);
}

function findSecrets(text: string, report: Add): void {
  const patterns = [parameterRule, userinfoRule, ...(hostedCall() ? [] : [sshRule]), accountKeyRule, jwtRule, privateKeyRule];
  const { forms, anyForm } = formSearch();
  const known = anyForm?.test(text) ?? false;
  let found = false;
  const add: Add = (start, end) => { found = true; report(start, end); };
  if (known) {
    formPasses++;
    for (const form of forms) findForm(text, form, add, 1);
  }
  for (const rule of patterns) rule(text, add);
  // Rules in turn find something only where one of them matches the original text.
  if (!found) return;
  const finders = (list: Iterable<string>, exact = false): Rule[] => known ? [...list].map(form => (rest, hit) => findForm(rest, form, hit, form.length, exact)) : [];
  findInOrder(text, [...finders(forms), ...patterns], add);
  if (vendorSecretsUnset()) findInOrder(text, [...finders(formerForms, true), ...formerPatterns], add);
}

// Every cut of output text goes through here: at most maximum characters, never inside a [REDACTED] mark.
export function cutHidden(hidden: string, maximum: number): string {
  if (hidden.length <= maximum) return hidden;
  const mark = hidden.lastIndexOf('[REDACTED]', maximum - 1);
  return hidden.slice(0, mark !== -1 && mark + '[REDACTED]'.length > maximum ? mark : maximum);
}
// Hides first, then cuts, and never shows text past the first maximum characters of the original.
export const boundedText = (value: string, maximum: number) => cutHidden(redactText(value, maximum), maximum);

function redactValue(value: unknown, hide: boolean): unknown {
  if (Array.isArray(value)) return value.map(item => redactValue(item, hide));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => {
    if (credentialKey.test(key)) return [key, '[REDACTED]'];
    if ((vendorSecretsUnset() ? unsetVendorSecretKey : vendorSecretKey).test(key) && hide) {
      if (item !== null && item !== undefined && item !== '' && item !== '[REDACTED]' && !(typeof item === 'string' && secrets.has(item))) hiddenVendorSecret = true;
      return [key, '[REDACTED]'];
    }
    return [key, redactValue(item, hide)];
  }));
  return typeof value === 'string' ? redactText(value) : value;
}

// The stored token and registered input stay redacted by value, also when vendor secrets are shown.
export function redact(value: unknown): unknown {
  hiddenVendorSecret = false;
  return redactValue(value, previewing || !vendorSecretsShown);
}

export const vendorSecretNotice = () => hiddenVendorSecret && !previewing && !vendorSecretsUnset();

export function configPath(explicit?: string): string {
  const base = process.platform === 'win32' ? process.env.APPDATA : process.env.XDG_CONFIG_HOME;
  return explicit ?? process.env.GITEA_AXI_CONFIG ?? join(base && isAbsolute(base) ? base : join(homedir(), '.config'), 'gitea-axi', 'config.json');
}

export async function profileList(explicit?: string) {
  const path = configPath(explicit);
  if (!existsSync(path)) return { path, profiles: [] };
  const config = await readConfig(path);
  return { path, profiles: Object.keys(config.profiles).map(name => ({ name, default: name === config.defaultProfile })) };
}

async function readConfig(path: string) {
  let config: { version?: unknown; defaultProfile?: string; profiles: Record<string, unknown> };
  try { config = JSON.parse(await readPrivateFile(path)); }
  catch (error) {
    if (error instanceof CliError) throw error;
    throw new CliError('CONFIG_INVALID', 'Invalid profile configuration');
  }
  if (!config || config.version !== 1 || !config.profiles || Array.isArray(config.profiles) || typeof config.profiles !== 'object' ||
      Object.keys(config).some(key => !['version', 'profiles', 'defaultProfile'].includes(key)) ||
      Object.keys(config.profiles).some(name => !/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(name))) {
    throw new CliError('CONFIG_INVALID', 'Invalid profile configuration');
  }
  return config;
}

export function canonicalOrigin(value: string): string {
  try {
    const url = new URL(value);
    if (!/^https?:\/\/[^\s\\/?#@]+\/?$/i.test(value) || !url.hostname || url.username || url.password) throw new Error();
    return url.origin;
  } catch {
    throw new CliError('CONFIG_INVALID', 'origin must contain only HTTP or HTTPS scheme, host and port');
  }
}

type ProfileOptions = { config?: string; profile?: string; hostname?: string };
type Selection = { anonymous: string } | { profile: Profile; profileName: string; revision: string; hostname?: string; matchesHost: (origin: string) => boolean };

// Reads no token, so a hosted run can decide early whether the switch is explicitly on.
export async function secretsExplicitlyShown(options: ProfileOptions): Promise<boolean> {
  try {
    const selected = await selection(undefined, false, options);
    return 'profile' in selected && selected.profile.showSecrets === true;
  } catch { return false; }
}

async function selection(override: string | undefined, allowHttp: boolean, options: ProfileOptions): Promise<Selection> {
  const path = configPath(options.config);
  const selected = options.profile ?? process.env.GITEA_AXI_PROFILE;
  const hostname = options.hostname ?? (selected === 'artium' ? undefined : process.env.GH_HOST);
  if (hostname === '') throw new CliError('USAGE', '--hostname/GH_HOST requires a nonempty host', 2);
  const matchesHost = (origin: string) => {
    const url = new URL(canonicalOrigin(origin));
    if (!hostname || /[\s\\/?#@]/.test(hostname)) throw new CliError('USAGE', '--hostname/GH_HOST requires a host with optional port', 2);
    let host: URL;
    try { host = new URL(url.protocol + '//' + hostname); }
    catch { throw new CliError('USAGE', '--hostname/GH_HOST requires a host with optional port', 2); }
    return url.host === host.host;
  };
  const fields = ['ORIGIN', 'TOKEN_ORIGIN', 'TOKEN', 'ALLOW_INSECURE_HTTP'] as const;
  const hasEnv = fields.some(field => process.env['GITEA_AXI_' + field] !== undefined);
  let profile: unknown;
  let profileName = 'environment';
  let revision = 'environment';
  if (!selected && hasEnv) {
    const missing = ['ORIGIN', 'TOKEN_ORIGIN', 'TOKEN'].filter(field => !process.env['GITEA_AXI_' + field]);
    if (missing.length) throw new CliError('CONFIG_INVALID', 'Set missing environment variables: ' + missing.map(field => 'GITEA_AXI_' + field).join(', '));
    let token: unknown;
    try { token = JSON.parse(process.env.GITEA_AXI_TOKEN ?? 'null'); } catch { /* Schema reports only the field name. */ }
    const http = process.env.GITEA_AXI_ALLOW_INSECURE_HTTP;
    if (http !== undefined && http !== 'true' && http !== 'false') throw new CliError('CONFIG_INVALID', 'allowInsecureHttp must be true or false');
    const show = process.env.GITEA_AXI_SHOW_SECRETS || undefined;
    if (show !== undefined && show !== 'true' && show !== 'false') throw new CliError('CONFIG_INVALID', 'GITEA_AXI_SHOW_SECRETS must be true or false');
    profile = { origin: process.env.GITEA_AXI_ORIGIN, tokenOrigin: process.env.GITEA_AXI_TOKEN_ORIGIN, token,
      allowInsecureHttp: http === 'true', ...(show === undefined ? {} : { showSecrets: show === 'true' }) };
  } else if (existsSync(path)) {
    const config = await readConfig(path);
    const names = Object.keys(config.profiles).filter(name => {
      if (!hostname) return true;
      const profile = config.profiles[name];
      validateProfile(profile);
      return matchesHost(profile.origin);
    });
    if (hostname && !selected && !names.length) throw new CliError('PROFILE_NOT_FOUND', 'No configured profile matches --hostname/GH_HOST');
    const name = selected ?? (hostname ? names.length === 1 ? names[0] : undefined : config.defaultProfile ?? (names.length === 1 ? names[0] : undefined));
    if (!name) throw new CliError(names.length ? 'PROFILE_AMBIGUOUS' : 'PROFILE_REQUIRED', 'Select a profile');
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(name) || !Object.hasOwn(config.profiles, name)) throw new CliError('PROFILE_NOT_FOUND', 'Selected profile was not found');
    profile = config.profiles[name];
    profileName = name;
    revision = process.env.GITEA_AXI_CREDENTIAL_REVISION ?? String((await stat(path, { bigint: true })).mtimeNs);
  } else if (selected || options.config || process.env.GITEA_AXI_CONFIG) {
    throw new CliError('PROFILE_NOT_FOUND', 'Selected profile configuration was not found');
  } else if (hostname) {
    throw new CliError('PROFILE_NOT_FOUND', '--hostname/GH_HOST requires a matching configured profile');
  } else if (override) {
    const origin = canonicalOrigin(override);
    if (origin.startsWith('http:') && !allowHttp) throw new CliError('USAGE', 'HTTP requires --allow-insecure-http for the explicit --origin', 2);
    return { anonymous: origin };
  } else {
    throw new CliError('AUTH_REQUIRED', 'Select a configured profile or an explicit anonymous --origin');
  }
  validateProfile(profile);
  return { profile, profileName, revision, ...(hostname ? { hostname } : {}), matchesHost };
}

export async function credentials(override: string | undefined, allowHttp: boolean, options: ProfileOptions = {}): Promise<{ origin: string; token?: string; profile?: string; source?: string; revision?: string; writes?: Profile['writes']; showSecrets?: boolean }> {
  const selected = await selection(override, allowHttp, options);
  if ('anonymous' in selected) return { origin: selected.anonymous };
  const { profile, profileName, hostname, matchesHost } = selected;
  let { revision } = selected;
  const origin = canonicalOrigin(profile.origin);
  if (hostname && !matchesHost(origin)) throw new CliError('AUTH_BINDING_MISMATCH', 'Selected profile does not match --hostname/GH_HOST');
  if (origin !== canonicalOrigin(profile.tokenOrigin) || (override && canonicalOrigin(override) !== origin)) {
    throw new CliError('AUTH_BINDING_MISMATCH', 'origin must match tokenOrigin before resolving token');
  }
  if (origin.startsWith('http:') && !profile.allowInsecureHttp) throw new CliError('CONFIG_INVALID', 'HTTP requires allowInsecureHttp on the selected profile');
  let token: string;
  if ('env' in profile.token) token = process.env[profile.token.env] ?? '';
  else {
    if (!isAbsolute(profile.token.file) || /^\\\\/.test(profile.token.file)) throw new CliError('CONFIG_INVALID', 'token file must be an absolute local path');
    token = (await readPrivateFile(profile.token.file, true)).replace(/^\uFEFF/, '').trimEnd();
    revision += ':' + String((await stat(profile.token.file, { bigint: true })).mtimeNs);
  }
  if (!token) throw new CliError('AUTH_REQUIRED', 'token reference is empty');
  registerSecret(token);
  showVendorSecrets(profile.showSecrets);
  if (/[\r\n]/.test(token)) throw new CliError('CONFIG_INVALID', 'token must be a single line');
  return { origin, token, profile: profileName, revision, source: 'env' in profile.token ? 'env:' + profile.token.env : 'file:' + profile.token.file,
    ...(profile.writes ? { writes: profile.writes } : {}), ...(profile.showSecrets === undefined ? {} : { showSecrets: profile.showSecrets }) };
}
