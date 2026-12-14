import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * ADR 0018: complexity routing (the simple/standard/complex/reasoning tiers)
 * and specificity routing (task categories) are removed. `auto` always uses
 * the Default tier, so only its rows stay: the other tier rows, the task
 * category table, the per-harness flag, the per-message category columns and
 * the model params scoped to the removed slots go away. Not reversible: the
 * down migration only restores the empty shape.
 */
export class RemoveComplexityAndSpecificityRouting1807100000000 implements MigrationInterface {
  name = 'RemoveComplexityAndSpecificityRouting1807100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DELETE FROM "tier_assignments" WHERE "tier" <> 'default'`);
    await queryRunner.query(
      `DELETE FROM "agent_model_params"
        WHERE "scope_key" LIKE 'specificity:%'
           OR "scope_key" IN ('tier:simple', 'tier:standard', 'tier:complex', 'tier:reasoning')`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "specificity_assignments"`);
    await queryRunner.query(
      `ALTER TABLE "agents" DROP COLUMN IF EXISTS "complexity_routing_enabled"`,
    );
    await queryRunner.query(
      `ALTER TABLE "agent_messages" DROP COLUMN IF EXISTS "specificity_miscategorized"`,
    );
    await queryRunner.query(
      `ALTER TABLE "agent_messages" DROP COLUMN IF EXISTS "specificity_category"`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "agent_messages" ADD COLUMN IF NOT EXISTS "specificity_category" varchar NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "agent_messages" ADD COLUMN IF NOT EXISTS "specificity_miscategorized" boolean NOT NULL DEFAULT false`,
    );
    await queryRunner.query(
      `ALTER TABLE "agents" ADD COLUMN IF NOT EXISTS "complexity_routing_enabled" boolean NOT NULL DEFAULT false`,
    );
  }
}
