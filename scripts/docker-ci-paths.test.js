const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const DOCKER_WF = path.join(ROOT, '.github/workflows/docker.yml');
const SMOKE_WF = path.join(ROOT, '.github/workflows/docker-smoke.yml');

function readPullRequestPaths(workflowPath) {
  const text = fs.readFileSync(workflowPath, 'utf8');
  const match = text.match(/pull_request:\s*\n\s*branches:[^\n]*\n\s*paths:\s*\n((?:\s*-\s*[^\n]+\n)+)/);
  assert.ok(match, `Could not parse on.pull_request.paths in ${path.basename(workflowPath)}`);
  return match[1]
    .split('\n')
    .map((line) => line.replace(/^\s*-\s*/, '').replace(/^["']|["']$/g, '').trim())
    .filter(Boolean);
}

describe('Docker CI workflow path filters and image verification (127)', () => {
  const REQUIRED_IMAGE_INPUTS = [
    'docker/Dockerfile',
    'docker/pricing-snapshot.mjs',
    'docker/third-party-notices.mjs',
    'LICENSE',
    'packages/cli/**',
    'packages/backend/**',
    'packages/frontend/**',
    'packages/shared/**',
  ];

  for (const wfPath of [DOCKER_WF, SMOKE_WF]) {
    it(`${path.basename(wfPath)} triggers on every Dockerfile input path`, () => {
      const paths = new Set(readPullRequestPaths(wfPath));
      const missing = REQUIRED_IMAGE_INPUTS.filter((p) => !paths.has(p));
      assert.deepEqual(missing, []);
    });
  }

  it('docker.yml verifies the bundled thinker CLI with --version', () => {
    const text = fs.readFileSync(DOCKER_WF, 'utf8');
    assert.match(text, /docker run --rm thinker:ci thinker --version/);
  });
});
