'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const DEPLOY_DIR = path.join(ROOT, 'deploy');

test('every deploy/*/TUTORIAL.md documents the mandatory setup token / THINKER_SETUP_TOKEN', () => {
  const dirs = fs
    .readdirSync(DEPLOY_DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();
  const tutorials = dirs
    .map((name) => path.join(DEPLOY_DIR, name, 'TUTORIAL.md'))
    .filter((file) => fs.existsSync(file));

  assert.ok(tutorials.length >= 9, `expected >=9 deploy tutorials, found ${tutorials.length}`);
  for (const file of tutorials) {
    const content = fs.readFileSync(file, 'utf8');
    const rel = path.relative(ROOT, file);
    assert.match(content, /setup token/i, `${rel} must explain the one-time setup token`);
    assert.match(content, /THINKER_SETUP_TOKEN/, `${rel} must mention THINKER_SETUP_TOKEN`);
  }
});
