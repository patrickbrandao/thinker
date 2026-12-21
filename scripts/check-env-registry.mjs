#!/usr/bin/env node
/**
 * Verifies parity between:
 *  1. `packages/backend/src/config/env-registry.ts` (canonical registry)
 *  2. All `process.env` reads across `packages/backend/src/**` (non-spec)
 *  3. `docker/docker-compose.yml` (all `docker`-scoped vars)
 *  4. `docs/usuario/configuracao.md` (all documented vars)
 *
 * Usage: `node scripts/check-env-registry.mjs [--check]`
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REGISTRY_PATH = path.join(ROOT, 'packages/backend/src/config/env-registry.ts');
const BACKEND_SRC = path.join(ROOT, 'packages/backend/src');
const COMPOSE_PATH = path.join(ROOT, 'docker/docker-compose.yml');
const DOC_PATH = path.join(ROOT, 'docs/usuario/configuracao.md');

function parseRegistry(source) {
  const entries = new Map();
  const duplicates = [];
  const entryRe =
    /\{\s*name:\s*'([A-Z0-9_]+)',\s*scope:\s*'([a-z]+)'(?:[^}]*?documented:\s*(true|false))?[^}]*?\}/g;
  for (const m of source.matchAll(entryRe)) {
    const [, name, scope, docFlag] = m;
    if (entries.has(name)) duplicates.push(name);
    entries.set(name, {
      name,
      scope,
      documented: docFlag ? docFlag === 'true' : scope === 'docker',
    });
  }
  return { entries, duplicates };
}

function collectBackendEnvReads(dir, out = new Set()) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectBackendEnvReads(full, out);
    } else if (
      entry.isFile() &&
      entry.name.endsWith('.ts') &&
      !entry.name.endsWith('.spec.ts') &&
      entry.name !== 'env-registry.ts'
    ) {
      const content = fs.readFileSync(full, 'utf8');
      for (const m of content.matchAll(/process\.env\[['"]([A-Z][A-Z0-9_]+)['"]\]/g)) out.add(m[1]);
      for (const m of content.matchAll(/process\.env\.([A-Z][A-Z0-9_]+)/g)) out.add(m[1]);
    }
  }
  return out;
}

function extractDocumentedVars(markdown) {
  const vars = new Set();
  for (const line of markdown.split('\n')) {
    if (!line.startsWith('|')) continue;
    const cells = line.split('|').map((c) => c.trim());
    if (cells.length < 3) continue;
    const firstCol = cells[1];
    if (!firstCol || firstCol === 'Variável' || /^---/.test(firstCol)) continue;

    let prefix = '';
    const tokens = [...firstCol.matchAll(/`([A-Z0-9_]+)`/g)].map((m) => m[1]);
    for (const token of tokens) {
      if (token.startsWith('_')) {
        if (!prefix) throw new Error(`Shorthand ${token} had no preceding prefix in: ${firstCol}`);
        vars.add(`${prefix}${token}`);
      } else {
        vars.add(token);
        const parts = token.split('_');
        if (parts.length > 1) prefix = parts.slice(0, -1).join('_');
      }
    }

    const descCol = cells.slice(2).join(' ');
    for (const m of descCol.matchAll(/`(THINKER_[A-Z0-9_]+)`/g)) {
      if (!m[1].endsWith('_')) vars.add(m[1]);
    }
  }
  return vars;
}

export function checkEnvRegistry() {
  const errors = [];
  const { entries, duplicates } = parseRegistry(fs.readFileSync(REGISTRY_PATH, 'utf8'));
  if (duplicates.length > 0) {
    errors.push(`Duplicate entries in env-registry.ts: ${duplicates.join(', ')}`);
  }

  const codeVars = collectBackendEnvReads(BACKEND_SRC);
  const missingInRegistry = [...codeVars].filter((name) => !entries.has(name)).sort();
  if (missingInRegistry.length > 0) {
    errors.push(
      `Variables read in packages/backend/src/ but missing from env-registry.ts: ${missingInRegistry.join(', ')}`,
    );
  }

  const compose = fs.readFileSync(COMPOSE_PATH, 'utf8');
  const missingInCompose = [...entries.values()]
    .filter((e) => e.scope === 'docker' && !compose.includes(e.name))
    .map((e) => e.name)
    .sort();
  if (missingInCompose.length > 0) {
    errors.push(
      `Docker-scoped variables in env-registry.ts missing from docker/docker-compose.yml: ${missingInCompose.join(', ')}`,
    );
  }

  const docVars = extractDocumentedVars(fs.readFileSync(DOC_PATH, 'utf8'));
  const docMissingInRegistry = [...docVars].filter((name) => !entries.has(name)).sort();
  if (docMissingInRegistry.length > 0) {
    errors.push(
      `Variables documented in docs/usuario/configuracao.md but missing from env-registry.ts: ${docMissingInRegistry.join(', ')}`,
    );
  }

  const registryMissingInDoc = [...entries.values()]
    .filter((e) => e.documented && !docVars.has(e.name))
    .map((e) => e.name)
    .sort();
  if (registryMissingInDoc.length > 0) {
    errors.push(
      `Documented variables in env-registry.ts missing from docs/usuario/configuracao.md: ${registryMissingInDoc.join(', ')}`,
    );
  }

  return { errors, count: entries.size, codeCount: codeVars.size, docCount: docVars.size };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = checkEnvRegistry();
  if (result.errors.length > 0) {
    for (const err of result.errors) console.error(`ERROR: ${err}`);
    process.exit(1);
  }
  console.log(
    `OK: env-registry (${result.count} vars) matches backend code (${result.codeCount}), docker-compose.yml, and docs/usuario/configuracao.md (${result.docCount}).`,
  );
}
