import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Records whether each outbound proxy server is permitted to connect to
 * private, LAN, or loopback addresses (ADR 0006 item 7, 2026-12-16 amendment).
 *
 * Existing rows default to `true` so LAN proxies registered before this
 * migration keep working; newly created or re-pointed proxies record what
 * `THINKER_PROVIDER_PRIVATE_URLS` allowed the caller who saved them.
 */
export class ProxyServerAllowPrivateDestination1808400000000 implements MigrationInterface {
  name = 'ProxyServerAllowPrivateDestination1808400000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "proxy_servers" ADD COLUMN IF NOT EXISTS "allow_private_destination" boolean NOT NULL DEFAULT true`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "proxy_servers" DROP COLUMN IF EXISTS "allow_private_destination"`,
    );
  }
}
