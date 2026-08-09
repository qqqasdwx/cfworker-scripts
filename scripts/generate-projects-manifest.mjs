import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const projectsDir = path.join(root, 'projects');
const outputFile = path.join(root, 'src', 'generated', 'projects.ts');
const projectTypes = new Set(['worker', 'pages', 'static', 'portal']);
const sourceTypes = new Set(['local']);
const deployRuntimes = new Set(['worker', 'pages', 'static']);

const projects = [];

for (const entry of readdirSync(projectsDir, { withFileTypes: true })) {
  if (!entry.isDirectory()) {
    continue;
  }

  const directory = path.posix.join('projects', entry.name);
  const configPath = path.join(projectsDir, entry.name, 'project.json');
  let config;

  try {
    config = JSON.parse(readFileSync(configPath, 'utf8'));
  } catch (error) {
    throw new Error(`Failed to read ${directory}/project.json: ${error.message}`);
  }

  const project = normalizeProject(config, directory);
  projects.push(project);
}

projects.sort((a, b) => a.id.localeCompare(b.id));

mkdirSync(path.dirname(outputFile), { recursive: true });
writeFileSync(
  outputFile,
  `import type { ProjectDefinition } from '../types';\n\n` +
    `export const PROJECTS = ${JSON.stringify(projects, null, 2)} as const satisfies ProjectDefinition[];\n`,
);

console.log(`Generated ${path.relative(root, outputFile)} with ${projects.length} project(s).`);

function normalizeProject(config, directory) {
  const id = requireString(config.id, `${directory}.id`);
  const name = requireString(config.name, `${directory}.name`);
  const description = requireString(config.description, `${directory}.description`);
  const targetName = requireString(config.targetName, `${directory}.targetName`);
  const type = requireString(config.type, `${directory}.type`);
  const source = normalizeSource(config.source, directory);
  const build = normalizeBuild(config.build, directory);
  const deploy = normalizeDeploy(config.deploy, type, directory);

  if (!/^[a-z0-9][a-z0-9-]{0,79}$/.test(id)) {
    throw new Error(`${directory}.id must use lowercase letters, numbers, and hyphens.`);
  }

  if (!projectTypes.has(type)) {
    throw new Error(`${directory}.type must be one of ${Array.from(projectTypes).join(', ')}.`);
  }

  return {
    id,
    name,
    description,
    directory,
    type,
    targetName,
    source,
    build,
    deploy,
  };
}

function normalizeSource(value, directory) {
  if (value === undefined) {
    return {
      type: 'local',
      directory,
    };
  }

  const type = requireString(value.type, `${directory}.source.type`);
  const sourceDirectory = requireString(value.directory, `${directory}.source.directory`);

  if (!sourceTypes.has(type)) {
    throw new Error(`${directory}.source.type must be one of ${Array.from(sourceTypes).join(', ')}.`);
  }

  if (path.isAbsolute(sourceDirectory) || sourceDirectory.split(/[\\/]+/).includes('..')) {
    throw new Error(`${directory}.source.directory must stay inside this repository.`);
  }

  return {
    type,
    directory: sourceDirectory.replace(/\\/g, '/').replace(/\/+$/g, ''),
  };
}

function normalizeBuild(value, directory) {
  if (value === undefined) {
    return {
      command: '',
      output: '',
    };
  }

  return {
    command: optionalString(value.command, `${directory}.build.command`),
    output: optionalString(value.output, `${directory}.build.output`),
  };
}

function normalizeDeploy(value, type, directory) {
  const fallbackRuntime = type === 'pages' || type === 'static' ? type : 'worker';
  const runtime = value?.runtime === undefined ? fallbackRuntime : requireString(value.runtime, `${directory}.deploy.runtime`);
  const entrypoint = value?.entrypoint === undefined ? 'src/index.ts' : requireString(value.entrypoint, `${directory}.deploy.entrypoint`);

  if (!deployRuntimes.has(runtime)) {
    throw new Error(`${directory}.deploy.runtime must be one of ${Array.from(deployRuntimes).join(', ')}.`);
  }

  if (path.isAbsolute(entrypoint) || entrypoint.split(/[\\/]+/).includes('..')) {
    throw new Error(`${directory}.deploy.entrypoint must stay inside the project directory.`);
  }

  return {
    runtime,
    entrypoint: entrypoint.replace(/\\/g, '/'),
  };
}

function requireString(value, fieldName) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`${fieldName} is required.`);
  }
  return value.trim();
}

function optionalString(value, fieldName) {
  if (value === undefined) {
    return '';
  }
  if (typeof value !== 'string') {
    throw new Error(`${fieldName} must be a string.`);
  }
  return value.trim();
}
