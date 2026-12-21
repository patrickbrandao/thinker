const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');

describe('documentation links and anchors checker', () => {
  it('passes across all tracked repository documentation files', () => {
    const res = spawnSync(process.execPath, [path.join(__dirname, 'check-doc-links.mjs')], {
      cwd: ROOT,
      encoding: 'utf8',
    });
    assert.equal(res.status, 0, res.stderr + res.stdout);
    assert.match(res.stdout, /doc links verified/);
  });

  it('extracts GitHub-compatible heading anchors and strips fenced code blocks', async () => {
    const mod = await import('./check-doc-links.mjs');
    assert.equal(mod.slugifyHeading('Primeiro acesso: o token de setup'), 'primeiro-acesso-o-token-de-setup');
    assert.equal(mod.slugifyHeading('O modelo `auto` e o tier Default'), 'o-modelo-auto-e-o-tier-default');
    assert.equal(mod.slugifyHeading('6. Código x docs'), '6-código-x-docs');

    const anchors = mod.extractAnchors(
      '# Title\n\n```md\n## Not a heading\n```\n\n## Real Heading\n## Real Heading\n',
    );
    assert.ok(anchors.has('title'));
    assert.ok(anchors.has('real-heading'));
    assert.ok(anchors.has('real-heading-1'));
    assert.ok(!anchors.has('not-a-heading'));
  });
});
