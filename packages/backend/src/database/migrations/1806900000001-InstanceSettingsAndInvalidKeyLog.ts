import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Instance settings and the invalid-key request log (#764, #769).
 *
 * - `instance_settings`: instance-wide settings edited by the instance
 *   administrator (same-route retry, invalid-key handling). No row means the
 *   environment default.
 * - `invalid_key_requests`: aggregated proxy requests refused before the key
 *   resolved to a harness, with their own short retention.
 * - `tenant_providers.upstream_retry_mode`: a connection's override of the
 *   same-route retry mode; NULL follows the instance setting.
 *
 * Additive only, safe on an existing database.
 */
export class InstanceSettingsAndInvalidKeyLog1806900000001 implements MigrationInterface {
  name = 'InstanceSettingsAndInvalidKeyLog1806900000001';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "instance_settings" (
        "key" varchar(100) PRIMARY KEY,
        "value" jsonb NOT NULL,
        "updated_by" varchar NULL DEFAULT NULL,
        "updated_at" timestamp NOT NULL DEFAULT NOW()
      )
    `);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "invalid_key_requests" (
        "id" varchar(36) PRIMARY KEY,
        "window_start" timestamp NOT NULL,
        "first_seen_at" timestamp NOT NULL,
        "last_seen_at" timestamp NOT NULL,
        "client_ip" varchar(64) NOT NULL DEFAULT '',
        "key_fingerprint" varchar(32) NOT NULL DEFAULT '',
        "key_kind" varchar(16) NOT NULL,
        "error_code" varchar(8) NOT NULL,
        "request_count" integer NOT NULL DEFAULT 1,
        "method" varchar(10) NULL DEFAULT NULL,
        "path" varchar(200) NULL DEFAULT NULL,
        "user_agent" varchar(200) NULL DEFAULT NULL
      )
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_invalid_key_requests_bucket"
      ON "invalid_key_requests" ("window_start", "client_ip", "key_fingerprint", "error_code")
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_invalid_key_requests_last_seen"
      ON "invalid_key_requests" ("last_seen_at")
    `);
    await queryRunner.query(
      `ALTER TABLE "tenant_providers" ADD COLUMN IF NOT EXISTS "upstream_retry_mode" varchar(16) NULL DEFAULT NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "tenant_providers" DROP COLUMN IF EXISTS "upstream_retry_mode"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "invalid_key_requests"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "instance_settings"`);
  }
}
