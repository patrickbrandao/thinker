import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Partial indexes covering only rows that still carry unstripped log payloads
 * (`request_headers`, `request_params`, `timeline`, or `caller_attribution`)
 * ordered by `timestamp`. The nightly retention sweep uses these with a
 * sargable minimum-retention upper bound so each 5000-row batch scans only the
 * oldest remaining unstripped rows instead of sequentially scanning the whole
 * `requests` and `agent_messages` tables.
 */
export class AddLogRetentionPartialIndexes1808200000000 implements MigrationInterface {
  name = 'AddLogRetentionPartialIndexes1808200000000';
  transaction = false;

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE INDEX CONCURRENTLY IF NOT EXISTS "IDX_requests_logs_unstripped"
        ON "requests" ("timestamp")
        WHERE "request_headers" IS NOT NULL
           OR "request_params" IS NOT NULL
           OR "timeline" IS NOT NULL
           OR "caller_attribution" IS NOT NULL
    `);
    await queryRunner.query(`
      CREATE INDEX CONCURRENTLY IF NOT EXISTS "IDX_agent_messages_logs_unstripped"
        ON "agent_messages" ("timestamp")
        WHERE "request_headers" IS NOT NULL
           OR "request_params" IS NOT NULL
           OR "caller_attribution" IS NOT NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX CONCURRENTLY IF EXISTS "IDX_agent_messages_logs_unstripped"`,
    );
    await queryRunner.query(`DROP INDEX CONCURRENTLY IF EXISTS "IDX_requests_logs_unstripped"`);
  }
}
