'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const INSTALL_SH = path.join(ROOT, 'docker/install.sh');

test('docker/install.sh passes bash syntax check', () => {
  execFileSync('bash', ['-n', INSTALL_SH], { stdio: 'pipe' });
});

test('docker/install.sh creates .env under umask 077 / 0600 before downloading secrets template', () => {
  const src = fs.readFileSync(INSTALL_SH, 'utf8');
  const umaskIdx = src.indexOf('umask 077');
  const curlEnvIdx = src.indexOf('curl -sSLf "$REPO_RAW/.env.example" -o "$ENV_PATH"');
  assert.ok(umaskIdx !== -1, 'expected umask 077 before creating .env');
  assert.ok(curlEnvIdx !== -1, 'expected .env.example curl command');
  assert.ok(umaskIdx < curlEnvIdx, 'umask 077 must precede downloading .env.example into .env');
});

test('docker/install.sh --upgrade tags previous image for rollback and supports pre-upgrade pg_dump (--no-backup)', () => {
  const src = fs.readFileSync(INSTALL_SH, 'utf8');
  assert.match(src, /--no-backup\)/);
  assert.match(src, /docker tag "\$prev_image_id" "tmsoftbrasil\/thinker:\$\{ROLLBACK_TAG\}"/);
  assert.match(src, /THINKER_VERSION="\$ROLLBACK_TAG" docker compose up -d/);
  assert.match(src, /pg_dump -U thinker -d thinker -Fc/);
  assert.match(src, /Database migrations are NOT reverted automatically/);
});
