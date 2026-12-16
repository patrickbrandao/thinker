'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const SHIP_SH = path.resolve(__dirname, 'ship.sh');

test('scripts/ship.sh passes bash syntax check', () => {
  execFileSync('bash', ['-n', SHIP_SH], { stdio: 'pipe' });
});

test('scripts/ship.sh builds per-arch digests with local cache before pushing main/tag and assembles manifest via imagetools', () => {
  const src = fs.readFileSync(SHIP_SH, 'utf8');
  const code = src
    .split('\n')
    .filter((line) => !line.trim().startsWith('#'))
    .join('\n');

  // Sequential per-arch build by digest with local cache and --pull (no --no-cache).
  assert.doesNotMatch(code, /--no-cache/);
  assert.match(code, /--pull/);
  assert.match(code, /push-by-digest=true/);
  assert.match(code, /--cache-from/);
  assert.match(code, /\$\{cache_from_args\[@\]\+"?\$\{cache_from_args\[@\]\}"?\}/);
  assert.match(code, /--cache-to/);
  assert.match(code, /build_arch_digest amd64/);
  assert.match(code, /build_arch_digest arm64/);

  const amd64Pos = code.indexOf('amd64_digest=$(build_arch_digest amd64)');
  const arm64Pos = code.indexOf('arm64_digest=$(build_arch_digest arm64)');
  const pushMainPos = code.indexOf('git push -q origin HEAD:refs/heads/main');
  const pushTagPos = code.indexOf('git push -q origin "refs/tags/v$ver"');
  const imagetoolsPos = code.indexOf('docker buildx imagetools create');
  const releasePos = code.indexOf('gh release create');

  assert.ok(amd64Pos > 0 && arm64Pos > amd64Pos, 'amd64 and arm64 must build sequentially');
  assert.ok(
    arm64Pos < pushMainPos,
    'per-arch digest builds must complete before pushing main',
  );
  assert.ok(pushMainPos < pushTagPos, 'main must land before pushing the version tag');
  assert.ok(
    pushTagPos < imagetoolsPos,
    'multi-arch manifest tags must be assembled after pushing tag',
  );
  assert.ok(
    imagetoolsPos < releasePos,
    'GitHub release must be created only after manifest publish',
  );
});
