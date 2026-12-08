import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const retiredGate = /(?<![.\w/-])no-mistakes(?![\w-])/i;
const rootFiles = ['AGENTS.md', 'CLAUDE.md', 'CONTRIBUTING.md', 'README.md'];

function docsMarkdown(directory: string): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    const name = relative(root, path).split(sep).join('/');
    if (entry.isDirectory()) {
      if (name !== 'docs/design') found.push(...docsMarkdown(path));
    } else if (entry.name.endsWith('.md') && !/^CHANGELOG/i.test(entry.name)) {
      found.push(name);
    }
  }
  return found;
}

const files = [
  ...rootFiles.filter(file => existsSync(join(root, file))),
  ...(existsSync(join(root, 'docs')) ? docsMarkdown(join(root, 'docs')) : []),
];

const offences: string[] = [];
for (const file of files) {
  readFileSync(join(root, file), 'utf8').split(/\r?\n/).forEach((line, index) => {
    if (retiredGate.test(line)) offences.push(`${file}:${index + 1}`);
  });
}
if (existsSync(join(root, '.no-mistakes.yaml'))) offences.push('.no-mistakes.yaml');

assert.deepEqual(offences, [], `The retired gate is still referenced: ${offences.join(', ')}`);
