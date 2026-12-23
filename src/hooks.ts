import { existsSync, realpathSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { installSessionStartHooks, sessionStartHookStatus } from 'axi-sdk-js';
import { CliError } from './error.js';

const marker = 'gitea-axi-hook';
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
    throw new CliError('HOOK_INSTALL_FAILED', 'Cannot install hooks from a temporary directory, npx cache or worktree; install @knowttl/gitea-axi globally and run gitea-axi setup hooks from that installation');
  }
}

export function setupHooks() {
  const entry = fileURLToPath(new URL('./gitea-axi-hook.js', import.meta.url));
  if (!existsSync(entry)) throw new CliError('HOOK_INSTALL_FAILED', 'Cannot locate the gitea-axi-hook entry point; reinstall @knowttl/gitea-axi');
  const target = realpathSync(entry);
  assertDurable(target);
  // Agents run the registered command through a shell, so refuse paths that would need quoting.
  if (!/^[A-Za-z0-9_./@+-]+$/.test(target)) throw new CliError('HOOK_INSTALL_FAILED', 'The gitea-axi-hook path contains characters that agents would need shell quoting for; install @knowttl/gitea-axi under a path of letters, digits and ./_@+-');
  const failures: string[] = [];
  installSessionStartHooks({ marker, execPath: target, binaryNames: [marker], distEntrypoints: ['dist/gitea-axi-hook.js'], onError: message => { failures.push(message); } });
  const status = sessionStartHookStatus({ marker });
  const agents = { claude: status.claude.installed, codex: status.codex.installed && status.codex.userFeatureEnabled, opencode: status.opencode.installed };
  if (failures.length || !Object.values(agents).every(Boolean)) {
    throw new CliError('HOOK_INSTALL_FAILED', 'Agent hook installation incomplete: ' + (failures.length ? failures.join('; ') : Object.entries(agents).filter(([, ok]) => !ok).map(([agent]) => agent).join(', ')));
  }
  return { hooks: { status: 'installed', ...agents, paths: [status.claude.path, status.codex.path, status.codex.userFeaturePath, status.opencode.path] },
    help: ['Restart your agent session to receive gitea-axi context'] };
}
