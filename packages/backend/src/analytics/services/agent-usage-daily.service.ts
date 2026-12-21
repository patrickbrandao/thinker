import { Injectable, Logger, OnModuleInit, Optional } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { DataSource } from 'typeorm';
import { SystemEventsService } from '../../common/services/system-events.service';
import { computeCutoff, toLocalSqlTimestamp } from '../../common/utils/postgres-sql';
import {
  agentUsageDailyReadsEnabled,
  setAgentUsageDailyAutomaticReadsReady,
} from '../../common/utils/agent-usage-daily-flags';

import { ADVISORY_LOCK_KEYS } from '../../database/advisory-locks';

const AGENT_USAGE_ROLLUP_LOCK_KEY = ADVISORY_LOCK_KEYS.agentUsageRollup;
const DEFAULT_BATCH_SIZE = 250;
const DEFAULT_RUN_BUDGET_MS = 5_000;
// The 365-day dashboard comparison also reads the preceding 365 days.
const READ_BACKFILL_DAYS = 730;
// Ignore the live tail that the one-minute worker has not processed yet.
const READ_LAG_GRACE_MINUTES = 2;
/** Pending rollup age (seconds) past which a zero-progress run raises a stall alert. */
const ROLLUP_STALL_LAG_SECONDS = 15 * 60;
const ROLLUP_STALL_ALERT_WINDOW_MS = 60 * 60_000;

export interface AgentUsageDailyRow {
  agent_id: string;
  agent_name?: string;
  day: string;
  request_count: string;
  successful_request_count?: string;
  failed_request_count?: string;
  input_tokens: string;
  output_tokens: string;
  cost_usd: string;
  last_active_at: string | Date | null;
}

export interface AgentUsageBatchResult {
  acquired: boolean;
  processed: number;
  rollups: number;
}

function positiveInteger(value: string | undefined, fallback: number): number {
  if (!value || !/^\d+$/.test(value)) return fallback;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function utcDateDaysAgo(days: number): string {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() - days);
  return date.toISOString().slice(0, 10);
}

const DAILY_RANGE_DAYS: Readonly<Record<string, number>> = {
  '7d': 7,
  '30d': 30,
  '90d': 90,
  '365d': 365,
};

@Injectable()
export class AgentUsageDailyService implements OnModuleInit {
  private readonly logger = new Logger(AgentUsageDailyService.name);
  private running = false;
  // Once the backfill is confirmed complete, stay on the rollup. Re-checking
  // every minute let a lagging worker switch every tenant back to raw scans,
  // and that load kept the worker from catching up.
  private automaticReadsConfirmed = false;

  constructor(
    private readonly dataSource: DataSource,
    @Optional() private readonly alerts?: SystemEventsService,
  ) {}

  async onModuleInit(): Promise<void> {
    if (process.env['AGENT_USAGE_DAILY_WORKER'] === 'false') {
      setAgentUsageDailyAutomaticReadsReady(false);
      return;
    }
    await this.refreshAutomaticReads();
  }

  readsEnabledFor(tenantId: string | null): boolean {
    return agentUsageDailyReadsEnabled(tenantId);
  }

