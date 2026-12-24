import './deny-network.ts';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { hide015, hide020 } from './former-hiding.ts';

// A seeded sample of vendor texts. No text may show something that 0.1.5 hid in a hosted run without the
// showSecrets setting, or that 0.2.0 hid in any run. Copies of both rule sets are frozen in scripts/former-hiding.ts.
const root = fileURLToPath(new URL('../', import.meta.url));
interface Credentials {
  registerSecret(value: string): void; registerInputSecrets(value: unknown): void; showVendorSecrets(shown: boolean | undefined): void;
  boundedText(value: string, maximum: number): string;
}
const token = "tokEN9/zR+7mW2xB!'(Lp8vN3", input = "mW2xB!'(Lp8vN3qY5tU1", caller = ['-----BEGIN', 'caller-Input-77'];
const load = async (part: string) => await import(pathToFileURL(join(root, 'dist', part + '.js')).href) as unknown;
const credentials = await load('credentials') as Credentials;
const output = await load('output') as { render(value: unknown, json: boolean): string; diffOutput(text: string, full: boolean, json: boolean): unknown };
const { Client } = await load('transport') as { Client: new (origin: string, token: string) => { request(path: string): Promise<unknown> } };
credentials.registerSecret(token);
credentials.registerSecret(input);
credentials.registerInputSecrets({ password: caller[0], nested: [{ token: caller[1] }] });

let state = Number(process.argv[2] ?? 20261224), serial = 0;
const random = (below: number) => { state = Math.imul(state ^ state >>> 15, 0x2c1b3c6d) + 0x9e3779b9 | 0; return ((state ^ state >>> 13) >>> 0) % below; };
const pick = <T>(list: readonly T[]) => list[random(list.length)]!;
// Every word is unique, so its presence in the output says whether it was hidden.
const word = () => 'W' + (serial++).toString(36).padStart(5, '0') + 'q';
const url64 = (text: string) => Buffer.from(text).toString('base64url');
const secret = () => {
  const value = pick([token, input, ...caller]);
  return pick([value, encodeURIComponent(value), encodeURIComponent(value).toLowerCase(), JSON.stringify(value).slice(1, -1), value.replaceAll('/', '\\/'), Buffer.from(value).toString('base64'),
    url64(word().slice(random(3)) + value + word()), encodeURIComponent(Buffer.from('me:' + value).toString('base64'))]);
};
const jwt = () => ['eyJ' + word() + (random(3) ? '' : url64(secret())), pick([word(), url64(word().slice(random(3)) + secret()), 'eyJ' + word(), '--']), pick([word(), url64(secret()), word() + '-', secret()])].join('.');
const key = () => pick(['PRIVATE KEY', 'RSA PRIVATE KEY', 'CERTIFICATE', 'RSA\nPRIVATE KEY']);
const pem = () => { const label = key(); return `-----BEGIN ${label}-----${pick(['\n', ' ', '\\n'])}${word()}${random(3) ? '' : secret()}\n${word()}==${random(5) ? `\n-----END ${label}-----` : ''}`; };
const atoms: ((depth: number) => string)[] = [word, secret, secret, jwt, jwt, pem, pem,
  depth => pick(['AccountKey=', 'accountkey=']) + nested(depth),
  depth => pick(['?', '&', '']) + pick(['sig', 'token', 'api_key', 'access_token', 'SIG']) + '=' + nested(depth) + pick(['', '&a=' + word(), '#' + word()]),
  depth => pick(['https://', 'http://', 'ssh://', 'git+ssh://']) + pick(['', word() + ':']) + nested(depth) + '@host.example.test/' + word(),
  depth => pick(['Bearer ', 'Authorization: Basic ', 'password=', '"client_secret":"']) + nested(depth),
  () => pick(['eyJ', '-----BEGIN ', '-----END PRIVATE KEY-----', 'AccountKey=', '?sig=', '[REDACTED]', '-----'])];
const nested = (depth: number): string => depth > 0 ? pick(atoms)(depth - 1) : word();
const separators = ['', '', ' ', '\n', '\r\n', '\t', ';', '&', '"', "'", '.', '-', '\\', '@', ',', '='];
const sample = () => { let text = ''; for (let count = 1 + random(4); count > 0; count--) text += nested(2) + pick(separators); return text; };

const windows = (text: string) => { const found = new Map<string, number>(); for (let at = 0; at + 6 <= text.length; at++) { const part = text.slice(at, at + 6); found.set(part, (found.get(part) ?? 0) + 1); } return found; };
// Six characters in a row of the vendor's text that a run shows more often than the released rules did.
function newlyShown(text: string, before: string, now: string): string[] {
  if (before === now) return [];
  const former = windows(before), present = windows(now);
  return [...windows(text).keys()].filter(part => /^[\w+/%=.-]{6}$/.test(part) && !'[REDACTED]'.includes(part) && (present.get(part) ?? 0) > (former.get(part) ?? 0));
}

