import { randomBytes } from 'node:crypto';
import { closeSync, existsSync, fchmodSync, fsyncSync, lstatSync, mkdirSync, mkdtempSync, openSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { computeSessionStartHookRemoval, installSessionStartHooks } from 'axi-sdk-js';
import type { HookSettings } from 'axi-sdk-js';
import { parse } from 'smol-toml';
import { CliError } from './error.js';

const marker = 'gitea-axi-hook';
const pluginMarker = 'axi-sdk-js managed opencode plugin: ' + marker;
const targets = [
  { agent: 'claude', path: '.claude/settings.json', kind: 'json' },
  { agent: 'codex', path: '.codex/hooks.json', kind: 'json' },
  { agent: 'codex', path: '.codex/config.toml', kind: 'toml' },
  { agent: 'opencode', path: '.config/opencode/plugins/axi-gitea-axi-hook.js', kind: 'plugin' },
] as const;
type Target = (typeof targets)[number] & { file: string; real: string; bytes: Buffer | undefined; mode: number | undefined };
type Json = Record<string, unknown>;

function refuse(reason: string): never { throw new CliError('HOOK_INSTALL_FAILED', reason); }
const ours = (command: string) => command === marker || command.endsWith('/dist/gitea-axi-hook.js');
const object = (value: unknown): value is Json => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

// Hooks outlive the install that registered them, so refuse temporary, npx-cached and worktree builds.
function assertDurable(target: string) {
  const roots = [tmpdir(), '/tmp', '/var/tmp', '/private/tmp'].map(path => existsSync(path) ? realpathSync(path) : path);
  const temporary = roots.some(root => {
    const path = relative(root, target);
    return path === '' || !isAbsolute(path) && path !== '..' && !path.startsWith('..' + sep);
  });
  let worktree = false;
  for (let directory = dirname(target); directory !== dirname(directory); directory = dirname(directory)) {
    const git = join(directory, '.git');
    if (existsSync(git) && statSync(git).isFile()) worktree = true;
  }
  if (temporary || worktree || target.split(sep).some(part => ['_npx', 'worktrees', '.worktrees', '.no-mistakes', '.treehouse'].includes(part))) {
    refuse('Cannot install hooks from a temporary directory, npx cache or worktree. Install @knowttl/gitea-axi globally and run gitea-axi setup hooks from that installation');
  }
}

function read(home: string, target: (typeof targets)[number]): Target {
  const file = join(home, target.path);
  let stat;
  try { stat = lstatSync(file); } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { ...target, file, real: file, bytes: undefined, mode: undefined };
    throw error;
  }
  let real = file;
  if (stat.isSymbolicLink()) {
    try { real = realpathSync(file); } catch { refuse(file + ' is a broken symbolic link. Repair or remove it, then rerun gitea-axi setup hooks'); }
    stat = statSync(real);
  }
  if (!stat.isFile()) refuse(file + ' is not a regular file. Move it aside, then rerun gitea-axi setup hooks');
  return { ...target, file, real, bytes: readFileSync(real), mode: stat.mode & 0o7777 };
}

function settings(target: Target, bytes = target.bytes): Json {
  if (!bytes) return {};
  let value: unknown;
  try { value = JSON.parse(bytes.toString('utf8')); } catch { value = undefined; }
  if (!object(value)) return refuse(target.file + ' is not a JSON object. Fix it by hand, then rerun gitea-axi setup hooks');
  if (value.hooks === undefined) return value;
  if (!object(value.hooks)) return refuse(target.file + ': hooks is not an object. Fix it by hand, then rerun gitea-axi setup hooks');
  for (const [event, entries] of [['SessionStart', value.hooks.SessionStart], ['session_start', value.hooks.session_start]] as const) {
    if (entries === undefined) continue;
    if (!Array.isArray(entries)) refuse(target.file + ': hooks.' + event + ' is not a list. Fix it by hand, then rerun gitea-axi setup hooks');
    const hooks = (entries as unknown[]).flatMap(entry => object(entry) && Array.isArray(entry.hooks) ? entry.hooks as unknown[] : [entry]);
    if (hooks.some(hook => object(hook) && typeof hook.command === 'string' && hook.command.includes(marker) && !ours(hook.command))) {
      refuse(target.file + ': a ' + event + ' hook that is not managed by gitea-axi mentions gitea-axi-hook. Rename or remove it by hand, then rerun gitea-axi setup hooks');
    }
  }
  return value;
}

