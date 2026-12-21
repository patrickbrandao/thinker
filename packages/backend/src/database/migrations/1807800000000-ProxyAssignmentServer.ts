import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Outbound assignments may point straight to one proxy server (`mode =
 * 'proxy'` + `proxy_id`), without an outbound profile. RESTRICT: a proxy in
 * use is never dropped from under the objects that must leave through it.
 */
export class ProxyAssignmentServer1807800000000 implements MigrationInterface {
  name = 'ProxyAssignmentServer1807800000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "proxy_assignments"
        ADD COLUMN IF NOT EXISTS "proxy_id" varchar NULL
        CONSTRAINT "FK_proxy_assignments_proxy"
          REFERENCES "proxy_servers" ("id") ON DELETE RESTRICT
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_proxy_assignments_proxy" ON "proxy_assignments" ("proxy_id")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DELETE FROM "proxy_assignments" WHERE "mode" = 'proxy'`);
    await queryRunner.query(`ALTER TABLE "proxy_assignments" DROP COLUMN IF EXISTS "proxy_id"`);
  }
}
