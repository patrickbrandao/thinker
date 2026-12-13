import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Per-agent policy for hosted tools on a route that cannot run them: `drop`
 * (remove and warn, the default) or `strict` (answer 400). A constant default
 * makes the ADD COLUMN a metadata change on PostgreSQL 11+.
 */
export class AgentHostedToolsPolicy1807500000000 implements MigrationInterface {
  name = 'AgentHostedToolsPolicy1807500000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`SET LOCAL lock_timeout = '10s'`);
    await queryRunner.query(
      `ALTER TABLE "agents" ADD COLUMN IF NOT EXISTS "hosted_tools_policy" varchar NOT NULL DEFAULT 'drop'`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`SET LOCAL lock_timeout = '10s'`);
    await queryRunner.query(`ALTER TABLE "agents" DROP COLUMN IF EXISTS "hosted_tools_policy"`);
  }
}