  async refreshAutomaticReads(): Promise<void> {
    if (this.automaticReadsConfirmed) return;
    try {
      const rows = (await this.dataSource.query(
        `WITH pending_request AS (
           SELECT r."id"
           FROM "requests" r
           WHERE r."agent_usage_rolled_up_at" IS NULL
             AND (r."status" IS NULL OR r."status" NOT IN ('pending', 'cancelled'))
             AND r."tenant_id" IS NOT NULL
             AND r."agent_id" IS NOT NULL
             AND r."timestamp" >= $1::timestamp
             AND r."timestamp" < $2::timestamp
             AND EXISTS (SELECT 1 FROM "agents" a WHERE a."id" = r."agent_id")
           ORDER BY r."timestamp" ASC, r."id" ASC
           LIMIT 1
         ), pending_attempt AS (
           SELECT pa."id"
           FROM "agent_messages" pa
           WHERE pa."agent_usage_rolled_up_at" IS NULL
             AND (pa."status" IS NULL OR pa."status" <> 'pending')
             AND pa."tenant_id" IS NOT NULL
             AND pa."agent_id" IS NOT NULL
             AND pa."timestamp" >= $1::timestamp
             AND pa."timestamp" < $2::timestamp
             AND EXISTS (SELECT 1 FROM "agents" a WHERE a."id" = pa."agent_id")
           ORDER BY pa."timestamp" ASC, pa."id" ASC
           LIMIT 1
         )
         SELECT to_regclass('agent_usage_daily') IS NOT NULL
           AND NOT EXISTS (
           SELECT 1 FROM pending_request
           UNION ALL
           SELECT 1 FROM pending_attempt
         ) AS "ready"`,
        [
          computeCutoff(`${READ_BACKFILL_DAYS} days`),
          toLocalSqlTimestamp(new Date(Date.now() - READ_LAG_GRACE_MINUTES * 60_000)),
        ],
      )) as Array<{ ready: boolean }>;
      this.automaticReadsConfirmed = rows[0]?.ready === true;
      setAgentUsageDailyAutomaticReadsReady(this.automaticReadsConfirmed);
    } catch (error) {
      setAgentUsageDailyAutomaticReadsReady(false);
      this.logger.warn(`agent usage rollup readiness check failed: ${String(error)}`);
    }
  }

  supportsRange(tenantId: string | null, range: string): tenantId is string {
    return this.readsEnabledFor(tenantId) && DAILY_RANGE_DAYS[range] !== undefined;
  }

  async getRows(tenantId: string): Promise<AgentUsageDailyRow[]> {
    return (await this.dataSource.query(
      `SELECT
         "agent_id",
         "day"::text AS "day",
         "request_count"::text AS "request_count",
         "input_tokens"::text AS "input_tokens",
         "output_tokens"::text AS "output_tokens",
         "cost_usd"::text AS "cost_usd",
         "last_active_at"
       FROM "agent_usage_daily"
       WHERE "tenant_id" = $1
         AND "day" >= $2::date
       ORDER BY "agent_id" ASC, "day" ASC`,
      [tenantId, utcDateDaysAgo(29)],
    )) as AgentUsageDailyRow[];
  }

  async getRangeRows(
    tenantId: string,
    range: string,
    options: { agentName?: string; previous?: boolean; excludeDirect?: boolean } = {},
  ): Promise<AgentUsageDailyRow[]> {
    const days = DAILY_RANGE_DAYS[range];
    if (days === undefined) return [];
    const nowMs = Date.now();
    const todayStartUtcMs = Date.UTC(
      new Date(nowMs).getUTCFullYear(),
      new Date(nowMs).getUTCMonth(),
      new Date(nowMs).getUTCDate(),
    );
    const elapsedTodayMs = Math.max(0, nowMs - todayStartUtcMs);

    // The current window covers `days - 1` full UTC days plus today's elapsed
    // fraction `[today 00:00Z, now]`. To compare equal-width spans (051), the
    // previous window reads `days - 1` full UTC days from the daily rollup
    // `[today - (2*days - 1), today - days)` plus the matching elapsed slice
    // `[today - days 00:00Z, today - days 00:00Z + elapsedTodayMs)` from the
    // indexed raw tables (at most 24 h).
    const startDay = utcDateDaysAgo((options.previous ? days * 2 : days) - 1);
    const endDay = options.previous ? utcDateDaysAgo(days) : null;
    const rows = (await this.dataSource.query(
      `SELECT
         u."agent_id",
         a."name" AS "agent_name",
         u."day"::text AS "day",
         u."request_count"::text AS "request_count",
         u."successful_request_count"::text AS "successful_request_count",
         u."failed_request_count"::text AS "failed_request_count",
         u."input_tokens"::text AS "input_tokens",
         u."output_tokens"::text AS "output_tokens",
         u."cost_usd"::text AS "cost_usd",
         u."last_active_at"
       FROM "agent_usage_daily" u
       JOIN "agents" a ON a."id" = u."agent_id"
       WHERE u."tenant_id" = $1
         AND u."day" >= $2::date
         AND ($3::date IS NULL OR u."day" < $3::date)
         AND a."is_playground" = false
         AND ($4::varchar IS NULL OR (a."name" = $4 AND a."deleted_at" IS NULL))
       ORDER BY u."day" ASC, a."name" ASC`,
      [tenantId, startDay, endDay, options.agentName ?? null],
    )) as AgentUsageDailyRow[];

    let adjustedRows = rows;
    if (options.excludeDirect && options.agentName && rows.length > 0) {
      adjustedRows = await this.subtractDirectUsage(
        tenantId,
        startDay,
        endDay,
        options.agentName,
        rows,
      );
    }

    if (options.previous && elapsedTodayMs > 0 && endDay) {
      const boundaryStartMs = todayStartUtcMs - days * 86_400_000;
      const boundaryEndMs = boundaryStartMs + elapsedTodayMs;
      const partialRows = await this.getPartialDayRows(
        tenantId,
        endDay,
        toLocalSqlTimestamp(new Date(boundaryStartMs)),
        toLocalSqlTimestamp(new Date(boundaryEndMs)),
        options.agentName,
        options.excludeDirect ?? false,
      );
      if (partialRows.length > 0) {
        return [...adjustedRows, ...partialRows];
      }
    }

    return adjustedRows;
  }

