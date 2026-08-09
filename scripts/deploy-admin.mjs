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

const requiredEnv = ['CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_ACCOUNT_ID', domainEnv, 'ACCESS_ADMIN_EMAILS'];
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

runStep(npmCommand, ['run', 'generate:projects']);
runStep(npmCommand, ['run', 'build:admin']);
runStep(command, ['wrangler', 'd1', 'migrations', 'apply', 'DB', '--remote', '--env', target, '--experimental-provision']);

const accessConfig = provisionAccess();

runStep(command, [
  'wrangler',
  'deploy',
  '--env',
  target,
  '--keep-vars',
  '--domain',
  domain,
  '--var',
  `ADMIN_HOST:${domain}`,
  '--var',
  `ACCESS_TEAM_DOMAIN:${accessConfig.ACCESS_TEAM_DOMAIN}`,
  '--var',
  `ACCESS_AUD:${accessConfig.ACCESS_AUD}`,
  '--var',
  `ACCESS_ADMIN_EMAILS:${process.env.ACCESS_ADMIN_EMAILS.trim()}`,
]);

function runStep(stepCommand, args) {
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

function provisionAccess() {
  const result = spawnSync(process.execPath, ['scripts/provision-access.mjs', target, domain], {
    encoding: 'utf8',
    env: process.env,
  });

  if (result.stdout) {
    process.stdout.write(result.stdout);
  }
  if (result.stderr) {
    process.stderr.write(result.stderr);
  }
  if (result.error) {
    console.error(`Failed to start Access provisioning: ${result.error.message}`);
    process.exit(1);
  }
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }

  const config = Object.fromEntries(
    result.stdout
      .split(/\r?\n/)
      .map((line) => line.match(/^(ACCESS_TEAM_DOMAIN|ACCESS_AUD)=(.+)$/))
      .filter(Boolean)
      .map((match) => [match[1], match[2]]),
  );

  if (!config.ACCESS_TEAM_DOMAIN || !config.ACCESS_AUD) {
    console.error('Access provisioning did not return ACCESS_TEAM_DOMAIN and ACCESS_AUD.');
    process.exit(1);
  }

  return config;
}
