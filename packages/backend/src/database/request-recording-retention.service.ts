import { Injectable, Logger, OnApplicationBootstrap, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron, CronExpression } from '@nestjs/schedule';
import { DataSource, QueryRunner } from 'typeorm';
import { RequestRecordingStorageService } from '../common/services/request-recording-storage.service';
import { SystemEventsService } from '../common/services/system-events.service';
import {
  DEFAULT_RECORDING_RETENTION_DAYS,
  legacyRecordingEnvWarning,
} from '../config/recording-retention';
import { InstanceSettingsService } from '../instance-settings/instance-settings.service';
import { parseInvalidKeyPolicy } from '../instance-settings/invalid-key-settings';
import { ADVISORY_LOCK_KEYS } from './advisory-locks';

const RETENTION_LOCK_KEY = ADVISORY_LOCK_KEYS.recordingRetention;
/** Separate lock, so the hourly invalid-key purge never waits on the daily run. */
const INVALID_KEY_LOCK_KEY = ADVISORY_LOCK_KEYS.invalidKeyRetention;

const TRY_LOCK_SQL = `
  SELECT pg_try_advisory_lock(${RETENTION_LOCK_KEY}::bigint) AS acquired
`;

const UNLOCK_SQL = `SELECT pg_advisory_unlock(${RETENTION_LOCK_KEY}::bigint)`;

/**
 * Effective retention of a row, in days: the harness override, then the
 * organization's value, then the environment default ($1).
 */
const RETENTION_DAYS_SQL = `COALESCE(a.log_retention_days, t.log_retention_days, $1)`;

const SELECT_EXPIRED_SQL = `
  SELECT m.id AS attempt_id, m.recording_key AS storage_key, m.timestamp AS attempt_timestamp
  FROM agent_messages m
  LEFT JOIN agents a ON a.id = m.agent_id
  LEFT JOIN tenants t ON t.id = m.tenant_id
  WHERE m.recording_key IS NOT NULL
    AND m.timestamp < CURRENT_TIMESTAMP - ($2 * INTERVAL '1 day')
    AND m.timestamp < CURRENT_TIMESTAMP - (${RETENTION_DAYS_SQL} * INTERVAL '1 day')
    AND ($4::timestamp IS NULL OR (m.timestamp, m.id) > ($4::timestamp, $5::varchar))
  ORDER BY m.timestamp ASC, m.id ASC
  LIMIT $3
`;

const LOG_PURGE_BATCH = 5000;
/** Recordings handled per pass: each one is a storage call, so keep memory flat. */
const RECORDING_PURGE_BATCH = 1000;

/**
 * Network origin and user-agent keys inside `caller_attribution` (JSON text)
 * expire on the same schedule as `request_headers` and `timeline`.
 */
const STRIP_CALLER_ATTRIBUTION_SQL = `
  CASE
    WHEN caller_attribution IS NOT NULL AND caller_attribution LIKE '{%'
    THEN NULLIF(
      (caller_attribution::jsonb - 'clientIp' - 'clientIpSource' - 'peerIp' - 'peerPort' - 'userAgent'),
      '{}'::jsonb
    )::text
    ELSE caller_attribution
  END
`.trim();

const HAS_CALLER_NETWORK_FIELDS_SQL = (alias: string) =>
  `(${alias}.caller_attribution IS NOT NULL AND ${alias}.caller_attribution LIKE '{%' AND ${alias}.caller_attribution::jsonb ?| ARRAY['clientIp','clientIpSource','peerIp','peerPort','userAgent'])`;

const MIN_RETENTION_DAYS_SQL = `
  SELECT LEAST(
    $1::int,
    COALESCE((SELECT MIN(log_retention_days) FROM tenants WHERE log_retention_days IS NOT NULL), $1::int),
    COALESCE((SELECT MIN(log_retention_days) FROM agents WHERE log_retention_days IS NOT NULL), $1::int)
  )::int AS min_days
`;

/**
 * Expired logs are stripped, not deleted: the row keeps its status, tokens and
 * cost so dashboards and totals stay whole, and loses the captured headers,
 * parameters, timeline, and client network/user-agent attribution. Batched so a
 * first run over a long history never holds one huge transaction.
 *
 * The explicit IS NOT NULL disjunct and `$2` (minimum effective retention)
 * match `IDX_requests_logs_unstripped` so each batch uses an index scan
 * instead of sequentially scanning the whole table.
 */