  private async getPartialDayRows(
    tenantId: string,
    day: string,
    startTs: string,
    endTs: string,
    agentName: string | undefined,
    excludeDirect: boolean,
  ): Promise<AgentUsageDailyRow[]> {
    const attemptDirectFilter = excludeDirect
      ? `AND pa."routing_reason" IS DISTINCT FROM 'direct'`
      : '';
    const requestDirectFilter = excludeDirect
      ? `AND NOT EXISTS (
           SELECT 1 FROM "agent_messages" pa
           WHERE pa."request_id" = r."id"
             AND pa."tenant_id" = $1
             AND pa."agent_id" = r."agent_id"
             AND pa."routing_reason" = 'direct'
         )`
      : '';
    return (await this.dataSource.query(
      `WITH attempt_part AS (
         SELECT
           pa."agent_id",
           a."name" AS "agent_name",
           COUNT(*) FILTER (
             WHERE pa."request_id" IS NULL
               AND (pa."status" IS NULL OR pa."status" <> 'cancelled')
           )::bigint AS "request_count",
           COUNT(*) FILTER (
             WHERE pa."request_id" IS NULL
               AND (pa."status" IS NULL OR pa."status" IN ('ok', 'success'))
           )::bigint AS "successful_request_count",
           COUNT(*) FILTER (
             WHERE pa."request_id" IS NULL
               AND pa."status" IS NOT NULL
               AND pa."status" NOT IN ('ok', 'success', 'cancelled')
           )::bigint AS "failed_request_count",
           COALESCE(SUM(pa."input_tokens"), 0)::bigint AS "input_tokens",
           COALESCE(SUM(pa."output_tokens"), 0)::bigint AS "output_tokens",
           COALESCE(SUM(CASE WHEN pa."cost_usd" >= 0 THEN pa."cost_usd" ELSE 0 END), 0)::numeric AS "cost_usd",
           MAX(pa."timestamp") AS "last_active_at"
         FROM "agent_messages" pa
         JOIN "agents" a ON a."id" = pa."agent_id"
         WHERE pa."tenant_id" = $1
           AND pa."timestamp" >= $2::timestamp
           AND pa."timestamp" < $3::timestamp
           AND (pa."status" IS NULL OR pa."status" <> 'pending')
           AND a."is_playground" = false
           AND ($4::varchar IS NULL OR (a."name" = $4 AND a."deleted_at" IS NULL))
           ${attemptDirectFilter}
         GROUP BY pa."agent_id", a."name"
       ), request_part AS (
         SELECT
           r."agent_id",
           a."name" AS "agent_name",
           COUNT(*)::bigint AS "request_count",
           COUNT(*) FILTER (WHERE r."status" IS NULL OR r."status" IN ('ok', 'success'))::bigint AS "successful_request_count",
           COUNT(*) FILTER (WHERE r."status" IS NOT NULL AND r."status" NOT IN ('ok', 'success'))::bigint AS "failed_request_count",
           0::bigint AS "input_tokens",
           0::bigint AS "output_tokens",
           0::numeric AS "cost_usd",
           MAX(r."timestamp") AS "last_active_at"
         FROM "requests" r
         JOIN "agents" a ON a."id" = r."agent_id"
         WHERE r."tenant_id" = $1
           AND r."timestamp" >= $2::timestamp
           AND r."timestamp" < $3::timestamp
           AND (r."status" IS NULL OR r."status" NOT IN ('pending', 'cancelled'))
           AND a."is_playground" = false
           AND ($4::varchar IS NULL OR (a."name" = $4 AND a."deleted_at" IS NULL))
           ${requestDirectFilter}
         GROUP BY r."agent_id", a."name"
       )
       SELECT
         "agent_id",
         "agent_name",
         $5::text AS "day",
         SUM("request_count")::text AS "request_count",
         SUM("successful_request_count")::text AS "successful_request_count",
         SUM("failed_request_count")::text AS "failed_request_count",
         SUM("input_tokens")::text AS "input_tokens",
         SUM("output_tokens")::text AS "output_tokens",
         SUM("cost_usd")::text AS "cost_usd",
         MAX("last_active_at") AS "last_active_at"
       FROM (
         SELECT * FROM attempt_part
         UNION ALL
         SELECT * FROM request_part
       ) combined
       GROUP BY "agent_id", "agent_name"
       ORDER BY "agent_name" ASC`,
      [tenantId, startTs, endTs, agentName ?? null, day],
    )) as AgentUsageDailyRow[];
  }

