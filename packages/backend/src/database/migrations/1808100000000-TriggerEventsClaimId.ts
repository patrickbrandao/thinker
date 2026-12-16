import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Adds a per-claim ownership token (`claim_id`) to `trigger_events` so a slow
 * worker whose lease expired cannot overwrite the status of an event that was
 * already reclaimed by another replica.
 */
export class TriggerEventsClaimId1808100000000 implements MigrationInterface {
  name = 'TriggerEventsClaimId1808100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "trigger_events"
        ADD COLUMN IF NOT EXISTS "claim_id" varchar DEFAULT NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "trigger_events"
        DROP COLUMN IF EXISTS "claim_id"
    `);
  }
}
