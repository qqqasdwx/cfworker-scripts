# Repository Guidelines

## Project Structure & Module Organization

This repository contains a Cloudflare Worker admin console written in TypeScript.
Core Worker code lives in `src/`, with request routing in `src/index.ts`, Cloudflare Access handling in `src/access.ts`, D1 persistence in `src/db.ts`, GitHub dispatch logic in `src/github.ts`, and HTML rendering in `src/html.ts`.

Project metadata is stored under `projects/<id>/project.json`. Run the manifest generator after changing these files; it updates `src/generated/projects.ts`, which should not be edited by hand. D1 schema changes live in `migrations/`, seed data is in `seed.local.sql`, helper scripts are in `scripts/`, and workflows are in `.github/workflows/`. `scripts/provision-access.mjs` manages the Access One-time PIN app and email allowlist during admin deployments.

## Build, Test, and Development Commands

- `npm install`: install TypeScript, Wrangler, and Worker type dependencies.
- `cp .dev.vars.example .dev.vars`: create local-only development variables.
- `npm run generate:projects`: rebuild the generated project manifest from `projects/*/project.json`.
- `npm run db:migrate:local`: apply D1 migrations to the local Wrangler database.
- `npm run db:seed:local`: load local seed data.
- `npm run dev`: generate the manifest, then start `wrangler dev`.
- `npm run typecheck`: generate the manifest, then run `tsc --noEmit`.
- `npm run deploy:preview` / `npm run deploy:production`: provision Access, migrate D1, and deploy the admin Worker for the selected environment.

## Coding Style & Naming Conventions

Use TypeScript ES modules, strict typing, and two-space indentation. Prefer small named functions and explicit request/response shapes. Keep project IDs lowercase and hyphenated, matching `^[a-z0-9][a-z0-9-]{0,79}$`. Environment binding names are uppercase, such as `ADMIN_HOST`, `ACCESS_AUD`, and `DB`.

## Testing Guidelines

There is no dedicated test runner yet. For code or configuration changes, run `npm run typecheck`. For persistence or startup changes, also run local D1 migrations and `npm run dev` to smoke-test the Worker. If tests are added later, prefer focused `*.test.ts` files near the code they cover or under `tests/`.

## Commit & Pull Request Guidelines

Existing commits use short imperative subjects, for example `Build Cloudflare admin worker`. Pull requests should include a summary, validation commands run, related issue links when available, and screenshots for visible admin UI changes.

## Security & Configuration Tips

Do not commit `.dev.vars`, `.env.deploy`, API tokens, Access audience values, or other secrets. Keep real Cloudflare variables and secrets in the Dashboard or GitHub Actions settings. Admin access is controlled by the repository-managed Access app and `ACCESS_ADMIN_EMAILS`; use explicit email addresses, not broad domains or `Everyone`. Local `DEV_ALLOW_LOCAL_ACCESS=true` is only for localhost.