const STRIP_REQUEST_LOGS_SQL = `
  UPDATE requests SET request_headers = NULL, request_params = NULL, timeline = NULL, caller_attribution = ${STRIP_CALLER_ATTRIBUTION_SQL}
  WHERE id IN (
    SELECT r.id FROM requests r
    LEFT JOIN agents a ON a.id = r.agent_id
    LEFT JOIN tenants t ON t.id = r.tenant_id
    WHERE (r.request_headers IS NOT NULL OR r.request_params IS NOT NULL OR r.timeline IS NOT NULL OR r.caller_attribution IS NOT NULL)
      AND (r.request_headers IS NOT NULL OR r.request_params IS NOT NULL OR r.timeline IS NOT NULL OR ${HAS_CALLER_NETWORK_FIELDS_SQL('r')})
      AND r.timestamp < CURRENT_TIMESTAMP - ($2 * INTERVAL '1 day')
      AND r.timestamp < CURRENT_TIMESTAMP - (${RETENTION_DAYS_SQL} * INTERVAL '1 day')
    ORDER BY r.timestamp ASC
    LIMIT ${LOG_PURGE_BATCH}
  )
  RETURNING id
`;

const STRIP_ATTEMPT_LOGS_SQL = `
  UPDATE agent_messages SET request_headers = NULL, request_params = NULL, caller_attribution = ${STRIP_CALLER_ATTRIBUTION_SQL}
  WHERE id IN (
    SELECT m.id FROM agent_messages m
    LEFT JOIN agents a ON a.id = m.agent_id
    LEFT JOIN tenants t ON t.id = m.tenant_id
    WHERE (m.request_headers IS NOT NULL OR m.request_params IS NOT NULL OR m.caller_attribution IS NOT NULL)
      AND (m.request_headers IS NOT NULL OR m.request_params IS NOT NULL OR ${HAS_CALLER_NETWORK_FIELDS_SQL('m')})
      AND m.timestamp < CURRENT_TIMESTAMP - ($2 * INTERVAL '1 day')
      AND m.timestamp < CURRENT_TIMESTAMP - (${RETENTION_DAYS_SQL} * INTERVAL '1 day')
    ORDER BY m.timestamp ASC
    LIMIT ${LOG_PURGE_BATCH}
  )
  RETURNING id
`;

/**
 * Finished trigger deliveries follow the same retention as request logs
 * (harness → organization → environment). Their attempt logs cascade.
 * Queued rows are never removed here.
 */
const DELETE_TRIGGER_EVENTS_SQL = `
  DELETE FROM trigger_events
  WHERE id IN (
    SELECT e.id FROM trigger_events e
    LEFT JOIN agents a ON a.id = e.agent_id
    LEFT JOIN tenants t ON t.id = e.tenant_id
    WHERE e.status IN ('delivered', 'failed')
      AND e.created_at < CURRENT_TIMESTAMP - (${RETENTION_DAYS_SQL} * INTERVAL '1 day')
    LIMIT ${LOG_PURGE_BATCH}
  )
  RETURNING id
`;

/**
 * Proxy logs follow the proxy's own retention, then the workspace's, then the
 * environment default. The daily statistics are never removed here.
 */
const DELETE_PROXY_LOGS_SQL = `
  DELETE FROM proxy_logs
  WHERE id IN (
    SELECT l.id FROM proxy_logs l
    LEFT JOIN proxy_servers p ON p.id = l.proxy_id
    LEFT JOIN tenants t ON t.id = l.tenant_id
    WHERE l.started_at < CURRENT_TIMESTAMP
      - (COALESCE(p.log_retention_days, t.log_retention_days, $1) * INTERVAL '1 day')
    LIMIT ${LOG_PURGE_BATCH}
  )
  RETURNING id
`;

/**
 * Stored responses, chat completions and async results follow the retention of
 * request logs: they hold the same prompts and answers (ADR 0021).
 */
