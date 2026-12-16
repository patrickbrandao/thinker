const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');

function extractPostgresImages(relPath) {
  const content = fs.readFileSync(path.join(ROOT, relPath), 'utf8');
  return [...content.matchAll(/postgres:18-alpine(?:@sha256:[a-f0-9]{64})?/g)].map((m) => m[0]);
}

describe('PostgreSQL image and digest single source of truth', () => {
  const composeContent = fs.readFileSync(path.join(ROOT, 'docker/docker-compose.yml'), 'utf8');
  const canonicalMatch = composeContent.match(
    /^\s*image:\s*(postgres:18-alpine@sha256:[a-f0-9]{64})/m,
  );
  assert.ok(canonicalMatch, 'docker/docker-compose.yml must pin postgres:18-alpine with a sha256 digest');
  const CANONICAL = canonicalMatch[1];

  const PINNED_FILES = [
    '.github/workflows/ci.yml',
    'deploy/coolify/docker-compose.yml',
    'deploy/apple-containers/start.sh',
    'deploy/stress/opt/thinker/docker-compose.yml',
  ];

  for (const relPath of PINNED_FILES) {
    it(`${relPath} matches the digest pinned in docker/docker-compose.yml`, () => {
      const images = extractPostgresImages(relPath).filter((img) => img.includes('@sha256:') || !relPath.endsWith('.sh'));
      assert.ok(images.length > 0, `expected a postgres:18-alpine reference in ${relPath}`);
      for (const img of images) {
        assert.equal(img, CANONICAL, `${relPath} has ${img}, expected ${CANONICAL}`);
      }
    });
  }

  it('packages/backend/scripts/test-e2e-docker.mjs derives the image from docker/docker-compose.yml', () => {
    const src = fs.readFileSync(path.join(ROOT, 'packages/backend/scripts/test-e2e-docker.mjs'), 'utf8');
    assert.match(src, /docker\/docker-compose\.yml/);
    assert.doesNotMatch(src, /@sha256:[a-f0-9]{64}/, 'test-e2e-docker.mjs should not duplicate the digest');
  });

  it('sim/lib.sh resolves SIM_PG_IMAGE to the exact digest in docker/docker-compose.yml', () => {
    const res = spawnSync(
      'bash',
      ['-c', 'source sim/lib.sh && printf "%s" "$SIM_PG_IMAGE"'],
      { cwd: ROOT, env: { ...process.env, THINKER_SIM_PG_IMAGE: '' }, encoding: 'utf8' },
    );
    assert.equal(res.status, 0, res.stderr);
    assert.equal(res.stdout, CANONICAL);
  });
});
