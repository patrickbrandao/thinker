import { DataSource } from 'typeorm';
import { AgentUsageDailyService } from '../src/analytics/services/agent-usage-daily.service';
import { TimeseriesQueriesService } from '../src/analytics/services/timeseries-queries.service';
import { RequestVolumeService } from '../src/analytics/services/request-volume.service';
import { AgentMessage } from '../src/entities/agent-message.entity';
import { Agent } from '../src/entities/agent.entity';
import { ThinkerRequest } from '../src/entities/request.entity';
import { toLocalSqlTimestamp } from '../src/common/utils/postgres-sql';
import { resolveE2eDatabaseUrl } from './e2e-db-guard';

const TENANT = 'rollup-parity-tenant';
const AGENT = 'rollup-parity-agent';

function daysAgoAt(days: number, hourUtc: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - days);
  d.setUTCHours(hourUtc, 15, 0, 0);
  return toLocalSqlTimestamp(d);
}

describe('AgentUsageDailyService rollup vs raw getTimeseries parity (e2e)', () => {
  let ds: DataSource;
  let daily: AgentUsageDailyService;
  let timeseries: TimeseriesQueriesService;
  const originalReads = process.env['AGENT_USAGE_DAILY_READS'];

  beforeAll(async () => {
    ds = new DataSource({
      type: 'postgres',
      url: resolveE2eDatabaseUrl(),
      entities: ['src/entities/!(*.spec).ts'],
      migrations: ['src/database/migrations/!(*.spec).ts'],
      synchronize: false,
      dropSchema: true,
      logging: false,
    });
    await ds.initialize();
    await ds.runMigrations({ transaction: 'each' });

    await ds.query(`INSERT INTO "tenants" ("id", "name", "is_active") VALUES ($1, $1, true)`, [
      TENANT,
    ]);
    await ds.query(
      `INSERT INTO "agents" ("id", "tenant_id", "name", "display_name", "is_playground")
       VALUES ($1, $2, $1, $1, false)`,
      [AGENT, TENANT],
    );

    const samples = [
      // Completed request + successful attempt (2 days ago)
      {
        reqId: 'req-ok-2d',
        reqStatus: 'success',
        attId: 'att-ok-2d',
        attStatus: 'success',
        ts: daysAgoAt(2, 9),
        input: 120,
        output: 40,
        cost: 0.25,
      },
      // Failed request + failed attempt with partial tokens (3 days ago)
      {
        reqId: 'req-err-3d',
        reqStatus: 'error',
        attId: 'att-err-3d',
        attStatus: 'error',
        ts: daysAgoAt(3, 18),
        input: 80,
        output: 10,
        cost: 0.1,
      },
      // Cancelled request + cancelled attempt carrying partial tokens & cost (1 day ago)
      {
        reqId: 'req-cancel-1d',
        reqStatus: 'cancelled',
        attId: 'att-cancel-1d',
        attStatus: 'cancelled',
        ts: daysAgoAt(1, 14),
        input: 300,
        output: 75,
        cost: 0.45,
      },
    ];

    for (const s of samples) {
      await ds.query(
        `INSERT INTO "requests" ("id", "tenant_id", "agent_id", "timestamp", "status")
         VALUES ($1, $2, $3, $4, $5)`,
        [s.reqId, TENANT, AGENT, s.ts, s.reqStatus],
      );
      await ds.query(
        `INSERT INTO "agent_messages" (
           "id", "request_id", "tenant_id", "agent_id", "agent_name", "timestamp",
           "status", "input_tokens", "output_tokens", "cache_read_tokens",
           "cache_creation_tokens", "cost_usd"
         )
         VALUES ($1, $2, $3, $4, $4, $5, $6, $7, $8, 0, 0, $9)`,
        [s.attId, s.reqId, TENANT, AGENT, s.ts, s.attStatus, s.input, s.output, s.cost],
      );
    }

    await ds.query(`UPDATE "requests" SET "agent_usage_rolled_up_at" = NULL`);
    await ds.query(`UPDATE "agent_messages" SET "agent_usage_rolled_up_at" = NULL`);

    daily = new AgentUsageDailyService(ds);
    const msgRepo = ds.getRepository(AgentMessage);
    const agentRepo = ds.getRepository(Agent);
    const reqRepo = ds.getRepository(ThinkerRequest);
    const reqVol = new RequestVolumeService(msgRepo);
    timeseries = new TimeseriesQueriesService(msgRepo, agentRepo, reqRepo, reqVol, ds, daily);

    await daily.processBatch(250);
  }, 60_000);

  afterAll(async () => {
    if (originalReads === undefined) delete process.env['AGENT_USAGE_DAILY_READS'];
    else process.env['AGENT_USAGE_DAILY_READS'] = originalReads;
    await ds?.destroy();
  });

  it('matches raw and rollup getTimeseries totals including cancelled attempts with cost', async () => {
    process.env['AGENT_USAGE_DAILY_READS'] = 'false';
    const raw = await timeseries.getTimeseries(
      '7d',
      TENANT,
      false,
      undefined,
      undefined,
      undefined,
      true,
    );

    process.env['AGENT_USAGE_DAILY_READS'] = 'true';
    const rollup = await timeseries.getTimeseries(
      '7d',
      TENANT,
      false,
      undefined,
      undefined,
      undefined,
      true,
    );

    const sum = (rows: ReadonlyArray<Record<string, unknown>>, key: string) =>
      rows.reduce((acc, r) => acc + Number(r[key] ?? 0), 0);

    // Token and cost totals (including cancelled attempt's 300 in / 75 out / $0.45) must match.
    expect(sum(rollup.tokenUsage, 'input_tokens')).toBe(sum(raw.tokenUsage, 'input_tokens'));
    expect(sum(rollup.tokenUsage, 'output_tokens')).toBe(sum(raw.tokenUsage, 'output_tokens'));
    expect(sum(rollup.tokenUsage, 'input_tokens')).toBe(500);
    expect(sum(rollup.tokenUsage, 'output_tokens')).toBe(125);
    expect(sum(rollup.costUsage, 'cost')).toBeCloseTo(sum(raw.costUsage, 'cost'), 6);
    expect(sum(rollup.costUsage, 'cost')).toBeCloseTo(0.8, 6);
  });
});
