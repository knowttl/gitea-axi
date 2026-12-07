import { readdirSync } from 'node:fs';

export async function runVerifyModules(directory: URL, skipped: readonly string[]) {
  const names = readdirSync(directory)
    .filter((name) => /^verify-.+\.ts$/.test(name) && !skipped.includes(name))
    .sort();
  for (const name of names) await import(new URL(name, directory).href);
  return names;
}
