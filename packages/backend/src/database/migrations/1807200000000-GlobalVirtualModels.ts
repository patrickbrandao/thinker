import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Global virtual models (ADR 0019): a chain defined once per organization.
 * A harness uses one through a link, a `virtual_models` row whose `global_id`
 * points at it and that keeps only its own name (alias), order and enabled
 * flag. Existing rows keep `global_id` NULL and behave as before.
 */
export class GlobalVirtualModels1807200000000 implements MigrationInterface {
  name = 'GlobalVirtualModels1807200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`SET LOCAL lock_timeout = '10s'`);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "global_virtual_models" (
        "id" varchar PRIMARY KEY,
        "tenant_id" varchar NOT NULL,
        "name" varchar(64) NOT NULL,
        "enabled" boolean NOT NULL DEFAULT true,
        "all_harnesses" boolean NOT NULL DEFAULT false,
        "override_route" jsonb,
        "fallback_routes" jsonb,
        "continue_on_default" boolean NOT NULL DEFAULT false,
        "response_mode" varchar NOT NULL DEFAULT 'buffered',
        "output_modality" varchar NOT NULL DEFAULT 'text',
        "capability_mode" varchar NOT NULL DEFAULT 'adapt',
        "effort_fit" varchar NOT NULL DEFAULT 'nearest',
        "decision_emulation_enabled" boolean NOT NULL DEFAULT false,
        "decision_escalation_policy" jsonb,
        "created_at" timestamp NOT NULL DEFAULT NOW(),
        "updated_at" timestamp NOT NULL DEFAULT NOW(),
        CONSTRAINT "FK_global_virtual_models_tenant" FOREIGN KEY ("tenant_id")
          REFERENCES "tenants" ("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "IDX_global_virtual_models_tenant_name"
        ON "global_virtual_models" ("tenant_id", LOWER("name"))
    `);
    await queryRunner.query(
      `ALTER TABLE "virtual_models" ADD COLUMN IF NOT EXISTS "global_id" varchar NULL`,
    );
    await queryRunner.query(`
      DO $$ BEGIN
        ALTER TABLE "virtual_models" ADD CONSTRAINT "FK_virtual_models_global"
          FOREIGN KEY ("global_id") REFERENCES "global_virtual_models" ("id") ON DELETE CASCADE;
      EXCEPTION WHEN duplicate_object THEN NULL; END $$
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "IDX_virtual_models_agent_global"
        ON "virtual_models" ("agent_id", "global_id") WHERE "global_id" IS NOT NULL
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_virtual_models_global"
        ON "virtual_models" ("global_id") WHERE "global_id" IS NOT NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DELETE FROM "virtual_models" WHERE "global_id" IS NOT NULL`);
    await queryRunner.query(`ALTER TABLE "virtual_models" DROP COLUMN IF EXISTS "global_id"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "global_virtual_models"`);
  }
}
