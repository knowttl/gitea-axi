#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { CliError } from './error.js';
import { profileList } from './credentials.js';
import { render } from './output.js';

const version = (JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string }).version;

// Session-start context reads local configuration only and never fails agent startup.
async function hookSummary() {
  try {
    const { profiles } = await profileList();
    if (!profiles.length) return { gitea: 'not configured', version, help: ['Run gitea-axi config path to find the profile configuration file'] };
    return { gitea: 'configured', version, profiles: profiles.slice(0, 20), ...(profiles.length > 20 ? { profilesTotal: profiles.length } : {}),
      help: ['Run gitea-axi doctor --profile <name> to check a profile', 'Run gitea-axi --help for commands'] };
  } catch (error) {
    return { gitea: 'configuration unavailable', version, code: error instanceof CliError ? error.code : 'INTERNAL_ERROR',
      help: ['Run gitea-axi profile list to see the configuration error'] };
  }
}

console.log(render(await hookSummary()));
