import { limits } from './registry.js';
import { CliError } from './error.js';
import { boundedText, vendorSecretsUnset } from './credentials.js';
import { canonicalPath } from './api.js';
import { transferBytes } from './attachments.js';

function transportCause(error: unknown): string {
  if (!(error instanceof Error)) return 'connection error';
  if (error.name === 'TimeoutError' || error.name === 'AbortError') return 'ETIMEDOUT';
  const cause = error.cause ?? error;
  const code = cause && typeof cause === 'object' && 'code' in cause ? cause.code : undefined;
  if (typeof code === 'string') {
    if (['ECONNREFUSED', 'ECONNRESET', 'ENOTFOUND', 'EAI_AGAIN', 'ETIMEDOUT', 'ENETUNREACH', 'EHOSTUNREACH'].includes(code)) return code;
    if (code === 'UND_ERR_CONNECT_TIMEOUT') return 'ETIMEDOUT';
    if (/^(?:ERR_TLS_|ERR_SSL_|CERT_|DEPTH_ZERO_|SELF_SIGNED_|UNABLE_TO_)/.test(code)) return 'TLS error';
  }
  return 'connection error';
}

function httpError(response: Response, path?: string, body = ''): CliError {
  let reason = '';
  if (body && response.headers.get('content-type')?.includes('application/json')) {
    try {
      const error: unknown = JSON.parse(body);
      if (error && typeof error === 'object' && 'message' in error && typeof error.message === 'string') reason = ': ' + boundedText(error.message, 1000);
    } catch { reason = ''; }
  } else if (body.trim() && [401, 403].includes(response.status) && !vendorSecretsUnset()) {
    reason = ': ' + boundedText(body.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim(), 1000);
  }
  const subject = path?.split('?')[0] ?? 'Protected secret operation';
  const retry = path ? response.headers.get('retry-after') : null;
  const code = response.status === 401 ? 'AUTH_REQUIRED' : response.status === 403 ? 'PERMISSION_DENIED' :
    response.status === 404 ? 'NOT_FOUND_OR_HIDDEN' : response.status === 429 ? 'RATE_LIMITED' : 'HTTP_ERROR';
  return new CliError(code, `${subject} returned HTTP ${response.status}${reason}${retry ? '; retry-after ' + retry : ''}`, 1, false, response.status);
}

export class Client {
  readonly deadline: number;
  // The one recorded fact that decides whether a failed write may have reached Gitea.
  handedOff = false;
  constructor(readonly origin: string, readonly token?: string, timeoutMs: number = limits.timeoutMs) {
    this.deadline = Date.now() + timeoutMs;
  }
  async request(path: string, text: boolean | 'bytes' = false, mutation?: { method: string; payload?: unknown; sensitive?: boolean; raw?: boolean; upload?: { name: string; type: string; base64: string } }, signal?: AbortSignal) {
    canonicalPath(path);
    const url = new URL(path, this.origin);
    if (url.origin !== this.origin || !path.startsWith('/') || path.startsWith('//')) throw new CliError('UNSAFE_PATH', 'Request must stay within the selected origin');
  let response: Response | undefined;
  try {
    const form = mutation?.upload ? new FormData() : undefined;
    const timeout = AbortSignal.timeout(Math.max(1, Math.min(limits.timeoutMs, this.deadline - Date.now())));
    if (form && mutation?.upload) form.set('attachment', new Blob([Buffer.from(mutation.upload.base64, 'base64')], { type: mutation.upload.type }), mutation.upload.name);
    const requestBody = form ?? (mutation?.payload === undefined ? undefined : JSON.stringify(mutation.payload));
    if (mutation) this.handedOff = true;
    response = await fetch(url, {
      method: mutation?.method ?? 'GET',
      ...(requestBody === undefined ? {} : { body: requestBody }),
      headers: { accept: text === 'bytes' ? '*/*' : text ? 'text/plain' : 'application/json', ...(mutation && !form ? { 'content-type': 'application/json' } : {}), ...(this.token ? { authorization: 'token ' + this.token } : {}) },
      redirect: 'error',
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    if (mutation?.sensitive) {
      await response.body?.cancel();
      if (!response.ok) throw mutation.raw ? httpError(response) :
        new CliError(response.status === 401 ? 'AUTH_REQUIRED' : response.status === 403 ? 'PERMISSION_DENIED' : 'HTTP_ERROR',
          'Protected secret operation returned HTTP ' + response.status, 1, false, response.status);
      return { data: null, headers: response.headers };
    }
    const chunks: Uint8Array[] = [];
    let bytes = 0;
    for await (const chunk of response.body ?? []) {
      bytes += chunk.byteLength;
      if (bytes > limits.responseBytes) {
        throw new CliError('RESPONSE_LIMIT', 'Gitea response exceeded the byte limit', 1, response.ok);
      }
      chunks.push(chunk);
    }
    if (text === 'bytes' && response.ok) return { data: Buffer.concat(chunks), headers: response.headers };
    const body = Buffer.concat(chunks).toString('utf8');
    if (response.ok && response.status !== 204 && !text && !(mutation && body === '') && !response.headers.get('content-type')?.includes('application/json')) throw new CliError('INVALID_RESPONSE', 'Gitea did not return JSON', 1, response.ok);
    if (!response.ok) throw httpError(response, path, body);
    return { data: response.status === 204 || mutation && body === '' ? null : text ? body : JSON.parse(body) as unknown, headers: response.headers };
  } catch (error) {
    if (mutation?.raw && response && !response.ok && (!(error instanceof CliError) || error.code === 'RESPONSE_LIMIT')) {
      throw httpError(response, mutation.sensitive ? undefined : path);
    }
    if (error instanceof CliError) throw error;
    if (error instanceof SyntaxError) throw new CliError('INVALID_RESPONSE', 'Gitea returned malformed JSON', 1, response?.ok);
    throw new CliError('TRANSPORT_ERROR', 'Gitea request failed (' + transportCause(error) + '); check the selected origin and connection', 1, response?.ok);
  }
  }
  async get(path: string, signal?: AbortSignal): Promise<unknown> { return (await this.request(path, false, undefined, signal)).data; }
  async attachment(uuid: string, expectedType?: string) {
    if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(uuid)) throw new CliError('UNSAFE_PATH', 'Invalid attachment UUID');
    try {
      const response = await fetch(new URL('/attachments/' + uuid, this.origin), { headers: { ...(this.token ? { authorization: 'token ' + this.token } : {}) }, redirect: 'error', signal: AbortSignal.timeout(Math.max(1, this.deadline - Date.now())) });
      const type = response.headers.get('content-type')?.split(';')[0]?.trim();
      if (!response.ok || !type || expectedType && type !== expectedType) {
        await response.body?.cancel();
        throw new CliError('INVALID_RESPONSE', 'Binary attachment returned an unexpected status or content type');
      }
      let size = 0;
      const chunks: Uint8Array[] = [];
      for await (const chunk of response.body ?? []) {
        size += chunk.byteLength;
        if (size > transferBytes) throw new CliError('TRANSFER_LIMIT', 'Binary attachment exceeds 10000000 bytes');
        chunks.push(chunk);
      }
      return { bytes: Buffer.concat(chunks), type };
    } catch (error) {
      if (error instanceof CliError) throw error;
      throw new CliError('TRANSPORT_ERROR', 'Binary attachment transfer failed (' + transportCause(error) + '); redirects are refused');
    }
  }
}

export async function get(origin: string, path: string, token?: string): Promise<unknown> {
  return new Client(origin, token).get(path);
}
