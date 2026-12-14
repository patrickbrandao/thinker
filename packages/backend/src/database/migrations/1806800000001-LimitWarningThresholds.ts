import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Percent warnings on limit rules (#765). `notification_rules.warning_thresholds`
 * holds whole percentages of the rule's threshold (50, 80, 100…); each one is
 * sent once per period through `limit.alert` and deduped in `notification_logs`
 * with `alert_type = 'warn<percent>'`, which fits the existing varchar(8) and
 * unique index.
 *
 * Existing rules get an empty list, so they behave as before.
 */
export class LimitWarningThresholds1806800000001 implements MigrationInterface {
  name = 'LimitWarningThresholds1806800000001';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "notification_rules" ADD COLUMN IF NOT EXISTS "warning_thresholds" jsonb NOT NULL DEFAULT '[]'::jsonb`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DELETE FROM "notification_logs" WHERE "alert_type" LIKE 'warn%'`);
    await queryRunner.query(
      `ALTER TABLE "notification_rules" DROP COLUMN IF EXISTS "warning_thresholds"`,
    );
  }
}
