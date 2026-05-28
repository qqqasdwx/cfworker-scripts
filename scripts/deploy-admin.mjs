#!/usr/bin/env node
import { spawnSync } from 'node:child_process';

const target = process.argv[2];

const domainEnvByTarget = {
  preview: 'PREVIEW_CUSTOM_DOMAIN',
  production: 'PRODUCTION_CUSTOM_DOMAIN',
};

const domainEnv = domainEnvByTarget[target];

if (!domainEnv) {
  console.error('Usage: node scripts/deploy-admin.mjs <preview|production>');
  process.exit(1);
}

const requiredEnv = ['CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_ACCOUNT_ID', domainEnv];
const missing = requiredEnv.filter((key) => !process.env[key]?.trim());

if (missing.length > 0) {
  console.error(`Missing required environment variable(s): ${missing.join(', ')}`);
  process.exit(1);
}

const domain = process.env[domainEnv].trim();

if (/^https?:\/\//i.test(domain) || domain.includes('/')) {
  console.error(`${domainEnv} must be a hostname only, for example: admin-preview.example.com`);
  process.exit(1);
}

const command = process.platform === 'win32' ? 'npx.cmd' : 'npx';
const npmCommand = process.platform === 'win32' ? 'npm.cmd' : 'npm';

const steps = [
  [npmCommand, ['run', 'generate:projects']],
  [command, ['wrangler', 'd1', 'migrations', 'apply', 'DB', '--remote', '--env', target, '--experimental-provision']],
  [command, ['wrangler', 'deploy', '--env', target, '--keep-vars', '--domain', domain]],
];

for (const [stepCommand, args] of steps) {
  const result = spawnSync(stepCommand, args, {
    stdio: 'inherit',
    env: process.env,
  });

  if (result.error) {
    console.error(`Failed to start ${stepCommand}: ${result.error.message}`);
    process.exit(1);
  }

  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}
