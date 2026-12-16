import type { QueryRunner } from 'typeorm';
import { TuneProviderAttemptRecordingsStorage1808300000000 } from './1808300000000-TuneProviderAttemptRecordingsStorage';

describe('TuneProviderAttemptRecordingsStorage1808300000000', () => {
  it('applies autovacuum tuning and lz4 TOAST compression in up() and resets both in down()', async () => {
    const queries: string[] = [];
    const qr = {
      query: jest.fn(async (sql: string) => {
        queries.push(sql);
      }),
    } as unknown as QueryRunner;

    const migration = new TuneProviderAttemptRecordingsStorage1808300000000();
    await migration.up(qr);

    expect(queries).toHaveLength(2);
    expect(queries[0]).toContain('ALTER TABLE "provider_attempt_recordings" SET');
    expect(queries[0]).toContain('autovacuum_vacuum_scale_factor = 0.02');
    expect(queries[0]).toContain('autovacuum_vacuum_threshold = 5000');
    expect(queries[1]).toContain(
      'ALTER TABLE "provider_attempt_recordings" ALTER COLUMN "payload" SET COMPRESSION lz4',
    );

    queries.length = 0;
    await migration.down(qr);
    expect(queries).toHaveLength(2);
    expect(queries[0]).toContain(
      'ALTER TABLE "provider_attempt_recordings" RESET (autovacuum_vacuum_scale_factor, autovacuum_vacuum_threshold)',
    );
    expect(queries[1]).toContain('SET COMPRESSION default');
  });
});
