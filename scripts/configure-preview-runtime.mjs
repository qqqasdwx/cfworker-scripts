#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const target = process.argv[2] || 'preview';
const envFile = process.argv[3] || '.env.deploy';
const envPath = path.resolve(root, envFile);
const parsed = existsSync(envPath) ? parseEnvFile(readFileSync(envPath, 'utf8')) : {};
const values = { ...parsed, ...process.env };

const envConfig = {
  preview: {
    domainKey: 'PREVIEW_CUSTOM_DOMAIN',
    workerName: 'cfworker-scripts-admin-preview',
  },
  production: {
    domainKey: 'PRODUCTION_CUSTOM_DOMAIN',
    workerName: 'cfworker-scripts-admin',
  },
};

const config = envConfig[target];
if (!config) {
  console.error('Usage: node scripts/configure-preview-runtime.mjs [preview|production] [env-file]');
  process.exit(1);
}

const runtimeKeys = [
  'GITHUB_REPOSITORY',
  'GITHUB_OWNER',
  'GITHUB_REPO',
  'GITHUB_WORKFLOW_FILE',
  'GITHUB_REF',
  'GITHUB_DISPATCH_TOKEN',
  'DEPLOY_CALLBACK_TOKEN',
  'CF_READ_TOKEN',
  'CF_MANAGE_TOKEN',
];
const missing = ['CLOUDFLARE_API_TOKEN', ...requiredRuntimeKeys()].filter((key) => !valueFor(key));

if (missing.length > 0) {
  console.error(`Missing required environment variable(s): ${missing.join(', ')}`);
  process.exit(1);
}

const command = process.platform === 'win32' ? 'npx.cmd' : 'npx';
for (const key of runtimeKeys) {
  const value = valueFor(key);
  if (value) {
    putSecret(command, key, value);
  }
}

const domain = valueFor(config.domainKey);
if (domain) {
  console.log(`Configured runtime deployment variables for ${config.workerName} (${target}) at ${domain}.`);
} else {
  console.log(`Configured runtime deployment variables for ${config.workerName} (${target}).`);
}

console.log('GitHub Actions repository secrets are not managed by this script.');

function requiredRuntimeKeys() {
  return [
    repositoryConfigured() ? null : 'GITHUB_REPOSITORY',
    'GITHUB_DISPATCH_TOKEN',
    'DEPLOY_CALLBACK_TOKEN',
    'CF_READ_TOKEN',
    'CF_MANAGE_TOKEN',
  ].filter(Boolean);
}

function repositoryConfigured() {
  return Boolean(valueFor('GITHUB_REPOSITORY') || (valueFor('GITHUB_OWNER') && valueFor('GITHUB_REPO')));
}

function putSecret(command, key, value) {
  const result = spawnSync(command, ['wrangler', 'secret', 'put', key, '--env', target], {
    env: { ...process.env, CLOUDFLARE_API_TOKEN: valueFor('CLOUDFLARE_API_TOKEN') },
    input: `${value}\n`,
    stdio: ['pipe', 'inherit', 'inherit'],
  });

  if (result.error) {
    console.error(`Failed to start wrangler for ${key}: ${result.error.message}`);
    process.exit(1);
  }
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

function valueFor(key) {
  return values[key]?.trim() ?? '';
}

function parseEnvFile(content) {
  const result = {};
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) {
      continue;
    }
    const match = line.match(/^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/);
    if (!match) {
      continue;
    }
    result[match[1]] = unquote(match[2].trim());
  }
  return result;
}

function unquote(value) {
  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    return value.slice(1, -1);
  }
  return value;
}
