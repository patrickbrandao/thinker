const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');

describe('scripts/sync-docs-from-code.mjs', () => {
  it('passes --check on the repository documentation', () => {
    const res = spawnSync(
      process.execPath,
      [path.join(__dirname, 'sync-docs-from-code.mjs'), '--check'],
      { cwd: ROOT, encoding: 'utf8' },
    );
    assert.equal(res.status, 0, res.stderr + res.stdout);
    assert.match(res.stdout, /generated doc snippets in sync/);
  });

  it('detects drift when a generated snippet does not match code constants', async () => {
    const mod = await import('./sync-docs-from-code.mjs');
    const generators = mod.buildGenerators(ROOT);

    assert.equal(generators['max-fallbacks'], String(mod.readMaxFallbacks(ROOT)));
    assert.equal(generators['local-port:llamacpp'], '9931');
    assert.match(generators.subscriptions, /NousResearch/);
    assert.match(generators.subscriptions, /OpenCode Console/);

    const stale = 'Up to <!-- gen:max-fallbacks -->5<!-- /gen:max-fallbacks --> fallbacks.';
    const { next, unknown } = mod.syncContent(stale, generators);
    assert.deepEqual(unknown, []);
    assert.notEqual(next, stale);
    assert.equal(
      next,
      `Up to <!-- gen:max-fallbacks -->${generators['max-fallbacks']}<!-- /gen:max-fallbacks --> fallbacks.`,
    );
  });
});
