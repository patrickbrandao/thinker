import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Per-route param fit (ADR 0004, section 7, amendment of 2026-11-28).
 * - `virtual_models.capability_mode`: `adapt` fits the body to each route,
 *   `require` skips routes lacking a capability the request uses.
 * - `virtual_models.effort_fit`: which supported effort a missing level
 *   becomes (`nearest`, `down`, `up`).
 * - `agent_messages.param_adjustments`: what the fit changed on the attempt
 *   (`effort xhigh→high`, `thinking removed`), shown in the message detail.
 *
 * Existing virtual models keep today's behaviour with the defaults.
 */
export class ParamFit1806500000000 implements MigrationInterface {
  name = 'ParamFit1806500000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "virtual_models" ADD COLUMN IF NOT EXISTS "capability_mode" varchar NOT NULL DEFAULT 'adapt'`,
    );
    await queryRunner.query(
      `ALTER TABLE "virtual_models" ADD COLUMN IF NOT EXISTS "effort_fit" varchar NOT NULL DEFAULT 'nearest'`,
    );
    await queryRunner.query(
      `ALTER TABLE "agent_messages" ADD COLUMN IF NOT EXISTS "param_adjustments" jsonb`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "agent_messages" DROP COLUMN IF EXISTS "param_adjustments"`,
    );
    await queryRunner.query(`ALTER TABLE "virtual_models" DROP COLUMN IF EXISTS "effort_fit"`);
    await queryRunner.query(`ALTER TABLE "virtual_models" DROP COLUMN IF EXISTS "capability_mode"`);
  }
}
