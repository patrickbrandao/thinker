import { MigrationInterface, QueryRunner } from 'typeorm';

export class SystemOneDecisionSupport1806600000000 implements MigrationInterface {
  name = 'SystemOneDecisionSupport1806600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "agent_messages" ALTER COLUMN "cost_usd" TYPE numeric(16, 10)`,
    );
    await queryRunner.query(
      `ALTER TABLE "agent_messages" ADD COLUMN IF NOT EXISTS "decision_metadata" jsonb NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "agent_usage_daily" ALTER COLUMN "cost_usd" TYPE numeric(22, 10)`,
    );
    await queryRunner.query(
      `ALTER TABLE "custom_providers" ADD COLUMN IF NOT EXISTS "decision_api_format" varchar NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "custom_providers" ADD COLUMN IF NOT EXISTS "decision_path" varchar NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "virtual_models" ADD COLUMN IF NOT EXISTS "decision_emulation_enabled" boolean NOT NULL DEFAULT false`,
    );
    await queryRunner.query(
      `ALTER TABLE "virtual_models" ADD COLUMN IF NOT EXISTS "decision_escalation_policy" jsonb NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "virtual_models" DROP COLUMN IF EXISTS "decision_escalation_policy"`,
    );
    await queryRunner.query(
      `ALTER TABLE "virtual_models" DROP COLUMN IF EXISTS "decision_emulation_enabled"`,
    );
    await queryRunner.query(`ALTER TABLE "custom_providers" DROP COLUMN IF EXISTS "decision_path"`);
    await queryRunner.query(
      `ALTER TABLE "custom_providers" DROP COLUMN IF EXISTS "decision_api_format"`,
    );
    await queryRunner.query(
      `ALTER TABLE "agent_usage_daily" ALTER COLUMN "cost_usd" TYPE numeric(20, 8)`,
    );
    await queryRunner.query(
      `ALTER TABLE "agent_messages" DROP COLUMN IF EXISTS "decision_metadata"`,
    );
    await queryRunner.query(
      `ALTER TABLE "agent_messages" ALTER COLUMN "cost_usd" TYPE numeric(10, 6)`,
    );
  }
}
