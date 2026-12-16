import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Autovacuum and TOAST compression tuning for `provider_attempt_recordings`.
 *
 * Recordings are the largest table in the database and churn ~1/30 of their
 * rows per day under retention purging. With PostgreSQL's default
 * `autovacuum_vacuum_scale_factor` (0.2), dead heap and TOAST tuples accumulate
 * for days before autovacuum runs. Lowering the scale factor to 0.02 with a
 * 5,000-row floor matches the tuning applied to `requests` and `agent_messages`
 * in `1802400000000-TuneFactTableAutovacuum`.
 *
 * Switching `payload` TOAST compression to `lz4` only affects newly written
 * rows (no table rewrite) and improves both write throughput and read latency
 * on large JSONB payloads. If a PostgreSQL build lacks LZ4 support, the DO
 * block skips the compression change instead of failing startup.
 */
export class TuneProviderAttemptRecordingsStorage1808300000000 implements MigrationInterface {
  name = 'TuneProviderAttemptRecordingsStorage1808300000000';

  private static readonly AUTOVACUUM_SETTINGS = [
    'autovacuum_vacuum_scale_factor = 0.02',
    'autovacuum_vacuum_threshold = 5000',
  ] as const;

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "provider_attempt_recordings" SET (${TuneProviderAttemptRecordingsStorage1808300000000.AUTOVACUUM_SETTINGS.join(', ')})`,
    );
    await queryRunner.query(`
      DO $$
      BEGIN
        ALTER TABLE "provider_attempt_recordings" ALTER COLUMN "payload" SET COMPRESSION lz4;
      EXCEPTION WHEN feature_not_supported THEN
        RAISE NOTICE 'PostgreSQL build does not support lz4 TOAST compression; keeping default for provider_attempt_recordings.payload';
      END $$;
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const names = TuneProviderAttemptRecordingsStorage1808300000000.AUTOVACUUM_SETTINGS.map(
      (s) => s.split(' = ')[0],
    );
    await queryRunner.query(
      `ALTER TABLE "provider_attempt_recordings" RESET (${names.join(', ')})`,
    );
    await queryRunner.query(
      `ALTER TABLE "provider_attempt_recordings" ALTER COLUMN "payload" SET COMPRESSION default`,
    );
  }
}
