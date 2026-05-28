import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const projectsDir = path.join(root, 'projects');
const outputFile = path.join(root, 'src', 'generated', 'projects.ts');
const projectTypes = new Set(['worker', 'pages', 'static', 'portal']);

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
  };
}

function requireString(value, fieldName) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`${fieldName} is required.`);
  }
  return value.trim();
}
