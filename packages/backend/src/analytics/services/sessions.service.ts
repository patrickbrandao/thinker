import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { isUsageBilledSubscription } from 'thinker-shared';
import { computeCutoff, sqlSanitizeCost } from '../../common/utils/postgres-sql';
import { rangeToInterval } from '../../common/utils/range.util';
import { SUCCESS_STATUS_SQL_LIST, sqlIsFailedStatus } from './query-helpers';

/**
 * Harness sessions, read from `requests.session_id` (see harness-session.ts).
 * A subagent session (`parent_session_id`) folds into its main session, so a
 * session's totals include the requests of every subagent it spawned.
 */

/**
 * Why a session cost nothing: `subscription` when a plan served any of it (the
 * usage drew on the plan's quota), `free` when everything was priced at zero.
 * Null when the session has a cost, or when a price is unknown.
 */
export type ZeroCost = 'subscription' | 'free' | null;

export interface SessionSummary {
  id: string;
  agent_id: string | null;
  agent_name: string | null;
  started_at: string;
  last_at: string;
  requests: number;
  failed: number;
  in_flight: number;
  subagents: number;
  input_tokens: number;
  output_tokens: number;
  cache_read_tokens: number;
  cache_creation_tokens: number;
  cost: number;
  zero_cost: ZeroCost;
  models: string[];
  providers: string[];
}

export interface SessionPart {
  session_id: string;
  is_main: boolean;
  started_at: string;
  last_at: string;
  requests: number;
  failed: number;
  input_tokens: number;
  output_tokens: number;
  cost: number;
  zero_cost: ZeroCost;
}

export interface SessionDetail extends SessionSummary {
  /** Main session of a subagent session opened directly. */
  parent_session_id: string | null;
  parts: SessionPart[];
  client: { user_agent: string | null; project: string | null; client: string | null } | null;
}

const safeCost = sqlSanitizeCost('m.cost_usd');
const SUCCESS = `(m.status IS NULL OR m.status IN (${SUCCESS_STATUS_SQL_LIST}))`;

/** Aggregates over `q` (requests with a `root`) and `m` (their attempts). */
const AGGREGATES = `
  MIN(q.timestamp) AS started_at,
  MAX(q.timestamp + make_interval(secs => COALESCE(q.duration_ms, 0) / 1000.0)) AS last_at,
  COUNT(DISTINCT q.id)::int AS requests,
  COUNT(DISTINCT q.id) FILTER (WHERE ${sqlIsFailedStatus('q.status')})::int AS failed,
  COUNT(DISTINCT q.id) FILTER (WHERE q.status = 'pending')::int AS in_flight,
  COALESCE(SUM(m.input_tokens), 0)::bigint AS input_tokens,
  COALESCE(SUM(m.output_tokens), 0)::bigint AS output_tokens,
  COALESCE(SUM(m.cache_read_tokens), 0)::bigint AS cache_read_tokens,
  COALESCE(SUM(m.cache_creation_tokens), 0)::bigint AS cache_creation_tokens,
  COALESCE(SUM(${safeCost}), 0)::float AS cost,
  COUNT(${safeCost})::int AS costed,
  COUNT(m.id) FILTER (WHERE ${SUCCESS} AND (${safeCost}) IS NULL
    AND m.auth_type IS DISTINCT FROM 'subscription'
    AND COALESCE(m.input_tokens, 0) + COALESCE(m.output_tokens, 0) > 0)::int AS unpriced,
  COALESCE(ARRAY_AGG(DISTINCT m.provider) FILTER (WHERE m.auth_type = 'subscription' AND ${SUCCESS}), '{}') AS subscriptions`;

const SUMMARY_COLUMNS = `
  q.root AS id,
  q.agent_id,
  MAX(q.agent_name) AS agent_name,
  ${AGGREGATES},
  COUNT(DISTINCT q.session_id) FILTER (WHERE q.session_id <> q.root)::int AS subagents,
  COALESCE(ARRAY_AGG(DISTINCT m.model) FILTER (WHERE m.model IS NOT NULL AND ${SUCCESS}), '{}') AS models,
  COALESCE(ARRAY_AGG(DISTINCT m.provider) FILTER (WHERE m.provider IS NOT NULL AND ${SUCCESS}), '{}') AS providers`;

type Row = Record<string, unknown>;

export type TimelineBucket = 'hour' | 'day' | 'week';

export interface TimelinePoint {
  session_id: string;
  agent_name: string | null;
  /** Start of the period (UTC, ISO). */
  bucket: string;
  requests: number;
  failed: number;
  cost: number;
}

