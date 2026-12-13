import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * How a custom provider's key is sent: null keeps the default of its
 * `api_kind`; `bearer` and `authorization-key` use `Authorization`; any other
 * value is the name of the header that carries the raw key.
 */
export class CustomProviderAuthHeader1807300000000 implements MigrationInterface {
  name = 'CustomProviderAuthHeader1807300000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "custom_providers" ADD COLUMN IF NOT EXISTS "auth_header" varchar NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "custom_providers" DROP COLUMN IF EXISTS "auth_header"`);
  }
}
