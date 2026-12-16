import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Shipped migrations up to this timestamp are immutable; the lint rule applies
 * to every new migration added after it.
 */
const CUTOFF_TIMESTAMP = 1807900000000;
const HOT_TABLES = ['agent_messages', 'requests', 'provider_attempt_recordings'] as const;

const CREATE_INDEX_ON_HOT_TABLE = new RegExp(
  String.raw`CREATE\s+(?:UNIQUE\s+)?INDEX\s+(?!CONCURRENTLY\b)[\s\S]*?\bON\s+(?:public\.)?"?(?:${HOT_TABLES.join('|')})"?\b`,
  'i',
);
const CONCURRENT_INDEX_ON_HOT_TABLE = new RegExp(
  String.raw`CREATE\s+(?:UNIQUE\s+)?INDEX\s+CONCURRENTLY\b[\s\S]*?\bON\s+(?:public\.)?"?(?:${HOT_TABLES.join('|')})"?\b`,
  'i',
);
const HAS_TRANSACTION_FALSE = /\btransaction\s*=\s*false\b/;
const HAS_LOCK_TIMEOUT = /\bSET\s+(?:LOCAL\s+)?lock_timeout\b/i;

function lintMigrationSource(file: string, source: string): string[] {
  const issues: string[] = [];
  if (CREATE_INDEX_ON_HOT_TABLE.test(source) && !HAS_LOCK_TIMEOUT.test(source)) {
    issues.push(
      `${file}: CREATE INDEX on hot table (${HOT_TABLES.join('/')}) must use CONCURRENTLY with \`transaction = false\` (or set lock_timeout).`,
    );
  }
  if (CONCURRENT_INDEX_ON_HOT_TABLE.test(source) && !HAS_TRANSACTION_FALSE.test(source)) {
    issues.push(
      `${file}: CREATE INDEX CONCURRENTLY requires \`transaction = false\` on the migration class.`,
    );
  }
  return issues;
}

describe('hot-table migration lock lint', () => {
  it('enforces CONCURRENTLY + transaction = false (or lock_timeout) on new hot-table index migrations', () => {
    const dir = join(__dirname, 'migrations');
    const files = readdirSync(dir).filter(
      (file) => /^\d+-.+\.ts$/.test(file) && !file.endsWith('.spec.ts'),
    );

    const violations: string[] = [];
    for (const file of files) {
      const ts = Number(file.split('-')[0]);
      if (!Number.isFinite(ts) || ts <= CUTOFF_TIMESTAMP) continue;
      const source = readFileSync(join(dir, file), 'utf8');
      violations.push(...lintMigrationSource(file, source));
    }

    expect(violations).toEqual([]);
  });

  it('rejects a new migration that creates a non-concurrent index on requests without lock_timeout', () => {
    const bad = `
      export class BadIndex1809900000000 {
        async up(qr) {
          await qr.query('CREATE INDEX IF NOT EXISTS "IDX_requests_foo" ON "requests" ("foo")');
        }
      }
    `;
    expect(lintMigrationSource('1809900000000-BadIndex.ts', bad)).toHaveLength(1);
  });

  it('rejects CREATE INDEX CONCURRENTLY when transaction = false is missing', () => {
    const missingTx = `
      export class MissingTx1809900000000 {
        async up(qr) {
          await qr.query('CREATE INDEX CONCURRENTLY IF NOT EXISTS "IDX_am_foo" ON "agent_messages" ("foo")');
        }
      }
    `;
    expect(lintMigrationSource('1809900000000-MissingTx.ts', missingTx)).toHaveLength(1);
  });

  it('accepts CREATE INDEX CONCURRENTLY with transaction = false on hot tables', () => {
    const good = `
      export class GoodIndex1809900000000 {
        transaction = false;
        async up(qr) {
          await qr.query('CREATE INDEX CONCURRENTLY IF NOT EXISTS "IDX_am_foo" ON "agent_messages" ("foo")');
        }
      }
    `;
    expect(lintMigrationSource('1809900000000-GoodIndex.ts', good)).toEqual([]);
  });

  it('rejects a non-concurrent index on provider_attempt_recordings without lock_timeout', () => {
    const bad = `
      export class BadRecIndex1809900000000 {
        async up(qr) {
          await qr.query('CREATE INDEX IF NOT EXISTS "IDX_rec_foo" ON "provider_attempt_recordings" ("created_at")');
        }
      }
    `;
    expect(lintMigrationSource('1809900000000-BadRecIndex.ts', bad)).toHaveLength(1);
  });
});
