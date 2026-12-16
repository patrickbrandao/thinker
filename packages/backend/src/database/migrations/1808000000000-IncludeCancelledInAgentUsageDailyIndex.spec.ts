import { QueryRunner } from 'typeorm';
import { IncludeCancelledInAgentUsageDailyIndex1808000000000 } from './1808000000000-IncludeCancelledInAgentUsageDailyIndex';

describe('IncludeCancelledInAgentUsageDailyIndex1808000000000', () => {
  it('replaces the pending attempt index concurrently without a transaction', async () => {
    const migration = new IncludeCancelledInAgentUsageDailyIndex1808000000000();
    expect(migration.transaction).toBe(false);

    const query = jest.fn().mockResolvedValue([]);
    const runner = { query } as unknown as QueryRunner;

    await migration.up(runner);

    const sqls = query.mock.calls.map((c) => String(c[0]));
    expect(
      sqls.some(
        (s) => s.includes('CREATE INDEX CONCURRENTLY') && s.includes(`"status" <> 'pending'`),
      ),
    ).toBe(true);
    expect(
      sqls.some((s) =>
        s.includes(
          'DROP INDEX CONCURRENTLY IF EXISTS "IDX_agent_messages_agent_usage_rollup_pending"',
        ),
      ),
    ).toBe(true);

    query.mockClear();
    await migration.down(runner);
    const downSqls = query.mock.calls.map((c) => String(c[0]));
    expect(
      downSqls.some(
        (s) =>
          s.includes('CREATE INDEX CONCURRENTLY') && s.includes(`NOT IN ('pending', 'cancelled')`),
      ),
    ).toBe(true);
    expect(
      downSqls.some((s) =>
        s.includes(
          'DROP INDEX CONCURRENTLY IF EXISTS "IDX_agent_messages_agent_usage_rollup_pending_v2"',
        ),
      ),
    ).toBe(true);
  });
});