export interface SessionsTimeline {
  bucket: TimelineBucket;
  /** Start of the range (UTC, ISO). */
  from: string;
  points: TimelinePoint[];
  /** Sessions matching the filters; only the `shown` most active are plotted. */
  total_sessions: number;
  shown_sessions: number;
}

/** Most active sessions plotted at most; the rest are counted, not drawn. */
export const TIMELINE_MAX_SESSIONS = 300;

/** Column size per range: hours for a day, days up to a month, weeks above. */
export function timelineBucket(range: string | undefined): TimelineBucket {
  if (!range || range === '1h' || range === '6h' || range === '24h') return 'hour';
  if (range === '90d' || range === '365d') return 'week';
  return 'day';
}

/**
 * HAVING clause for the session filters, over a grouped source aliased `s`
 * with `root` and `agent_id`. Both look at the whole session (main and
 * subagents), like the totals shown in the list, not only inside the range.
 */
function encodeSessionCursor(seen: string, root: string, agentId: string | null): string {
  return Buffer.from(JSON.stringify({ seen, root, agentId: agentId ?? '' }), 'utf8').toString(
    'base64url',
  );
}

function decodeSessionCursor(
  raw: string | undefined,
): { seen: string; root: string; agentId: string } | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as {
      seen?: unknown;
      root?: unknown;
      agentId?: unknown;
    };
    if (typeof parsed?.seen !== 'string' || typeof parsed?.root !== 'string') return null;
    if (Number.isNaN(Date.parse(parsed.seen))) return null;
    return {
      seen: parsed.seen,
      root: parsed.root,
      agentId: typeof parsed.agentId === 'string' ? parsed.agentId : '',
    };
  } catch {
    return null;
  }
}

function sessionFilterConditions(filters: {
  hasErrors?: boolean;
  hasSubagents?: boolean;
  running?: boolean;
}): string[] {
  const sessionHas = (condition: string) => `EXISTS (
           SELECT 1 FROM requests x
            WHERE x.tenant_id = $1 AND x.agent_id IS NOT DISTINCT FROM s.agent_id
              AND (x.session_id = s.root OR x.parent_session_id = s.root)
              AND ${condition})`;
  const having: string[] = [];
  if (filters.hasErrors) having.push(sessionHas(sqlIsFailedStatus('x.status')));
  if (filters.hasSubagents) having.push(sessionHas('x.parent_session_id IS NOT NULL'));
  // Running: activity in the last five minutes, the same rule the dashboard
  // uses for "Watch live" (a request's end is its start plus its duration).
  if (filters.running) {
    having.push(
      sessionHas(
        `x.timestamp + make_interval(secs => COALESCE(x.duration_ms, 0) / 1000.0) > NOW() - INTERVAL '5 minutes'`,
      ),
    );
  }
  return having;
}

function sessionFilters(filters: {
  hasErrors?: boolean;
  hasSubagents?: boolean;
  running?: boolean;
}): string {
  const having = sessionFilterConditions(filters);
  return having.length ? `\n         HAVING ${having.join(' AND ')}` : '';
}

const num = (v: unknown) => Number(v ?? 0);
const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : String(v));

function zeroCost(row: Row): ZeroCost {
  if (num(row.cost) > 0 || num(row.unpriced) > 0) return null;
  const subscriptions = (row.subscriptions as (string | null)[] | null) ?? [];
  // A sign-in billed per token (OpenCode Console) is not a plan.
  if (subscriptions.some((p) => !isUsageBilledSubscription(p ?? ''))) return 'subscription';
  return num(row.costed) > 0 ? 'free' : null;
}

function toSummary(row: Row): SessionSummary {
  return {
    id: String(row.id),
    agent_id: (row.agent_id as string | null) ?? null,
    agent_name: (row.agent_name as string | null) ?? null,
    started_at: iso(row.started_at),
    last_at: iso(row.last_at),
    requests: num(row.requests),
    failed: num(row.failed),
    in_flight: num(row.in_flight),
    subagents: num(row.subagents),
    input_tokens: num(row.input_tokens),
    output_tokens: num(row.output_tokens),
    cache_read_tokens: num(row.cache_read_tokens),
    cache_creation_tokens: num(row.cache_creation_tokens),
    cost: num(row.cost),
    zero_cost: zeroCost(row),
    models: (row.models as string[] | null) ?? [],
    providers: (row.providers as string[] | null) ?? [],
  };
}

@Injectable()
export class SessionsService {
  constructor(@InjectDataSource() private readonly ds: DataSource) {}

