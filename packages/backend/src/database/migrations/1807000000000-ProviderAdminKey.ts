import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Optional admin key of an API-key connection, encrypted like the inference
 * key. OpenAI's organization usage, costs and spend-limit routes accept only
 * an admin key, which is a different credential from the project key the
 * connection sends on inference.
 */
export class ProviderAdminKey1807000000000 implements MigrationInterface {
  name = 'ProviderAdminKey1807000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "tenant_providers" ADD COLUMN IF NOT EXISTS "admin_key_encrypted" varchar NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "tenant_providers" DROP COLUMN IF EXISTS "admin_key_encrypted"`,
    );
  }
}