  private async subtractDirectUsage(
    tenantId: string,
    startDay: string,
    endDay: string | null,
    agentName: string,
    rows: AgentUsageDailyRow[],
  ): Promise<AgentUsageDailyRow[]> {
    const storageTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

    const directRows = (await this.dataSource.query(
      `WITH target_agent AS (
         SELECT "id"
         FROM "agents"
         WHERE "tenant_id" = $1 AND "name" = $4 AND "deleted_at" IS NULL
         LIMIT 1
         ), direct_attempts AS (
           SELECT
             (((pa."timestamp" AT TIME ZONE $5) AT TIME ZONE 'UTC')::date) AS "day",
             COUNT(*) FILTER (
               WHERE pa."request_id" IS NULL
                 AND (pa."status" IS NULL OR pa."status" <> 'cancelled')
             )::bigint AS "request_count",
             COUNT(*) FILTER (
               WHERE pa."request_id" IS NULL
                 AND (pa."status" IS NULL OR pa."status" IN ('ok', 'success'))
             )::bigint AS "successful_request_count",
             COUNT(*) FILTER (
               WHERE pa."request_id" IS NULL
                 AND pa."status" IS NOT NULL
                 AND pa."status" NOT IN ('ok', 'success', 'cancelled')
             )::bigint AS "failed_request_count",
           COALESCE(SUM(pa."input_tokens"), 0)::bigint AS "input_tokens",
           COALESCE(SUM(pa."output_tokens"), 0)::bigint AS "output_tokens",
           COALESCE(SUM(CASE WHEN pa."cost_usd" >= 0 THEN pa."cost_usd" ELSE 0 END), 0)::numeric AS "cost_usd"
         FROM "agent_messages" pa
         JOIN target_agent a ON a."id" = pa."agent_id"
         WHERE pa."tenant_id" = $1
           AND pa."routing_reason" = 'direct'
           AND pa."agent_usage_rolled_up_at" IS NOT NULL
           AND pa."timestamp" >= (($2::date::timestamp AT TIME ZONE 'UTC') AT TIME ZONE $5)
           AND (
             $3::date IS NULL
             OR pa."timestamp" < (($3::date::timestamp AT TIME ZONE 'UTC') AT TIME ZONE $5)
           )
         GROUP BY "day"
       ), direct_requests AS (
         SELECT
           (((r."timestamp" AT TIME ZONE $5) AT TIME ZONE 'UTC')::date) AS "day",
           COUNT(*)::bigint AS "request_count",
           COUNT(*) FILTER (WHERE r."status" IS NULL OR r."status" IN ('ok', 'success'))::bigint AS "successful_request_count",
           COUNT(*) FILTER (
             WHERE r."status" IS NOT NULL AND r."status" NOT IN ('ok', 'success')
           )::bigint AS "failed_request_count"
         FROM "requests" r
         JOIN target_agent a ON a."id" = r."agent_id"
         WHERE r."tenant_id" = $1
           AND r."agent_usage_rolled_up_at" IS NOT NULL
           AND r."timestamp" >= (($2::date::timestamp AT TIME ZONE 'UTC') AT TIME ZONE $5)
           AND (
             $3::date IS NULL
             OR r."timestamp" < (($3::date::timestamp AT TIME ZONE 'UTC') AT TIME ZONE $5)
           )
           AND EXISTS (
             SELECT 1
             FROM "agent_messages" pa
             WHERE pa."request_id" = r."id"
               AND pa."tenant_id" = $1
               AND pa."agent_id" = a."id"
               AND pa."routing_reason" = 'direct'
           )
         GROUP BY "day"
       )
       SELECT
         "day"::text AS "day",
         SUM("request_count")::text AS "request_count",
         SUM("successful_request_count")::text AS "successful_request_count",
         SUM("failed_request_count")::text AS "failed_request_count",
         SUM("input_tokens")::text AS "input_tokens",
         SUM("output_tokens")::text AS "output_tokens",
         SUM("cost_usd")::text AS "cost_usd"
       FROM (
         SELECT * FROM direct_attempts
         UNION ALL
         SELECT
           "day", "request_count", "successful_request_count", "failed_request_count",
           0::bigint, 0::bigint, 0::numeric
         FROM direct_requests
       ) direct_usage
       GROUP BY "day"`,
      [tenantId, startDay, endDay, agentName, storageTimeZone],
    )) as AgentUsageDailyRow[];
    const directByDay = new Map(directRows.map((row) => [row.day, row]));

    return rows.map((row) => {
      const direct = directByDay.get(row.day);
      if (!direct) return row;
      return {
        ...row,
        request_count: String(
          Math.max(0, Number(row.request_count) - Number(direct.request_count)),
        ),
        successful_request_count: String(
          Math.max(
            0,
            Number(row.successful_request_count ?? 0) -
              Number(direct.successful_request_count ?? 0),
          ),
        ),
        failed_request_count: String(
          Math.max(
            0,
            Number(row.failed_request_count ?? 0) - Number(direct.failed_request_count ?? 0),
          ),
        ),
        input_tokens: String(Math.max(0, Number(row.input_tokens) - Number(direct.input_tokens))),
        output_tokens: String(
          Math.max(0, Number(row.output_tokens) - Number(direct.output_tokens)),
        ),
        cost_usd: String(Math.max(0, Number(row.cost_usd) - Number(direct.cost_usd))),
      };
    });
  }