async function errorReason(text: string): Promise<string> {
  globalThis.fetch = () => Promise.resolve(new Response(JSON.stringify({ message: text }), { status: 502, headers: { 'content-type': 'application/json' } }));
  try { await new Client('https://gitea.example.test', token).request('/api/v1/version'); } catch (error) { return (error as Error).message; }
  throw new Error('Expected the request to fail');
}
const shown = (value: unknown) => { const parts: string[] = []; const walk = (item: unknown): void => { if (typeof item === 'string') parts.push(item); else if (item && typeof item === 'object') Object.values(item).forEach(walk); }; walk(value); return parts.join('\n'); };
const paths: Record<string, (text: string) => unknown> = {
  output: text => ({ items: [{ title: text }] }),
  diff: text => output.diffOutput(text, true, true),
  error: async text => ({ error: { reason: await errorReason(text) } }),
  partial: async text => ({ partial: true, sections: { issues: { status: 'error', reason: await errorReason(text) }, labels: { status: 'ok' } } }),
};

// Counts prove that the sample reaches every rule set and that the outputs are not empty.
const counts = { checks: 0, hidden015: 0, hidden020: 0, printed: 0 };
for (const [hosted, setting] of [[true, undefined], [true, false], [true, true], [false, undefined], [false, true]] as const) {
  if (hosted) process.env.GITEA_AXI_HOSTED = '1'; else delete process.env.GITEA_AXI_HOSTED;
  credentials.showVendorSecrets(setting);
  for (let round = 0; round < (hosted && setting === undefined ? 2_500 : 700); round++) {
    const text = sample();
    // Errors are cut at 1000 characters. That limit protects nothing, so it is not part of this comparison.
    if (text.length > 700) continue;
    const former = [hide020(text, [token, input, ...caller], hosted), ...(hosted && setting === undefined ? [hide015(text, [input, token])] : [])];
    counts.hidden020 += Number(former[0] !== text);
    counts.hidden015 += Number(former[1] !== undefined && former[1] !== text);
    for (const [name, path] of Object.entries(paths)) {
      const now = shown(JSON.parse(output.render(await path(text), true)));
      counts.checks++;
      counts.printed += Number([...windows(text).keys()].some(part => now.includes(part)));
      for (const [index, before] of former.entries()) {
        assert.deepEqual(newlyShown(text, before, now), [], `${name}, hosted ${hosted}, showSecrets ${setting}, shown since ${index ? '0.1.5' : '0.2.0'}: ${JSON.stringify({ text, before, now })}`);
      }
    }
  }
}
assert.ok(counts.hidden015 > 1_000 && counts.hidden020 > 2_000 && counts.printed > 10_000, JSON.stringify(counts));

// A hosted run without the setting shows exactly what 0.1.5 showed where only its rules match.
process.env.GITEA_AXI_HOSTED = '1';
credentials.showVendorSecrets(undefined);
for (const text of ['a ' + token + token + ' b', '?token=&sig=x#y', 'https://u:p@host.example.test/a?x=1', 'x eyJa.b.c y', 'AccountKey=;AccountKey=v;z', 'plain text', '']) {
  assert.equal((JSON.parse(output.render({ text }, true)) as { text: string }).text, hide015(text, [token]), text);
}
// Every rule searches the original text, and a known secret is found also where it overlaps itself.
credentials.registerSecret('abcabcabc');
const whole = [
  [`a eyJhbGciOiJIUzI1NiJ9.${url64(JSON.stringify({ key: token }))}.c2lnbmF0dXJl b`, 'a [REDACTED] b'],
  ['a AccountKey=-----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBgkqhkiG9w0\n-----END PRIVATE KEY----- b', 'a AccountKey=[REDACTED] b'],
  ['x abcabcabcabc y', 'x [REDACTED] y'],
] as const;
for (const [hosted, setting] of [[true, undefined], [true, true], [true, false], [false, undefined]] as const) {
  if (hosted) process.env.GITEA_AXI_HOSTED = '1'; else delete process.env.GITEA_AXI_HOSTED;
  credentials.showVendorSecrets(setting);
  for (const [text, expected] of whole) {
    assert.equal((JSON.parse(output.render({ text }, true)) as { text: string }).text, expected, `hosted ${hosted}, showSecrets ${setting}`);
  }
  // Hiding a long part does not pull text from past the limit into view.
  assert.equal(credentials.boundedText(`https://${'u'.repeat(150)}@host.example.test/PAST`, 140), 'https://[REDACTED]', `hosted ${hosted}, showSecrets ${setting}`);
}
// Known secrets, patterns and repeats of either stay linear in the text length.
for (const unit of ['AccountKey=a;', '?sig=AccountKey=', 'eyJa.b.', 'eyJa.b.c ', '-eyJa', '-----BEGIN PRIVATE KEY-----', 'https://a@', 'ssh://a:', token, input + token]) {
  const start = performance.now();
  output.render({ text: unit.repeat(Math.ceil(400_000 / unit.length)) }, true);
  const elapsed = performance.now() - start;
  assert.ok(elapsed < 3_000, `Redaction took ${Math.round(elapsed)} ms on ${JSON.stringify(unit)}`);
}
console.log(JSON.stringify({ task: 'hiding', result: 'passed', ...counts }));
