import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * `agent_messages.cost_estimated`: the attempt's cost was priced from the base
 * model's rate because the serving host had no price of its own (#763).
 * Existing rows keep `false`.
 */
export class CostEstimated1806800000000 implements MigrationInterface {
  name = 'CostEstimated1806800000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "agent_messages" ADD COLUMN IF NOT EXISTS "cost_estimated" boolean NOT NULL DEFAULT false`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "agent_messages" DROP COLUMN IF EXISTS "cost_estimated"`);
  }
}
