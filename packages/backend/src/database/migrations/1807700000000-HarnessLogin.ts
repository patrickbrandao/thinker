import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Browser login of harnesses (`routing/client-login/`): pending device codes and
 * authorization codes, and the Claude Code settings each harness delivers.
 */
export class HarnessLogin1807700000000 implements MigrationInterface {
  name = 'HarnessLogin1807700000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`SET LOCAL lock_timeout = '10s'`);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "harness_logins" (
        "id" varchar PRIMARY KEY,
        "client" varchar NOT NULL,
        "status" varchar NOT NULL,
        "code_hash" varchar NOT NULL,
        "user_code" varchar NULL,
        "code_challenge" varchar NULL,
        "redirect_uri" varchar NULL,
        "agent_id" varchar NULL REFERENCES "agents" ("id") ON DELETE CASCADE,
        "approved_by" varchar NULL,
        "expires_at" timestamptz NOT NULL
      )
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "IDX_harness_logins_code" ON "harness_logins" ("code_hash")
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "IDX_harness_logins_user_code"
        ON "harness_logins" ("user_code")
    `);
    await queryRunner.query(
      `ALTER TABLE "agents" ADD COLUMN IF NOT EXISTS "claude_code_settings" jsonb NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`SET LOCAL lock_timeout = '10s'`);
    await queryRunner.query(`ALTER TABLE "agents" DROP COLUMN IF EXISTS "claude_code_settings"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "harness_logins"`);
  }
}