const DELETE_STORED_RESPONSES_SQL = `
  DELETE FROM stored_responses
  WHERE id IN (
    SELECT s.id FROM stored_responses s
    LEFT JOIN agents a ON a.id = s.agent_id
    LEFT JOIN tenants t ON t.id = s.tenant_id
    WHERE s.created_at < CURRENT_TIMESTAMP - (${RETENTION_DAYS_SQL} * INTERVAL '1 day')
    LIMIT ${LOG_PURGE_BATCH}
  )
  RETURNING id
`;

/** A conversation expires that long after it was last used. */
const DELETE_CONVERSATIONS_SQL = `
  DELETE FROM gateway_conversations
  WHERE id IN (
    SELECT c.id FROM gateway_conversations c
    LEFT JOIN agents a ON a.id = c.agent_id
    LEFT JOIN tenants t ON t.id = c.tenant_id
    WHERE c.updated_at < CURRENT_TIMESTAMP - (${RETENTION_DAYS_SQL} * INTERVAL '1 day')
    LIMIT ${LOG_PURGE_BATCH}
  )
  RETURNING id
`;

/**
 * Requests refused before the key resolved to a harness (#769) keep their own,
 * shorter retention in hours ($1): THINKER_INVALID_KEY_RETENTION_HOURS or the
 * instance setting. Rows are aggregates, so they are deleted outright.
 */
const DELETE_INVALID_KEY_REQUESTS_SQL = `
  DELETE FROM invalid_key_requests
  WHERE id IN (
    SELECT id FROM invalid_key_requests
    WHERE last_seen_at < CURRENT_TIMESTAMP - ($1 * INTERVAL '1 hour')
    LIMIT ${LOG_PURGE_BATCH}
  )
  RETURNING id
`;

const DELETE_METADATA_SQL = `
  UPDATE agent_messages
  SET recording_key = NULL
  WHERE id = $1 AND recording_key = $2
  RETURNING id
`;

interface ExpiredRecording {
  attempt_id: string;
  storage_key: string;
  attempt_timestamp?: string | Date;
}

interface PurgeCursor {
  timestamp: string | Date;
  id: string;
}

interface StageStats {
  count: number;
  batches: number;
  durationMs: number;
}

const STALL_ALERT_WINDOW_MS = 60 * 60_000;

/** Rows returned by an UPDATE ... RETURNING, whichever shape the driver uses. */
function affectedRows(result: unknown): number {
  if (!Array.isArray(result)) return 0;
  const rows: unknown = Array.isArray(result[0]) ? result[0] : result;
  return Array.isArray(rows) ? rows.length : 0;
}

@Injectable()
export class RequestRecordingRetentionService implements OnApplicationBootstrap {
  private readonly logger = new Logger(RequestRecordingRetentionService.name);
  readonly retentionDays: number;

  constructor(
    private readonly dataSource: DataSource,
    config: ConfigService,
    private readonly storage: RequestRecordingStorageService,
    @Optional() private readonly instanceSettings?: InstanceSettingsService,
    @Optional() private readonly alerts?: SystemEventsService,
  ) {
    this.retentionDays =
      config.get<number>('app.requestRecordingRetentionDays') ?? DEFAULT_RECORDING_RETENTION_DAYS;
  }

  /** Runs after every onModuleInit, so the storage backend is already prepared. */
  onApplicationBootstrap(): void {
    const legacy = legacyRecordingEnvWarning(process.env);
    if (legacy) this.logger.warn(legacy);
    this.logger.log(
      `Request recordings: retention ${this.retentionDays} days, storage ${
        this.storage.backend ?? 'unavailable'
      }`,
    );
  }