function toml(target: Target, bytes = target.bytes): Json {
  try { return parse(bytes ? bytes.toString('utf8') : '') as Json; } catch {
    return refuse(target.file + ' is not valid TOML. Fix it, or set hooks = true in its [features] table by hand, then rerun gitea-axi setup hooks');
  }
}

function managed(value: Json) {
  const groups = object(value.hooks) && Array.isArray(value.hooks.SessionStart) ? value.hooks.SessionStart as unknown[] : [];
  return groups.flatMap(group => object(group) && Array.isArray(group.hooks) ? group.hooks as unknown[] : [])
    .filter((hook): hook is Json => object(hook) && typeof hook.command === 'string' && hook.command.includes(marker));
}

// Compare settings without our entries, treating empty hook containers like absent ones.
function unmanaged(value: Json) {
  const result = computeSessionStartHookRemoval(structuredClone(value) as HookSettings, marker)[0] as Json;
  if (!object(result.hooks)) return result;
  const hooks = { ...result.hooks };
  for (const event of ['SessionStart', 'session_start']) if (Array.isArray(hooks[event]) && !(hooks[event] as unknown[]).length) delete hooks[event];
  const rest = { ...result };
  delete rest.hooks;
  return Object.keys(hooks).length ? { ...rest, hooks } : rest;
}

function writeAtomic(target: Target, bytes: Buffer) {
  mkdirSync(dirname(target.real), { recursive: true });
  const temporary = join(dirname(target.real), '.' + basename(target.real) + '.' + randomBytes(6).toString('hex') + '.tmp');
  let descriptor: number | undefined;
  try {
    descriptor = openSync(temporary, 'wx', 0o600);
    writeFileSync(descriptor, bytes);
    if (target.mode !== undefined) fchmodSync(descriptor, target.mode);
    fsyncSync(descriptor);
    closeSync(descriptor);
    descriptor = undefined;
    const current = existsSync(target.real) ? readFileSync(target.real) : undefined;
    if (!(current === undefined ? target.bytes === undefined : target.bytes?.equals(current))) throw new Error('changed');
    renameSync(temporary, target.real);
  } catch (error) {
    if (descriptor !== undefined) closeSync(descriptor);
    rmSync(temporary, { force: true });
    throw error;
  }
  const directory = openSync(dirname(target.real), 'r');
  try { fsyncSync(directory); } finally { closeSync(directory); }
}