  /** Age in seconds of the oldest unrolled request or attempt row, or null when caught up. */
  async getOldestUnrolledAgeSeconds(): Promise<number | null> {
    if (typeof this.dataSource?.query !== 'function') return null;
    try {
      const rows = (await this.dataSource.query(
        `WITH oldest_candidates AS (
           (
             SELECT r."timestamp"
             FROM "requests" r
             WHERE r."agent_usage_rolled_up_at" IS NULL
               AND (r."status" IS NULL OR r."status" NOT IN ('pending', 'cancelled'))
               AND r."tenant_id" IS NOT NULL
               AND r."agent_id" IS NOT NULL
             ORDER BY r."timestamp" ASC
             LIMIT 1
           )
           UNION ALL
           (
             SELECT pa."timestamp"
             FROM "agent_messages" pa
             WHERE pa."agent_usage_rolled_up_at" IS NULL
               AND (pa."status" IS NULL OR pa."status" <> 'pending')
               AND pa."tenant_id" IS NOT NULL
               AND pa."agent_id" IS NOT NULL
             ORDER BY pa."timestamp" ASC
             LIMIT 1
           )
         )
         SELECT EXTRACT(EPOCH FROM (CURRENT_TIMESTAMP - MIN("timestamp")))::int AS "age_seconds"
         FROM oldest_candidates`,
      )) as Array<{ age_seconds?: number | string | null }>;
      const raw = rows?.[0]?.age_seconds;
      if (raw == null) return null;
      const parsed = Number(raw);
      return Number.isFinite(parsed) ? Math.max(0, Math.floor(parsed)) : null;
    } catch {
      return null;
    }
  }

