import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Per-slot private-destination permission for `tenant_providers.url_overrides`
 * (ADR 0006 item 7): slot id → whether whoever last wrote that slot was allowed
 * to reach private/LAN addresses. Null / missing slot falls back to the legacy
 * row-level `allow_private_destination` boolean.
 */
export class TenantProviderUrlOverridesPrivate1807900000000 implements MigrationInterface {
  name = 'TenantProviderUrlOverridesPrivate1807900000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "tenant_providers"
        ADD COLUMN IF NOT EXISTS "url_overrides_private" jsonb DEFAULT NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "tenant_providers"
        DROP COLUMN IF EXISTS "url_overrides_private"
    `);
  }
}
