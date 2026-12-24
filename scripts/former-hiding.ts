// The text rules of released versions, frozen so scripts/verify-hiding.ts can check that no later version shows what they hid.
// Do not change them. They were compared with the published 0.1.5 and 0.2.0 packages.
const mark = '[REDACTED]';
const percent = (value: string) => { try { return [encodeURIComponent(value)]; } catch { return []; } };
const json = (value: string) => JSON.stringify(value).slice(1, -1);

/** 0.1.5. `values` holds the stored token and the protected inputs it registered. */
export function hide015(text: string, values: readonly string[]): string {
  for (const value of values) for (const form of [value, json(value), ...percent(value)]) text = text.replaceAll(form, mark);
  return text.replace(/([?&](?:token|access_token|api_key|sig)=)[^&#\s]*/gi, '$1' + mark)
    .replace(/(https?:\/\/)[^/\s@]+@/gi, '$1' + mark + '@')
    .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, mark)
    .replace(/-----BEGIN [^-]*PRIVATE KEY-----[\s\S]*?-----END [^-]*PRIVATE KEY-----/g, mark)
    .replace(/(AccountKey=)[^;\s]+/gi, '$1' + mark);
}

function forms020(value: string): string[] {
  const forms = [value, json(value), value.replaceAll('/', '\\/'), json(value).replaceAll('/', '\\/'),
    ...percent(value).flatMap(form => [form, form.replace(/[!'()*]/g, character => '%' + character.charCodeAt(0).toString(16).toUpperCase())])];
  if (value.length >= 8) for (const offset of [0, 1, 2]) {
    const bytes = Buffer.from(value);
    const core = Buffer.concat([Buffer.alloc(offset), bytes]).toString('base64').slice(Math.ceil(offset * 8 / 6), Math.floor((offset + bytes.length) * 8 / 6));
    forms.push(core, core.replaceAll('+', '-').replaceAll('/', '_'), encodeURIComponent(core), core.replaceAll('/', '\\/'));
  }
  return forms;
}
// Hex digits of a percent escape match in any case, everything else exactly.
const anyCase = (form: string) => new RegExp(form.replace(/%[0-9a-f]{2}|[\s\S]/gi, part => part.length === 3
  ? '%' + part.slice(1).replace(/[a-f]/gi, digit => '[' + digit.toLowerCase() + digit.toUpperCase() + ']') : part.replace(/[.*+?^${}()|[\]\\/-]/, '\\$&')), 'g');

/** 0.2.0. `values` also holds the caller's own secret input. */
export function hide020(text: string, values: readonly string[], hosted: boolean): string {
  for (const form of [...new Set(values.flatMap(forms020))].filter(Boolean).sort((a, b) => b.length - a.length)) text = text.replace(anyCase(form), mark);
  text = text.replace(/([?&](?:token|access_token|api_key|sig)=)[^&#\s]*/gi, '$1' + mark)
    .replace(/(https?:\/\/)[^/\s@]+@/gi, '$1' + mark + '@');
  if (!hosted) text = text.replace(/\b((?:ssh|git(?:\+ssh)?):\/\/)[^/\s@:]*:[^/\s@]*@/gi, '$1' + mark + '@');
  return text.replace(/(AccountKey=)[^;\s]+/gi, '$1' + mark)
    .replace(/\beyJ[A-Za-z0-9_-]+(\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)?\b/g, (run, rest?: string) => rest === undefined ? run : mark)
    .replace(/-----BEGIN [^-]*PRIVATE KEY-----[\s\S]*?-----END [^-]*PRIVATE KEY-----/g, mark);
}
