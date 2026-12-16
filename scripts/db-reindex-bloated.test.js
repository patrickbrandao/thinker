const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SCRIPT = path.resolve(__dirname, 'db-reindex-bloated.sh');

function withFakePsql(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'thinker-reindex-test-'));
  const logFile = path.join(dir, 'psql.log');
  const fakePsql = path.join(dir, 'fake-psql.sh');
  fs.writeFileSync(
    fakePsql,
    `#!/usr/bin/env bash
printf '%s\\n' "$*" >> "${logFile}"
case "$*" in
  *"current_database()"*)
    echo "thinker_prod|10.0.0.5|PostgreSQL 18.2 on x86_64"
    ;;
  *"NOT indisvalid"*)
    echo ""
    ;;
  *"pg_stat_activity"*)
    echo ""
    ;;
  *"pg_relation_size"*)
    echo "10485760"
    ;;
  *"pg_stat_statements"*)
    echo "0 0"
    ;;
esac
`,
    { mode: 0o755 },
  );
  try {
    fn({ fakePsql, logFile });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

describe('scripts/db-reindex-bloated.sh target confirmation', () => {
  it('prints target identity and exits without reindexing when neither --yes nor CONFIRM_DB is given', () => {
    withFakePsql(({ fakePsql, logFile }) => {
      const res = spawnSync('bash', [SCRIPT, 'IDX_requests_pending'], {
        env: {
          ...process.env,
          DATABASE_URL: 'postgresql://user:secret@db.internal:5432/thinker_prod',
          PSQL: fakePsql,
          CONFIRM_DB: '',
        },
        encoding: 'utf8',
      });
      assert.notEqual(res.status, 0);
      assert.match(res.stdout, /TARGET: database=thinker_prod server=10\.0\.0\.5 version=PostgreSQL 18\.2/);
      assert.match(res.stdout, /--yes/);
      assert.match(res.stdout, /CONFIRM_DB=thinker_prod/);
      const sqlLog = fs.readFileSync(logFile, 'utf8');
      assert.doesNotMatch(sqlLog, /REINDEX INDEX CONCURRENTLY/);
    });
  });

  it('aborts without reindexing when CONFIRM_DB does not match current_database()', () => {
    withFakePsql(({ fakePsql, logFile }) => {
      const res = spawnSync('bash', [SCRIPT, 'IDX_requests_pending'], {
        env: {
          ...process.env,
          DATABASE_URL: 'postgresql://user:secret@db.internal:5432/thinker_prod',
          PSQL: fakePsql,
          CONFIRM_DB: 'thinker_staging',
        },
        encoding: 'utf8',
      });
      assert.notEqual(res.status, 0);
      assert.match(res.stdout, /does not match target database 'thinker_prod'/);
      const sqlLog = fs.readFileSync(logFile, 'utf8');
      assert.doesNotMatch(sqlLog, /REINDEX INDEX CONCURRENTLY/);
    });
  });

  it('proceeds when --yes or matching CONFIRM_DB is supplied', () => {
    withFakePsql(({ fakePsql, logFile }) => {
      const resYes = spawnSync('bash', [SCRIPT, '--yes', 'IDX_requests_pending'], {
        env: {
          ...process.env,
          DATABASE_URL: 'postgresql://user:secret@db.internal:5432/thinker_prod',
          PSQL: fakePsql,
          GUARD_INTERVAL: '60',
        },
        encoding: 'utf8',
      });
      assert.equal(resYes.status, 0, resYes.stderr + resYes.stdout);
      const sqlLog = fs.readFileSync(logFile, 'utf8');
      assert.match(sqlLog, /REINDEX INDEX CONCURRENTLY "IDX_requests_pending"/);
    });

    withFakePsql(({ fakePsql, logFile }) => {
      const resConfirm = spawnSync('bash', [SCRIPT, 'IDX_requests_pending'], {
        env: {
          ...process.env,
          DATABASE_URL: 'postgresql://user:secret@db.internal:5432/thinker_prod',
          PSQL: fakePsql,
          CONFIRM_DB: 'thinker_prod',
          GUARD_INTERVAL: '60',
        },
        encoding: 'utf8',
      });
      assert.equal(resConfirm.status, 0, resConfirm.stderr + resConfirm.stdout);
      const sqlLog = fs.readFileSync(logFile, 'utf8');
      assert.match(sqlLog, /REINDEX INDEX CONCURRENTLY "IDX_requests_pending"/);
    });
  });
});
