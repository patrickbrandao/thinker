import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Replaces the pending-attempt partial index on `agent_messages` so cancelled
 * attempts (which carry partial tokens and cost from interrupted streams) are
 * eligible for the `agent_usage_daily` rollup. Matches the raw analytics reads.
 *
 * Uses `transaction = false` and `CONCURRENTLY` so `agent_messages` is never
 * write-locked while the new index builds.
 */
export class IncludeCancelledInAgentUsageDailyIndex1808000000000 implements MigrationInterface {
  public readonly transaction = false;

  private static readonly OLD_INDEX = 'IDX_agent_messages_agent_usage_rollup_pending';
  private static readonly NEW_INDEX = 'IDX_agent_messages_agent_usage_rollup_pending_v2';

  private async indexIsInvalid(queryRunner: QueryRunner, name: string): Promise<boolean> {
    const rows = (await queryRunner.query(
      `SELECT NOT i.indisvalid AS invalid
         FROM pg_index i
         JOIN pg_class c ON c.oid = i.indexrelid
         JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = current_schema() AND c.relname = $1`,
      [name],
    )) as Array<{ invalid: boolean }>;
    return rows[0]?.invalid === true;
  }

  public async up(queryRunner: QueryRunner): Promise<void> {
    const { OLD_INDEX, NEW_INDEX } = IncludeCancelledInAgentUsageDailyIndex1808000000000;
    if (await this.indexIsInvalid(queryRunner, NEW_INDEX)) {
      await queryRunner.query(`DROP INDEX CONCURRENTLY IF EXISTS "${NEW_INDEX}"`);
    }
    await queryRunner.query(`
      CREATE INDEX CONCURRENTLY IF NOT EXISTS "${NEW_INDEX}"
        ON "agent_messages" ("timestamp", "id")
        WHERE "agent_usage_rolled_up_at" IS NULL
          AND ("status" IS NULL OR "status" <> 'pending')
          AND "tenant_id" IS NOT NULL
          AND "agent_id" IS NOT NULL
    `);
    await queryRunner.query(`DROP INDEX CONCURRENTLY IF EXISTS "${OLD_INDEX}"`);
    await queryRunner.query(`ANALYZE "agent_messages"`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const { OLD_INDEX, NEW_INDEX } = IncludeCancelledInAgentUsageDailyIndex1808000000000;
    if (await this.indexIsInvalid(queryRunner, OLD_INDEX)) {
      await queryRunner.query(`DROP INDEX CONCURRENTLY IF EXISTS "${OLD_INDEX}"`);
    }
    await queryRunner.query(`
      CREATE INDEX CONCURRENTLY IF NOT EXISTS "${OLD_INDEX}"
        ON "agent_messages" ("timestamp", "id")
        WHERE "agent_usage_rolled_up_at" IS NULL
          AND ("status" IS NULL OR "status" NOT IN ('pending', 'cancelled'))
          AND "tenant_id" IS NOT NULL
          AND "agent_id" IS NOT NULL
    `);
    await queryRunner.query(`DROP INDEX CONCURRENTLY IF EXISTS "${NEW_INDEX}"`);
    await queryRunner.query(`ANALYZE "agent_messages"`);
  }
}