  /** WHERE over `requests r` for the range and harness filters. */
  private scope(params: { tenantId: string; range?: string; agentName?: string }) {
    const args: unknown[] = [params.tenantId];
    const where = ['r.tenant_id = $1', 'r.session_id IS NOT NULL'];
    if (params.range) {
      args.push(computeCutoff(rangeToInterval(params.range)));
      where.push(`r.timestamp >= $${args.length}`);
    }
    if (params.agentName) {
      args.push(params.agentName);
      where.push(
        `r.agent_id IN (SELECT id FROM agents WHERE tenant_id = $1 AND name = $${args.length} AND deleted_at IS NULL)`,
      );
    }
    return { args, where };
  }

  /**
   * Per period and session: requests, failures and cost, for the bubble
   * chart. Same filters as {@link list}; plots the most active sessions only.
   */
  async timeline(params: {
    tenantId: string;
    range?: string;
    agentName?: string;
    hasErrors?: boolean;
    hasSubagents?: boolean;
    running?: boolean;
  }): Promise<SessionsTimeline> {
    const range = params.range || '24h';
    const bucket = timelineBucket(range);
    const { args, where } = this.scope({ ...params, range });
    const from = String(args[1]);
    args.push(TIMELINE_MAX_SESSIONS);
    const rows: Row[] = await this.ds.query(
      `WITH s AS (
         SELECT COALESCE(r.parent_session_id, r.session_id) AS root, r.agent_id, r.agent_name,
                r.id, r.status, date_trunc('${bucket}', r.timestamp) AS bucket
           FROM requests r
          WHERE ${where.join(' AND ')}
       ), matching AS (
         SELECT s.root, s.agent_id, COUNT(*) AS n
           FROM s
          GROUP BY s.root, s.agent_id${sessionFilters(params)}
       ), shown AS (
         SELECT root, agent_id FROM matching ORDER BY n DESC, root LIMIT $${args.length}
       ), per AS (
         SELECT s.root, s.agent_id, MAX(s.agent_name) AS agent_name, s.bucket,
                COUNT(DISTINCT s.id)::int AS requests,
                COUNT(DISTINCT s.id) FILTER (WHERE ${sqlIsFailedStatus('s.status')})::int AS failed,
                COALESCE(SUM(${safeCost}), 0)::float AS cost
           FROM s
           JOIN shown sh ON sh.root = s.root AND sh.agent_id IS NOT DISTINCT FROM s.agent_id
           LEFT JOIN agent_messages m
             ON m.request_id = s.id
            AND m.tenant_id = $1
            AND m.timestamp >= CAST($2 AS timestamp) - interval '1 day'
          GROUP BY s.root, s.agent_id, s.bucket
       )
       SELECT per.*, (SELECT COUNT(*) FROM matching)::int AS total
         FROM per
        ORDER BY per.bucket, per.root`,
      args,
    );
    const sessions = new Set(rows.map((row) => `${String(row.agent_id)}|${String(row.root)}`));
    return {
      bucket,
      from: `${from.replace(' ', 'T').slice(0, 19)}Z`,
      points: rows.map((row) => ({
        session_id: String(row.root),
        agent_name: (row.agent_name as string | null) ?? null,
        bucket: iso(row.bucket),
        requests: num(row.requests),
        failed: num(row.failed),
        cost: num(row.cost),
      })),
      total_sessions: rows.length ? num(rows[0].total) : 0,
      shown_sessions: sessions.size,
    };
  }

