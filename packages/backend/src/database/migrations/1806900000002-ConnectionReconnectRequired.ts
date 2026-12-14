import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * "Reconnect required" on subscription connections (#757). The provider
 * refused the refresh token for good (revoked, expired, signed out), so
 * routing skips the connection until a new login replaces the credential,
 * which clears both columns. Existing rows start usable (NULL).
 */
export class ConnectionReconnectRequired1806900000002 implements MigrationInterface {
  name = 'ConnectionReconnectRequired1806900000002';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "tenant_providers" ADD COLUMN IF NOT EXISTS "reconnect_required_at" timestamp DEFAULT NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "tenant_providers" ADD COLUMN IF NOT EXISTS "reconnect_reason" varchar DEFAULT NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "tenant_providers" DROP COLUMN IF EXISTS "reconnect_reason"`,
    );
    await queryRunner.query(
      `ALTER TABLE "tenant_providers" DROP COLUMN IF EXISTS "reconnect_required_at"`,
    );
  }
}
