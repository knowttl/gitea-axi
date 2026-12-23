import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const retiredGate = /(?<![\w/-])no-mistakes(?![\w-])/i;
const rootFiles = ['AGENTS.md', 'CLAUDE.md', 'CONTRIBUTING.md', 'README.md'];

function docsMarkdown(base: string, directory: string): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    const name = relative(base, path).split(sep).join('/');
    if (entry.isDirectory()) {
      if (name !== 'docs/design') found.push(...docsMarkdown(base, path));
    } else if (/\.(md|markdown)$/i.test(entry.name) && !/^CHANGELOG(\.[^.]+)?$/i.test(entry.name)) {
      found.push(name);
    }
  }
  return found;
}

export function gateOffences(base: string): string[] {
  const files = [
    ...rootFiles.filter(file => existsSync(join(base, file))),
    ...(existsSync(join(base, 'docs')) ? docsMarkdown(base, join(base, 'docs')) : []),
  ];
  const offences: string[] = [];
  for (const file of files) {
    readFileSync(join(base, file), 'utf8').split(/\r?\n/).forEach((line, index) => {
      if (retiredGate.test(line)) offences.push(`${file}:${index + 1}`);
    });
  }
  if (existsSync(join(base, '.no-mistakes.yaml'))) offences.push('.no-mistakes.yaml');
  return offences;
}

export function fixtureOffences(files: Record<string, string>): string[] {
  const base = mkdtempSync(join(tmpdir(), 'gitea-axi-gate-'));
  try {
    for (const [name, text] of Object.entries(files)) {
      mkdirSync(dirname(join(base, name)), { recursive: true });
      writeFileSync(join(base, name), text);
    }
    return gateOffences(base);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
}

assert.deepEqual(
  fixtureOffences({
    'docs/guide.MD': 'no-mistakes gate\n',
    'docs/notes.markdown': 'no-mistakes gate\n',
    'docs/changelog-policy.md': 'no-mistakes gate\n',
    'docs/CHANGELOG.md': 'no-mistakes gate\n',
    'docs/design/history.md': 'no-mistakes gate\n',
  }).sort(),
  ['docs/changelog-policy.md:1', 'docs/guide.MD:1', 'docs/notes.markdown:1'],
);
assert.deepEqual(fixtureOffences({ 'README.md': 'Folders named no-mistakes-worktree are ignored.\n' }), []);
assert.deepEqual(fixtureOffences({ 'docs/guide.md': 'The tool refuses `.no-mistakes` directories as targets.\n' }), ['docs/guide.md:1']);
assert.deepEqual(fixtureOffences({ 'README.md': 'Configure `.no-mistakes.yaml` first.\n' }), ['README.md:1']);

const offences = gateOffences(root);
assert.deepEqual(offences, [], `The retired gate is still referenced: ${offences.join(', ')}`);