  @Cron(CronExpression.EVERY_DAY_AT_2AM, {
    name: 'request-recording-retention',
    waitForCompletion: true,
  })
  async deleteExpiredRecordings(): Promise<number> {
    const queryRunner = this.dataSource.createQueryRunner();
    let acquired = false;
    try {
      await queryRunner.connect();
      const lockRows = (await queryRunner.query(TRY_LOCK_SQL)) as Array<{ acquired?: boolean }>;
      acquired = lockRows[0]?.acquired === true;
      if (!acquired) return 0;

      const runStartedAt = Date.now();
      const minRetentionDays = await this.resolveMinRetentionDays(queryRunner);
      const recordingsStartedAt = Date.now();
      let deleted = 0;
      let recordingBatches = 0;
      let stalledRecordingBatches = 0;
      let cursor: PurgeCursor | null = null;
      for (;;) {
        const recordings = await this.findExpiredBatch(
          queryRunner,
          this.retentionDays,
          minRetentionDays,
          cursor,
        );
        recordingBatches++;
        const batchDeleted = await this.deleteRecordings(queryRunner, recordings);
        deleted += batchDeleted;
        if (recordings.length > 0 && batchDeleted === 0) {
          stalledRecordingBatches++;
        }
        if (recordings.length < RECORDING_PURGE_BATCH) break;
        const last = recordings[recordings.length - 1]!;
        if (!last.attempt_timestamp) break;
        cursor = { timestamp: last.attempt_timestamp, id: last.attempt_id };
      }
      const recordingsDurationMs = Date.now() - recordingsStartedAt;

      if (stalledRecordingBatches > 0) {
        const msg = `Recording retention had ${stalledRecordingBatches} stalled batch(es) with zero deletions (deleted=${deleted}, batches=${recordingBatches}, duration=${recordingsDurationMs}ms)`;
        this.logger.warn(msg);
        this.alerts?.record({
          tenantId: null,
          level: 'warning',
          type: 'maintenance.stalled',
          title: 'Recording retention batch made no progress',
          message: msg,
          entityType: 'maintenance',
          entityId: 'request-recording-retention',
          entityName: 'Request recording retention',
          dedupeKey: 'maintenance.stalled:recording-retention',
          dedupeWindowMs: STALL_ALERT_WINDOW_MS,
          metadata: {
            stage: 'recordings',
            stalled_batches: stalledRecordingBatches,
            batches: recordingBatches,
            deleted,
            duration_ms: recordingsDurationMs,
          },
        });
      }

      if (deleted > 0) {
        this.logger.log(
          `Deleted ${deleted} expired Provider Attempt recording(s) in ${recordingBatches} batch(es) (${recordingsDurationMs}ms)`,
        );
      }
      const requests = await this.stripLogs(queryRunner, STRIP_REQUEST_LOGS_SQL, [
        this.retentionDays,
        minRetentionDays,
      ]);
      const attempts = await this.stripLogs(queryRunner, STRIP_ATTEMPT_LOGS_SQL, [
        this.retentionDays,
        minRetentionDays,
      ]);
      if (requests.count + attempts.count > 0) {
        this.logger.log(
          `Cleared expired logs of ${requests.count} Request(s) (${requests.batches} batch(es), ${requests.durationMs}ms) and ${attempts.count} Provider Attempt(s) (${attempts.batches} batch(es), ${attempts.durationMs}ms)`,
        );
      }
      const triggerEvents = await this.stripLogs(queryRunner, DELETE_TRIGGER_EVENTS_SQL);
      if (triggerEvents.count > 0) {
        this.logger.log(
          `Deleted ${triggerEvents.count} expired trigger delivery event(s) in ${triggerEvents.batches} batch(es) (${triggerEvents.durationMs}ms)`,
        );
      }
      const proxyLogs = await this.stripLogs(queryRunner, DELETE_PROXY_LOGS_SQL);
      if (proxyLogs.count > 0) {
        this.logger.log(
          `Deleted ${proxyLogs.count} expired proxy log(s) in ${proxyLogs.batches} batch(es) (${proxyLogs.durationMs}ms)`,
        );
      }
      const responses = await this.stripLogs(queryRunner, DELETE_STORED_RESPONSES_SQL);
      const conversations = await this.stripLogs(queryRunner, DELETE_CONVERSATIONS_SQL);
      if (responses.count + conversations.count > 0) {
        this.logger.log(
          `Deleted ${responses.count} expired stored response(s) (${responses.batches} batch(es), ${responses.durationMs}ms) and ${conversations.count} conversation(s) (${conversations.batches} batch(es), ${conversations.durationMs}ms)`,
        );
      }
      const totalDurationMs = Date.now() - runStartedAt;
      this.logger.log(
        `Retention run finished in ${totalDurationMs}ms (recordings=${deleted}/${recordingBatches}b, requests=${requests.count}/${requests.batches}b, attempts=${attempts.count}/${attempts.batches}b, triggers=${triggerEvents.count}/${triggerEvents.batches}b, proxyLogs=${proxyLogs.count}/${proxyLogs.batches}b, responses=${responses.count}/${responses.batches}b, conversations=${conversations.count}/${conversations.batches}b)`,
      );
      return deleted;
    } catch (error) {
      this.logger.error(
        `Request recording retention failed: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return 0;
    } finally {
      if (acquired) await queryRunner.query(UNLOCK_SQL).catch(() => undefined);
      await queryRunner.release().catch(() => undefined);
    }
  }

  /** Hourly purge of the invalid-key request log (#769). */
  @Cron(CronExpression.EVERY_HOUR, {
    name: 'invalid-key-request-retention',
    waitForCompletion: true,
  })
  async deleteExpiredInvalidKeyRequests(): Promise<number> {
    const hours = (this.instanceSettings?.invalidKeyPolicy() ?? parseInvalidKeyPolicy())
      .retentionHours;
    const queryRunner = this.dataSource.createQueryRunner();
    let acquired = false;
    try {
      await queryRunner.connect();
      const lockRows = (await queryRunner.query(
        `SELECT pg_try_advisory_lock(${INVALID_KEY_LOCK_KEY}::bigint) AS acquired`,
      )) as Array<{ acquired?: boolean }>;
      acquired = lockRows[0]?.acquired === true;
      if (!acquired) return 0;
      const startedAt = Date.now();
      let total = 0;
      let batches = 0;
      for (;;) {
        const count = affectedRows(
          await queryRunner.query(DELETE_INVALID_KEY_REQUESTS_SQL, [hours]),
        );
        batches++;
        total += count;
        if (count < LOG_PURGE_BATCH) break;
      }
      if (total > 0) {
        this.logger.log(
          `Deleted ${total} expired invalid-key request row(s) in ${batches} batch(es) (${Date.now() - startedAt}ms)`,
        );
      }
      return total;
    } catch (error) {
      this.logger.error(
        `Invalid-key request retention failed: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return 0;
    } finally {
      if (acquired) {
        await queryRunner
          .query(`SELECT pg_advisory_unlock(${INVALID_KEY_LOCK_KEY}::bigint)`)
          .catch(() => undefined);
      }
      await queryRunner.release().catch(() => undefined);
    }
  }

  private async findExpiredBatch(
    queryRunner: QueryRunner,
    retentionDays: number,
    minRetentionDays: number,
    cursor: PurgeCursor | null,
  ): Promise<ExpiredRecording[]> {
    return queryRunner.query(SELECT_EXPIRED_SQL, [
      retentionDays,
      minRetentionDays,
      RECORDING_PURGE_BATCH,
      cursor?.timestamp ?? null,
      cursor?.id ?? null,
    ]) as Promise<ExpiredRecording[]>;
  }

  private async resolveMinRetentionDays(queryRunner: QueryRunner): Promise<number> {
    const rows = (await queryRunner.query(MIN_RETENTION_DAYS_SQL, [this.retentionDays])) as Array<{
      min_days?: number | string | null;
    }>;
    const parsed = Number(rows?.[0]?.min_days);
    return Number.isFinite(parsed) && parsed > 0
      ? Math.min(parsed, this.retentionDays)
      : this.retentionDays;
  }

  private async stripLogs(
    queryRunner: QueryRunner,
    sql: string,
    params: unknown[] = [this.retentionDays],
  ): Promise<StageStats> {
    const startedAt = Date.now();
    let count = 0;
    let batches = 0;
    for (;;) {
      const batchCount = affectedRows(await queryRunner.query(sql, params));
      batches++;
      count += batchCount;
      if (batchCount < LOG_PURGE_BATCH) {
        return { count, batches, durationMs: Date.now() - startedAt };
      }
    }
  }

  private async deleteRecordings(
    queryRunner: QueryRunner,
    recordings: ExpiredRecording[],
  ): Promise<number> {
    let deleted = 0;
    for (const recording of recordings) {
      try {
        await this.storage.delete(recording.storage_key);
        deleted += affectedRows(
          await queryRunner.query(DELETE_METADATA_SQL, [
            recording.attempt_id,
            recording.storage_key,
          ]),
        );
      } catch (error) {
        this.logger.warn(
          `Could not delete Provider Attempt recording ${recording.attempt_id}: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      }
    }
    return deleted;
  }
}
