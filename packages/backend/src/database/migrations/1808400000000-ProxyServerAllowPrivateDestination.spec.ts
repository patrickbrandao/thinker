import type { QueryRunner } from 'typeorm';
import { ProxyServerAllowPrivateDestination1808400000000 } from './1808400000000-ProxyServerAllowPrivateDestination';

describe('ProxyServerAllowPrivateDestination1808400000000', () => {
  it('adds allow_private_destination defaulting to true for existing proxy servers and drops it in down()', async () => {
    const queries: string[] = [];
    const qr = {
      query: jest.fn(async (sql: string) => {
        queries.push(sql);
      }),
    } as unknown as QueryRunner;

    const migration = new ProxyServerAllowPrivateDestination1808400000000();
    await migration.up(qr);
    expect(queries).toEqual([
      'ALTER TABLE "proxy_servers" ADD COLUMN IF NOT EXISTS "allow_private_destination" boolean NOT NULL DEFAULT true',
    ]);

    queries.length = 0;
    await migration.down(qr);
    expect(queries).toEqual([
      'ALTER TABLE "proxy_servers" DROP COLUMN IF EXISTS "allow_private_destination"',
    ]);
  });
});