  @Cron(CronExpression.EVERY_MINUTE)
  async runScheduled(): Promise<void> {
    if (process.env['AGENT_USAGE_DAILY_WORKER'] === 'false') {
      setAgentUsageDailyAutomaticReadsReady(false);
      return;
    }
    if (this.running) return;
    this.running = true;
    const startedAt = Date.now();
    let processed = 0;
    let rollups = 0;
    let batches = 0;
    let acquiredAny = false;
    try {
      const batchSize = positiveInteger(
        process.env['AGENT_USAGE_DAILY_BATCH_SIZE'],
        DEFAULT_BATCH_SIZE,
      );
      const budgetMs = positiveInteger(
        process.env['AGENT_USAGE_DAILY_RUN_BUDGET_MS'],
        DEFAULT_RUN_BUDGET_MS,
      );
      do {
        const result = await this.processBatch(batchSize);
        if (!result.acquired) break;
        acquiredAny = true;
        batches++;
        processed += result.processed;
        rollups += result.rollups;
        if (result.processed < batchSize) break;
      } while (Date.now() - startedAt < budgetMs);

      const durationMs = Date.now() - startedAt;
      const oldestPendingAgeSeconds = acquiredAny ? await this.getOldestUnrolledAgeSeconds() : null;
      if (processed > 0) {
        const lagSuffix =
          oldestPendingAgeSeconds !== null
            ? `, oldest_pending_age=${oldestPendingAgeSeconds}s`
            : '';
        this.logger.log(
          `agent usage rollup: processed ${processed} request(s), wrote ${rollups} daily row(s) in ${batches} batch(es) (${durationMs}ms${lagSuffix})`,
        );
      } else if (
        acquiredAny &&
        oldestPendingAgeSeconds !== null &&
        oldestPendingAgeSeconds >= ROLLUP_STALL_LAG_SECONDS
      ) {
        const msg = `agent usage rollup made no progress in ${batches} batch(es) (${durationMs}ms) while oldest unrolled row is ${oldestPendingAgeSeconds}s old`;
        this.logger.warn(msg);
        this.alerts?.record({
          tenantId: null,
          level: 'warning',
          type: 'maintenance.stalled',
          title: 'Agent usage daily rollup stalled',
          message: msg,
          entityType: 'maintenance',
          entityId: 'agent-usage-daily-rollup',
          entityName: 'Agent usage daily rollup',
          dedupeKey: 'maintenance.stalled:agent-usage-daily',
          dedupeWindowMs: ROLLUP_STALL_ALERT_WINDOW_MS,
          metadata: {
            batches,
            processed,
            rollups,
            duration_ms: durationMs,
            oldest_pending_age_s: oldestPendingAgeSeconds,
          },
        });
      }
    } catch (error) {
      const durationMs = Date.now() - startedAt;
      const detail = error instanceof Error ? error.message : String(error);
      this.logger.error(
        `agent usage rollup failed after ${processed} request(s) in ${batches} batch(es) (${durationMs}ms): ${detail}`,
      );
      if (processed === 0) {
        this.alerts?.record({
          tenantId: null,
          level: 'warning',
          type: 'maintenance.stalled',
          title: 'Agent usage daily rollup failed without progress',
          message: detail,
          entityType: 'maintenance',
          entityId: 'agent-usage-daily-rollup',
          entityName: 'Agent usage daily rollup',
          dedupeKey: 'maintenance.stalled:agent-usage-daily',
          dedupeWindowMs: ROLLUP_STALL_ALERT_WINDOW_MS,
          metadata: {
            batches,
            processed,
            duration_ms: durationMs,
          },
        });
      }
    } finally {
      await this.refreshAutomaticReads();
      this.running = false;
    }
  }

