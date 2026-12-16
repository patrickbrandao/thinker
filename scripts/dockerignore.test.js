'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const lines = fs
  .readFileSync(path.join(ROOT, '.dockerignore'), 'utf8')
  .split(/\r?\n/)
  .map((l) => l.trim())
  .filter((l) => l && !l.startsWith('#'));

test('.dockerignore excludes nested secrets and build artifacts across workspaces', () => {
  for (const required of [
    '**/node_modules',
    '**/dist',
    '**/.turbo',
    '**/.env*',
    '!**/.env.example',
    '**/*.tsbuildinfo',
  ]) {
    assert.ok(lines.includes(required), `.dockerignore must include "${required}"`);
  }
  assert.ok(
    lines.indexOf('**/.env*') < lines.indexOf('!**/.env.example'),
    '!**/.env.example must come after **/.env*',
  );
});
