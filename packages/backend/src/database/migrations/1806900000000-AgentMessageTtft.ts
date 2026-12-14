import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Time to first token per attempt (#756).
 *
 * `agent_messages.ttft_ms`: milliseconds from the provider request leaving
 * Thinker to the first SSE data event of its streamed answer. Null for a
 * JSON (non-streamed) answer and for every row written before this change.
 * Tokens per second are derived at query time from `output_tokens`,
 * `duration_ms` and `ttft_ms`, so nothing else is stored.
 *
 * Nullable with no default: a metadata-only change, no table rewrite, no
 * backfill. Idempotent, with a short `lock_timeout` so the ALTER fails fast
 * instead of queueing behind long transactions.
 */
export class AgentMessageTtft1806900000000 implements MigrationInterface {
  name = 'AgentMessageTtft1806900000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`SET LOCAL lock_timeout = '10s'`);
    await queryRunner.query(
      `ALTER TABLE "agent_messages" ADD COLUMN IF NOT EXISTS "ttft_ms" integer NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`SET LOCAL lock_timeout = '10s'`);
    await queryRunner.query(`ALTER TABLE "agent_messages" DROP COLUMN IF EXISTS "ttft_ms"`);
  }
}
