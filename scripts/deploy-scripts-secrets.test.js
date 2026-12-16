const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const test = require('node:test');

const root = join(__dirname, '..');

test('deploy/fly/deploy.sh pipes secrets via fly secrets import (never argv)', () => {
  const src = readFileSync(join(root, 'deploy/fly/deploy.sh'), 'utf8');
  assert.match(src, /fly secrets import/);
  assert.doesNotMatch(src, /fly secrets set/);
});

test('deploy/apple-containers/start.sh passes secrets via --env-file and stdin, never argv', () => {
  const src = readFileSync(join(root, 'deploy/apple-containers/start.sh'), 'utf8');
  assert.match(src, /--env-file "\$pg_env"/);
  assert.match(src, /--env-file "\$app_env"/);
  for (const forbidden of [
    '--env POSTGRES_PASSWORD=',
    '--env PGPASSWORD=',
    '--env BETTER_AUTH_SECRET=',
    '--env THINKER_ENCRYPTION_KEY=',
    '--env DATABASE_URL=',
  ]) {
    assert.equal(src.includes(forbidden), false, `unexpected secret in argv: ${forbidden}`);
  }
});

test('scripts/db-reindex-bloated.sh extracts password from DATABASE_URL into PGPASSWORD', () => {
  const src = readFileSync(join(root, 'scripts/db-reindex-bloated.sh'), 'utf8');
  assert.doesNotMatch(src, /\$PSQL "\$DATABASE_URL"/);
  // Exercise split_db_url directly in bash to verify percent-decoding and argv hygiene.
  const fnMatch = src.match(/split_db_url\(\) \{[\s\S]*?\n\}/);
  assert.ok(fnMatch, 'split_db_url function must exist');
  const output = execFileSync(
    'bash',
    [
      '-c',
      `${fnMatch[0]}\nsplit_db_url 'postgresql://thinker:p%40ss%3A123@db.internal:5432/thinker?sslmode=require'\nprintf '%s\\n%s\\n' "$SAFE_DATABASE_URL" "$PGPASSWORD"`,
    ],
    { encoding: 'utf8' },
  );
  const [safeUrl, pgPassword] = output.trimEnd().split('\n');
  assert.equal(safeUrl, 'postgresql://thinker@db.internal:5432/thinker?sslmode=require');
  assert.equal(pgPassword, 'p@ss:123');
});
