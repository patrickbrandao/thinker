import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Per-connection degenerate stream (loop) guard (#766).
 *
 * `tenant_providers.stream_loop_guard`: when true, the stream writer watches
 * the generated text of this connection's streams and ends the stream cleanly
 * once the same passage repeats in a loop. Off by default.
 *
 * NOT NULL with a constant default is metadata-only on PostgreSQL 11+ (no
 * table rewrite). Idempotent, with a short `lock_timeout`.
 */
export class StreamLoopGuard1806900000003 implements MigrationInterface {
  name = 'StreamLoopGuard1806900000003';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`SET LOCAL lock_timeout = '10s'`);
    await queryRunner.query(
      `ALTER TABLE "tenant_providers" ADD COLUMN IF NOT EXISTS "stream_loop_guard" boolean NOT NULL DEFAULT false`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`SET LOCAL lock_timeout = '10s'`);
    await queryRunner.query(
      `ALTER TABLE "tenant_providers" DROP COLUMN IF EXISTS "stream_loop_guard"`,
    );
  }
}