export function setupHooks() {
  const entry = fileURLToPath(new URL('./gitea-axi-hook.js', import.meta.url));
  if (!existsSync(entry)) refuse('Cannot locate the gitea-axi-hook entry point. Reinstall @knowttl/gitea-axi');
  const execPath = realpathSync(entry);
  assertDurable(execPath);
  // Agents run the registered command through a shell, so refuse paths that would need quoting.
  if (!/^[A-Za-z0-9_./@+-]+$/.test(execPath)) refuse('The gitea-axi-hook path contains characters that agents would need shell quoting for. Install @knowttl/gitea-axi under a path of letters, digits and ./_@+-');
  const home = homedir();
  if (!isAbsolute(home)) refuse('The home directory is not an absolute path. Set HOME to an absolute path, then rerun gitea-axi setup hooks');
  const current = targets.map(target => read(home, target));
  const originals = current.map(target => target.kind === 'json' ? settings(target) : target.kind === 'toml' ? toml(target) : {});
  const plugin = current.find(target => target.kind === 'plugin')!;
  if (plugin.bytes && !plugin.bytes.toString('utf8').includes(pluginMarker)) refuse(plugin.file + ' is not managed by gitea-axi. Move it aside, then rerun gitea-axi setup hooks');

  // The shared SDK edits a private copy; only validated results reach the agents' files.
  const staging = mkdtempSync(join(tmpdir(), 'gitea-axi-hooks-'));
  try {
    for (const target of current) {
      if (!target.bytes) continue;
      mkdirSync(dirname(join(staging, target.path)), { recursive: true });
      writeAtomic({ ...target, real: join(staging, target.path), bytes: undefined, mode: 0o600 }, target.bytes);
    }
    const failures: string[] = [];
    installSessionStartHooks({ homeDir: staging, marker, execPath, binaryNames: [marker], distEntrypoints: ['dist/gitea-axi-hook.js'], onError: message => { failures.push(message); } });
    if (failures.length) refuse('Agent hook installation failed while preparing ' + targets.filter(target => failures.some(failure => failure.includes(target.path))).map(target => join(home, target.path)).join(', '));
    const staged: (Buffer | undefined)[] = current.map(target => existsSync(join(staging, target.path)) ? readFileSync(join(staging, target.path)) : undefined);
    const commands = new Set<unknown>();
    current.forEach((target, index) => {
      const bytes = staged[index];
      if (!bytes || bytes.includes(staging)) refuse('Agent hook installation produced no usable result for ' + target.file);
      if (target.kind === 'json') {
        const result = settings(target, bytes), hooks = managed(result);
        if (hooks.length !== 1 || hooks[0]!.type !== 'command' || hooks[0]!.timeout !== 10 || !ours(String(hooks[0]!.command)) ||
            !isDeepStrictEqual(unmanaged(result), unmanaged(originals[index]!))) {
          refuse('Agent hook installation would change unrelated settings in ' + target.file + '. Add the gitea-axi-hook SessionStart hook by hand');
        }
        commands.add(hooks[0]!.command);
      } else if (target.kind === 'toml') {
        const original = originals[index]!;
        const features = original.features;
        if (features !== undefined && !object(features)) refuse(target.file + ': features is not a table. Set features.hooks = true by hand, then rerun gitea-axi setup hooks');
        if (object(features) && features.hooks === true) staged[index] = target.bytes;
        else {
          const expected = toml(target);
          expected.features = Object.assign(Object.create(null) as Json, features, { hooks: true });
          let result: unknown;
          try { result = parse(bytes.toString('utf8')); } catch { result = undefined; }
          if (!isDeepStrictEqual(result, expected)) {
            refuse('Enabling hooks automatically would change or break other settings in ' + target.file + '. Set features.hooks = true in it by hand, then rerun gitea-axi setup hooks');
          }
        }
      } else if (!bytes.toString('utf8').includes(pluginMarker)) refuse('Agent hook installation produced no managed plugin for ' + target.file);
    });
    if (commands.size !== 1) refuse('Agent hook installation registered inconsistent commands');
    const changes = current.map((target, index) => ({ target, bytes: staged[index]! })).filter(({ target, bytes }) => !target.bytes?.equals(bytes));
    for (const { target } of changes) {
      const now = existsSync(target.real) ? readFileSync(target.real) : undefined;
      if (!(now === undefined ? target.bytes === undefined : target.bytes?.equals(now))) refuse(target.file + ' changed during setup. Rerun gitea-axi setup hooks');
    }
    const changed: string[] = [];
    for (const { target, bytes } of changes) {
      try { writeAtomic(target, bytes); } catch {
        refuse('Could not replace ' + target.file + '. It is unchanged. ' + (changed.length ? 'Already updated: ' + [...new Set(changed)].join(', ') : 'No agent configuration was changed'));
      }
      changed.push(target.agent);
    }
    return { hooks: { status: 'installed', claude: true, codex: true, opencode: true, command: [...commands][0], changed: changes.map(({ target }) => target.file) },
      help: ['Restart your agent session to receive gitea-axi context'] };
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
}