  /** Sessions with activity in `range`, latest first. Supports keyset `cursor` and legacy `offset`. */
  async list(params: {
    tenantId: string;
    range?: string;
    agentName?: string;
    hasErrors?: boolean;
    hasSubagents?: boolean;
    running?: boolean;
    limit: number;
    offset: number;
    cursor?: string;
  }): Promise<{ items: SessionSummary[]; has_more: boolean; next_cursor: string | null }> {
    const { args, where } = this.scope(params);
    const having = sessionFilterConditions(params);
    const decoded = decodeSessionCursor(params.cursor);
    let pageClause: string;
    if (decoded) {
      args.push(decoded.seen, decoded.root, decoded.agentId, params.limit + 1);
      const seenIdx = args.length - 3;
      const rootIdx = args.length - 2;
      const agentIdx = args.length - 1;
      const limitIdx = args.length;
      having.push(
        `(MAX(s.timestamp), s.root, COALESCE(s.agent_id, '')) < ($${seenIdx}::timestamptz, $${rootIdx}, $${agentIdx})`,
      );
      pageClause = `LIMIT $${limitIdx}`;
    } else {
      args.push(params.limit + 1, params.offset);
      pageClause = `LIMIT $${args.length - 1} OFFSET $${args.length}`;
    }
    const havingClause = having.length ? `\n          HAVING ${having.join(' AND ')}` : '';
    const rows: Row[] = await this.ds.query(
      `WITH active AS (
         SELECT s.root, s.agent_id, MAX(s.timestamp) AS seen
           FROM (SELECT COALESCE(r.parent_session_id, r.session_id) AS root, r.agent_id, r.timestamp
                   FROM requests r
                  WHERE ${where.join(' AND ')}) s
          GROUP BY s.root, s.agent_id${havingClause}
          ORDER BY seen DESC, s.root DESC, COALESCE(s.agent_id, '') DESC
          ${pageClause}
       ), q AS (
         SELECT r.*, a.root, a.seen
           FROM active a
           JOIN requests r ON r.tenant_id = $1 AND r.agent_id IS NOT DISTINCT FROM a.agent_id
                          AND (r.session_id = a.root OR r.parent_session_id = a.root)
       )
       SELECT ${SUMMARY_COLUMNS}, MAX(q.seen) AS seen
         FROM q LEFT JOIN agent_messages m ON m.request_id = q.id AND m.tenant_id = $1
        GROUP BY q.root, q.agent_id
        ORDER BY seen DESC, q.root DESC, COALESCE(q.agent_id, '') DESC`,
      args,
    );
    const hasMore = rows.length > params.limit;
    const pageRows = rows.slice(0, params.limit);
    const items = pageRows.map(toSummary);
    const last = pageRows[pageRows.length - 1];
    const nextCursor =
      hasMore && last
        ? encodeSessionCursor(
            iso(last.seen ?? last.last_at),
            String(last.id),
            (last.agent_id as string | null) ?? null,
          )
        : null;
    return {
      items,
      has_more: hasMore,
      next_cursor: nextCursor,
    };
  }

  /** One session with a breakdown per subagent session, or null. */
  async get(
    tenantId: string,
    sessionId: string,
    withClient: boolean,
  ): Promise<SessionDetail | null> {
    const scope = `FROM requests r
       WHERE r.tenant_id = $1 AND (r.session_id = $2 OR r.parent_session_id = $2)`;
    const [summaryRows, partRows, parentRows] = await Promise.all([
      this.ds.query(
        `WITH q AS (SELECT r.*, $2::varchar AS root ${scope})
         SELECT ${SUMMARY_COLUMNS}
           FROM q LEFT JOIN agent_messages m ON m.request_id = q.id AND m.tenant_id = $1
          GROUP BY q.root, q.agent_id
          ORDER BY requests DESC`,
        [tenantId, sessionId],
      ) as Promise<Row[]>,
      this.ds.query(
        `WITH q AS (SELECT r.* ${scope})
         SELECT q.session_id, ${AGGREGATES}
           FROM q LEFT JOIN agent_messages m ON m.request_id = q.id AND m.tenant_id = $1
          GROUP BY q.session_id
          ORDER BY started_at`,
        [tenantId, sessionId],
      ) as Promise<Row[]>,
      this.ds.query(
        `SELECT parent_session_id FROM requests
          WHERE tenant_id = $1 AND session_id = $2 AND parent_session_id IS NOT NULL
          LIMIT 1`,
        [tenantId, sessionId],
      ) as Promise<Row[]>,
    ]);
    if (summaryRows.length === 0) return null;

    let client: SessionDetail['client'] = null;
    if (withClient) {
      const [latest] = (await this.ds.query(
        `SELECT request_headers FROM requests
          WHERE tenant_id = $1 AND session_id = $2 AND request_headers IS NOT NULL
          ORDER BY timestamp DESC LIMIT 1`,
        [tenantId, sessionId],
      )) as Row[];
      const headers = parseHeaders(latest?.request_headers);
      if (headers) {
        client = {
          user_agent: headers['user-agent'] ?? null,
          project: headers['x-opencode-project'] ?? null,
          client: headers['x-opencode-client'] ?? headers['originator'] ?? null,
        };
      }
    }

    return {
      ...toSummary(summaryRows[0]),
      parent_session_id: (parentRows[0]?.parent_session_id as string | undefined) ?? null,
      parts: partRows.map((row) => ({
        session_id: String(row.session_id),
        is_main: row.session_id === sessionId,
        started_at: iso(row.started_at),
        last_at: iso(row.last_at),
        requests: num(row.requests),
        failed: num(row.failed),
        input_tokens: num(row.input_tokens),
        output_tokens: num(row.output_tokens),
        cost: num(row.cost),
        zero_cost: zeroCost(row),
      })),
      client,
    };
  }
}

function parseHeaders(raw: unknown): Record<string, string> | null {
  if (!raw) return null;
  if (typeof raw === 'object') return raw as Record<string, string>;
  try {
    return JSON.parse(String(raw)) as Record<string, string>;
  } catch {
    return null;
  }
}