  async processBatch(batchSize = DEFAULT_BATCH_SIZE): Promise<AgentUsageBatchResult> {
    const storageTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    return this.dataSource.transaction(async (manager) => {
      await manager.query(`SET LOCAL lock_timeout = '250ms'`);
      await manager.query(`SET LOCAL statement_timeout = '5s'`);
      const lockRows = (await manager.query(
        `SELECT pg_try_advisory_xact_lock($1::bigint) AS acquired`,
        [AGENT_USAGE_ROLLUP_LOCK_KEY],
      )) as Array<{ acquired: boolean }>;
      if (lockRows[0]?.acquired !== true) {
        return { acquired: false, processed: 0, rollups: 0 };
      }

      // Rows whose harness row is gone are selected and marked like any other,
      // but contribute no increment (agent_usage_daily rows cascade with their
      // agent). Filtering them out of the selection instead left them pending
      // forever, and every batch re-walked them all in the pending index.
      const rows = (await manager.query(
        `WITH selected AS MATERIALIZED (
           SELECT r."id", r."tenant_id", r."agent_id", r."timestamp", r."status"
           FROM "requests" r
           WHERE r."agent_usage_rolled_up_at" IS NULL
             AND (r."status" IS NULL OR r."status" NOT IN ('pending', 'cancelled'))
             AND r."tenant_id" IS NOT NULL
             AND r."agent_id" IS NOT NULL
           ORDER BY r."timestamp" DESC, r."id" DESC
           LIMIT $1
           FOR UPDATE SKIP LOCKED
         ), selected_attempts AS MATERIALIZED (
           SELECT
             pa."id", pa."request_id", pa."tenant_id", pa."agent_id", pa."timestamp",
             pa."status", pa."input_tokens", pa."output_tokens", pa."cost_usd"
           FROM "agent_messages" pa
           WHERE pa."agent_usage_rolled_up_at" IS NULL
             AND (pa."status" IS NULL OR pa."status" <> 'pending')
             AND pa."tenant_id" IS NOT NULL
             AND pa."agent_id" IS NOT NULL
           ORDER BY pa."timestamp" DESC, pa."id" DESC
           LIMIT $1
           FOR UPDATE SKIP LOCKED
         ), request_rollups AS (
           SELECT
             s."tenant_id",
             s."agent_id",
             (((s."timestamp" AT TIME ZONE $2) AT TIME ZONE 'UTC')::date) AS "day",
             COUNT(*)::bigint AS "request_count",
             COUNT(*) FILTER (WHERE s."status" IS NULL OR s."status" IN ('ok', 'success'))::bigint AS "successful_request_count",
             COUNT(*) FILTER (WHERE s."status" IS NOT NULL AND s."status" NOT IN ('ok', 'success'))::bigint AS "failed_request_count",
             0::bigint AS "input_tokens",
             0::bigint AS "output_tokens",
             0::numeric AS "cost_usd",
             MAX(s."timestamp") AS "last_active_at"
           FROM selected s
           WHERE EXISTS (SELECT 1 FROM "agents" a WHERE a."id" = s."agent_id")
           GROUP BY s."tenant_id", s."agent_id", "day"
         ), attempt_rollups AS (
           SELECT
             pa."tenant_id",
             pa."agent_id",
             (((pa."timestamp" AT TIME ZONE $2) AT TIME ZONE 'UTC')::date) AS "day",
             COUNT(*) FILTER (
               WHERE pa."request_id" IS NULL
                 AND (pa."status" IS NULL OR pa."status" <> 'cancelled')
             )::bigint AS "request_count",
             COUNT(*) FILTER (
               WHERE pa."request_id" IS NULL
                 AND (pa."status" IS NULL OR pa."status" IN ('ok', 'success'))
             )::bigint AS "successful_request_count",
             COUNT(*) FILTER (
               WHERE pa."request_id" IS NULL
                 AND pa."status" IS NOT NULL
                 AND pa."status" NOT IN ('ok', 'success', 'cancelled')
             )::bigint AS "failed_request_count",
             COALESCE(SUM(pa."input_tokens"), 0)::bigint AS "input_tokens",
             COALESCE(SUM(pa."output_tokens"), 0)::bigint AS "output_tokens",
             COALESCE(SUM(CASE WHEN pa."cost_usd" >= 0 THEN pa."cost_usd" ELSE 0 END), 0)::numeric AS "cost_usd",
             MAX(pa."timestamp") AS "last_active_at"
           FROM selected_attempts pa
           WHERE EXISTS (SELECT 1 FROM "agents" a WHERE a."id" = pa."agent_id")
           GROUP BY pa."tenant_id", pa."agent_id", "day"
         ), increments AS (
           SELECT
             "tenant_id",
             "agent_id",
             "day",
             SUM("request_count")::bigint AS "request_count",
             SUM("successful_request_count")::bigint AS "successful_request_count",
             SUM("failed_request_count")::bigint AS "failed_request_count",
             SUM("input_tokens")::bigint AS "input_tokens",
             SUM("output_tokens")::bigint AS "output_tokens",
             SUM("cost_usd")::numeric AS "cost_usd",
             MAX("last_active_at") AS "last_active_at"
           FROM (
             SELECT * FROM request_rollups
             UNION ALL
             SELECT * FROM attempt_rollups
           ) combined
           GROUP BY "tenant_id", "agent_id", "day"
         ), upserted AS (
           INSERT INTO "agent_usage_daily" (
             "tenant_id", "agent_id", "day", "request_count",
             "successful_request_count", "failed_request_count", "input_tokens",
             "output_tokens", "cost_usd", "last_active_at", "updated_at"
           )
           SELECT
             "tenant_id", "agent_id", "day", "request_count",
             "successful_request_count", "failed_request_count", "input_tokens",
             "output_tokens", "cost_usd", "last_active_at", NOW()
           FROM increments
           ON CONFLICT ("tenant_id", "agent_id", "day") DO UPDATE SET
             "request_count" = "agent_usage_daily"."request_count" + EXCLUDED."request_count",
             "successful_request_count" = "agent_usage_daily"."successful_request_count" + EXCLUDED."successful_request_count",
             "failed_request_count" = "agent_usage_daily"."failed_request_count" + EXCLUDED."failed_request_count",
             "input_tokens" = "agent_usage_daily"."input_tokens" + EXCLUDED."input_tokens",
             "output_tokens" = "agent_usage_daily"."output_tokens" + EXCLUDED."output_tokens",
             "cost_usd" = "agent_usage_daily"."cost_usd" + EXCLUDED."cost_usd",
             "last_active_at" = GREATEST("agent_usage_daily"."last_active_at", EXCLUDED."last_active_at"),
             "updated_at" = NOW()
           RETURNING 1
         ), marked_requests AS (
           UPDATE "requests" r
           SET "agent_usage_rolled_up_at" = NOW()
           FROM selected s, (SELECT COUNT(*) FROM upserted) ready
           WHERE r."id" = s."id"
           RETURNING 1
         ), marked_attempts AS (
           UPDATE "agent_messages" pa
           SET "agent_usage_rolled_up_at" = NOW()
           FROM selected_attempts s, (SELECT COUNT(*) FROM upserted) ready
           WHERE pa."id" = s."id"
           RETURNING 1
         )
         SELECT
           (
             (SELECT COUNT(*)::int FROM marked_requests) +
             (SELECT COUNT(*)::int FROM marked_attempts)
           ) AS processed,
           (SELECT COUNT(*)::int FROM upserted) AS rollups`,
        [Math.max(1, Math.floor(batchSize)), storageTimeZone],
      )) as Array<{ processed: number | string; rollups: number | string }>;

      return {
        acquired: true,
        processed: Number(rows[0]?.processed ?? 0),
        rollups: Number(rows[0]?.rollups ?? 0),
      };
    });
  }
}
