import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Quota snapshot per connection: the plan windows, balance and spend the
 * provider reported in response headers or in its usage endpoint. The row
 * goes away with its connection.
 */
export class ProviderQuotaSnapshots1806700000000 implements MigrationInterface {
  name = 'ProviderQuotaSnapshots1806700000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "provider_quota_snapshots" (
        "tenant_provider_id" varchar NOT NULL,
        "tenant_id" varchar NOT NULL,
        "snapshot" jsonb NOT NULL,
        "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "PK_provider_quota_snapshots" PRIMARY KEY ("tenant_provider_id"),
        CONSTRAINT "FK_provider_quota_snapshots_connection" FOREIGN KEY ("tenant_provider_id")
          REFERENCES "tenant_providers" ("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_provider_quota_snapshots_tenant" ON "provider_quota_snapshots" ("tenant_id")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "provider_quota_snapshots"`);
  }
}
