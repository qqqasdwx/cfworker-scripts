#!/usr/bin/env node
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const envFile = process.argv[2] || '.env.deploy';
const envPath = path.resolve(root, envFile);
const parsed = existsSync(envPath) ? parseEnvFile(readFileSync(envPath, 'utf8')) : {};
const values = { ...parsed, ...process.env };

const groups = [
  {
    title: 'Preview admin deploy',
    required: ['CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_ACCOUNT_ID', 'PREVIEW_CUSTOM_DOMAIN', 'ACCESS_ADMIN_EMAILS'],
  },
  {
    title: 'Preview admin runtime',
    required: ['GITHUB_DISPATCH_TOKEN', 'DEPLOY_CALLBACK_TOKEN', 'CF_READ_TOKEN', 'CF_MANAGE_TOKEN'],
    alternatives: [['GITHUB_REPOSITORY', 'GITHUB_OWNER + GITHUB_REPO']],
  },
  {
    title: 'GitHub Actions secrets/vars to configure outside this file',
    required: ['CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_ACCOUNT_ID', 'DEPLOY_CALLBACK_TOKEN'],
  },
];

const failures = [];

console.log(`Checking phase-1 preview configuration from ${path.relative(root, envPath)} plus process environment.`);
for (const group of groups) {
  console.log(`\n${group.title}`);
  for (const alternative of group.alternatives ?? []) {
    const status = alternativeStatus(alternative);
    console.log(`- ${alternative.join(' or ')}: ${status}`);
    if (status !== 'present') {
      failures.push(`${alternative.join(' or ')} is ${status}`);
    }
  }
  for (const key of group.required) {
    const value = valueFor(key);
    const present = Boolean(value);
    const valid = present && validate(key, value);
    const status = present && valid ? 'present' : present ? 'invalid' : 'missing';
    console.log(`- ${key}: ${status}`);
    if (!present || !valid) {
      failures.push(`${key} is ${status}`);
    }
  }
}

if (failures.length > 0) {
  console.error('\nPhase-1 preview configuration is incomplete.');
  console.error('This check does not verify that Cloudflare/GitHub resources or remote secrets actually exist.');
  process.exit(1);
}

console.log('\nPhase-1 preview configuration keys are present and locally well-formed.');
console.log('This does not run deploy:preview or verify remote GitHub Actions secrets.');

function valueFor(key) {
  return values[key]?.trim() ?? '';
}

function validate(key, value) {
  if (key === 'PREVIEW_CUSTOM_DOMAIN') {
    return isHostname(value);
  }
  if (key === 'GITHUB_REPOSITORY') {
    return /^[^/\s]+\/[^/\s]+$/.test(value);
  }
  if (key === 'ACCESS_ADMIN_EMAILS') {
    return value
      .split(',')
      .map((email) => email.trim())
      .filter(Boolean)
      .every((email) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email));
  }
  return value.length > 0;
}

function alternativeStatus(alternative) {
  if (alternative.includes('GITHUB_REPOSITORY')) {
    const repository = valueFor('GITHUB_REPOSITORY');
    if (repository) {
      return validate('GITHUB_REPOSITORY', repository) ? 'present' : 'invalid';
    }
    return valueFor('GITHUB_OWNER') && valueFor('GITHUB_REPO') ? 'present' : 'missing';
  }
  return 'missing';
}

function isHostname(value) {
  if (/^https?:\/\//i.test(value) || value.includes('/') || value.length > 253) {
    return false;
  }
  return value
    .split('.')
    .every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label));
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
