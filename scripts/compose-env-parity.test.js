'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const DOC_PATH = path.join(ROOT, 'docs/usuario/configuracao.md');
const COMPOSE_PATH = path.join(ROOT, 'docker/docker-compose.yml');

/**
 * Extracts every documented environment variable name from the markdown tables
 * in `docs/usuario/configuracao.md` (including `_SUFFIX` shorthands and
 * explicit `THINKER_LIVE_CONTEXT_*` mentions in descriptions).
 */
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
        assert.ok(prefix, `Shorthand ${token} had no preceding prefix in: ${firstCol}`);
        vars.add(`${prefix}${token}`);
      } else {
        vars.add(token);
        const parts = token.split('_');
        if (parts.length > 1) prefix = parts.slice(0, -1).join('_');
      }
    }

    // Also pick up explicit THINKER_* env names listed in the description cell (e.g. THINKER_LIVE_CONTEXT_*).
    const descCol = cells.slice(2).join(' ');
    for (const m of descCol.matchAll(/`(THINKER_[A-Z0-9_]+)`/g)) {
      if (!m[1].endsWith('_')) vars.add(m[1]);
    }
  }
  return vars;
}

test('every env var documented in docs/usuario/configuracao.md is referenced by docker/docker-compose.yml', () => {
  const doc = fs.readFileSync(DOC_PATH, 'utf8');
  const compose = fs.readFileSync(COMPOSE_PATH, 'utf8');

  const documented = extractDocumentedVars(doc);
  assert.ok(documented.size >= 50, `expected >=50 documented vars, found ${documented.size}`);

  const missing = [...documented].filter((name) => !compose.includes(name));
  assert.deepEqual(
    missing,
    [],
    `Variables documented in docs/usuario/configuracao.md but missing from docker/docker-compose.yml: ${missing.join(', ')}`,
  );
});

test('env-registry.ts matches backend code, docker-compose.yml, and docs/usuario/configuracao.md', async () => {
  const { checkEnvRegistry } = await import('./check-env-registry.mjs');
  const result = checkEnvRegistry();
  assert.deepEqual(result.errors, []);
  assert.ok(result.count >= 100);
});
