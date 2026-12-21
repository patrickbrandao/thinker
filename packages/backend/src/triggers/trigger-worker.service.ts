import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { randomUUID } from 'node:crypto';
import type { TriggerType } from 'thinker-shared';
import { decryptWithAny, getDecryptionSecrets } from '../common/utils/crypto.util';
import {
  runWithOutboundScope,
  summarizeEgress,
  type OutboundScope,
} from '../common/outbound/outbound-proxy';
import { ProxyEgressService } from '../proxy-servers/proxy-egress.service';
import { SystemEventsService } from '../common/services/system-events.service';
import { deliver, type DeliveryResult } from './trigger-senders';
import { DELIVERY_GRACE_MS, withDeliveryDeadline } from './delivery-deadline';
import { allowsPrivateDestination } from '../common/utils/private-url-policy';
import { TriggerDispatchService } from './trigger-dispatch.service';
import { isHttpTrigger, type TriggerConfig, type TriggerSecrets } from './trigger-config';
import type { TemplateVars } from './trigger-template';

const POLL_MS = 10_000;
const CONCURRENCY = 10;
/**
 * Claim at most one concurrent wave per pass so every claimed row starts
 * delivering immediately and finishes well inside the 5-minute lease
 * (1 × max timeout_seconds + grace <= 65s << 300s).
 */
const BATCH = CONCURRENCY;
/** A row left in `delivering` this long belonged to a replica that died mid-send. */
const STALE_DELIVERING = `INTERVAL '5 minutes'`;

interface QueueRow {
  id: string;
  tenant_id: string;
  trigger_id: string | null;
  event_type: string;
  payload: TemplateVars | string;
  attempts: number;
  claim_id?: string | null;
}

interface TriggerRow {
  id: string;
  name: string;
  type: TriggerType;
  enabled: boolean;
  config: TriggerConfig | string;
  secrets_encrypted: string | null;
  max_retries: number;
  retry_delay_seconds: number;
  timeout_seconds: number;
  allow_private_destination: boolean | null;
}

export function decryptSecrets(stored: string | null): TriggerSecrets {
  if (!stored) return {};
  return JSON.parse(decryptWithAny(stored, getDecryptionSecrets()).plaintext) as TriggerSecrets;
}

function parseJson<T>(value: T | string): T {
  return typeof value === 'string' ? (JSON.parse(value) as T) : value;
}

/**
 * Delivers queued trigger events. Rows are claimed with SKIP LOCKED, so any
 * number of replicas can poll the same table. Every failure is retried until
 * the trigger's max_retries runs out, with a fixed delay between attempts.
 */
@Injectable()
export class TriggerWorkerService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(TriggerWorkerService.name);
  private timer: ReturnType<typeof setInterval> | undefined;
  private kickTimer: ReturnType<typeof setTimeout> | undefined;
  private running = false;
  private rerun = false;
  private readonly defaultFrom: string;

  constructor(
    private readonly ds: DataSource,
    private readonly dispatch: TriggerDispatchService,
    config: ConfigService,
    @Optional() private readonly egress?: ProxyEgressService,
    @Optional() private readonly alerts?: SystemEventsService,
  ) {
    this.defaultFrom =
      config.get<string>('app.emailFrom') ||
      config.get<string>('app.notificationFromEmail', 'noreply@thinker.example.com');
  }

  onApplicationBootstrap(): void {
    this.dispatch.setQueuedListener(() => this.kick());
    this.timer = setInterval(() => void this.run(), POLL_MS);
    this.timer.unref?.();
    this.kick();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
    if (this.kickTimer) clearTimeout(this.kickTimer);
  }

  /** Runs the queue soon, coalescing bursts of new events. */
  kick(): void {
    if (this.kickTimer) return;
    this.kickTimer = setTimeout(() => {
      this.kickTimer = undefined;
      void this.run();
    }, 250);
    this.kickTimer.unref?.();
  }

  async run(): Promise<void> {
    if (this.running) {
      this.rerun = true;
      return;
    }
    this.running = true;
    try {
      do {
        this.rerun = false;
        const rows = await this.claim();
        for (let i = 0; i < rows.length; i += CONCURRENCY) {
          await Promise.all(rows.slice(i, i + CONCURRENCY).map((row) => this.process(row)));
        }
        if (rows.length === BATCH) this.rerun = true;
      } while (this.rerun);
    } catch (err) {
      this.logger.error(`Trigger queue run failed: ${err instanceof Error ? err.message : err}`);
    } finally {
      this.running = false;
    }
  }

  private async claim(): Promise<QueueRow[]> {
    const claimId = randomUUID();
    const result = (await this.ds.query(
      `WITH by_trigger AS (
         SELECT id, tenant_id, next_attempt_at,
                ROW_NUMBER() OVER (
                  PARTITION BY tenant_id, COALESCE(trigger_id, '')
                  ORDER BY next_attempt_at ASC, id ASC
                ) AS trigger_rank
           FROM trigger_events
          WHERE (status = 'pending' AND next_attempt_at <= NOW())
             OR (status = 'delivering' AND updated_at < NOW() - ${STALE_DELIVERING})
       ),
       ranked AS (
         SELECT id, next_attempt_at,
                ROW_NUMBER() OVER (
                  PARTITION BY tenant_id
                  ORDER BY trigger_rank ASC, next_attempt_at ASC, id ASC
                ) AS tenant_rank
           FROM by_trigger
       )
       UPDATE trigger_events
          SET status = 'delivering', claim_id = $1, updated_at = NOW()
        WHERE id IN (
          SELECT te.id
            FROM trigger_events te
            JOIN ranked ON ranked.id = te.id
           WHERE (te.status = 'pending' AND te.next_attempt_at <= NOW())
              OR (te.status = 'delivering' AND te.updated_at < NOW() - ${STALE_DELIVERING})
           ORDER BY ranked.tenant_rank ASC, ranked.next_attempt_at ASC
           LIMIT ${BATCH}
           FOR UPDATE OF te SKIP LOCKED)
        RETURNING id, tenant_id, trigger_id, event_type, payload, attempts, claim_id`,
      [claimId],
    )) as unknown;
    const rows = Array.isArray(result) && Array.isArray(result[0]) ? result[0] : result;
    return (rows ?? []) as QueueRow[];
  }

  /**
   * One attempt for a claimed row; records the log and the next state.
   * `manual` (the test screen) delivers even through a disabled trigger.
   */
  async process(row: QueueRow, manual = false): Promise<DeliveryResult> {
    const attempt = row.attempts + 1;
    const startedAt = new Date();
    const trigger = row.trigger_id
      ? (
          (await this.ds.query(
            `SELECT id, name, type, enabled, config, secrets_encrypted, max_retries,
                  retry_delay_seconds, timeout_seconds, allow_private_destination
             FROM triggers WHERE id = $1 AND tenant_id = $2`,
            [row.trigger_id, row.tenant_id],
          )) as TriggerRow[]
        )[0]
      : undefined;

    let result: DeliveryResult;
    let final = false;
    let scope: OutboundScope | undefined;
    if (!trigger) {
      result = { success: false, statusCode: null, error: 'Trigger was deleted', response: null };
      final = true;
    } else if (!trigger.enabled && !manual && row.event_type !== 'test') {
      result = { success: false, statusCode: null, error: 'Trigger is disabled', response: null };
      final = true;
    } else {
      try {
        const vars: TemplateVars = {
          ...parseJson<TemplateVars>(row.payload),
          'trigger.name': trigger.name,
          'delivery.attempt': String(attempt),
        };
        // Webhook, Telegram, e-mail and GELF over HTTP go out through the
        // trigger's proxy chain (syslog, RELP and GELF over UDP/TCP are not HTTP).
        scope = !isHttpTrigger(trigger.type, parseJson<TriggerConfig>(trigger.config))
          ? undefined
          : await this.egress?.scopeForTarget(row.tenant_id, 'trigger', trigger.id, trigger.name);
        const timeoutMs = trigger.timeout_seconds * 1000;
        result = await withDeliveryDeadline(
          runWithOutboundScope(scope, () =>
            deliver({
              type: trigger.type,
              config: parseJson<TriggerConfig>(trigger.config),
              secrets: decryptSecrets(trigger.secrets_encrypted),
              eventType: row.event_type,
              vars,
              timeoutMs,
              allowPrivate: allowsPrivateDestination(trigger.allow_private_destination),
              defaultFrom: this.defaultFrom,
              fallbackRecipient: () => this.ownerEmail(row.tenant_id),
            }),
          ),
          timeoutMs + DELIVERY_GRACE_MS,
        );
      } catch (err) {
        result = {
          success: false,
          statusCode: null,
          error: err instanceof Error ? err.message : String(err),
          response: null,
        };
      }
    }

    await this.ds.query(
      `INSERT INTO trigger_event_logs
         (id, event_id, tenant_id, attempt, started_at, duration_ms, success, status_code, error,
          response, egress, egress_hops)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12::jsonb)`,
      [
        randomUUID(),
        row.id,
        row.tenant_id,
        attempt,
        startedAt.toISOString(),
        Date.now() - startedAt.getTime(),
        result.success,
        result.statusCode,
        result.error,
        result.response,
        scope && scope.hops.length > 0 ? JSON.stringify(summarizeEgress(scope.hops)) : null,
        scope && scope.hops.length > 0 ? JSON.stringify(scope.hops) : null,
      ],
    );

    const claimId = row.claim_id ?? null;
    if (result.success) {
      await this.ds.query(
        `UPDATE trigger_events
            SET status = 'delivered', claim_id = NULL, attempts = $2, last_error = NULL,
                delivered_at = NOW(), next_attempt_at = NULL, updated_at = NOW()
          WHERE id = $1 AND status = 'delivering' AND claim_id IS NOT DISTINCT FROM $3`,
        [row.id, attempt, claimId],
      );
    } else if (final || !trigger || attempt > trigger.max_retries) {
      await this.ds.query(
        `UPDATE trigger_events
            SET status = 'failed', claim_id = NULL, attempts = $2, last_error = $3,
                next_attempt_at = NULL, updated_at = NOW()
          WHERE id = $1 AND status = 'delivering' AND claim_id IS NOT DISTINCT FROM $4`,
        [row.id, attempt, result.error, claimId],
      );
      if (!manual) this.alertFailure(row, trigger, attempt, result);
    } else {
      await this.ds.query(
        `UPDATE trigger_events
            SET status = 'pending', claim_id = NULL, attempts = $2, last_error = $3,
                updated_at = NOW(),
                next_attempt_at = NOW() + ($4::int * INTERVAL '1 second')
          WHERE id = $1 AND status = 'delivering' AND claim_id IS NOT DISTINCT FROM $5`,
        [row.id, attempt, result.error, trigger.retry_delay_seconds, claimId],
      );
    }
    return result;
  }

  /**
   * trigger.failed alert once a delivery gives up. No recursion: a failed
   * trigger.failed delivery raises nothing, and the trigger that failed is
   * never told about itself.
   */
  private alertFailure(
    row: QueueRow,
    trigger: TriggerRow | undefined,
    attempts: number,
    result: DeliveryResult,
  ): void {
    if (!this.alerts || row.event_type === 'trigger.failed' || row.event_type === 'test') return;
    const name = trigger?.name ?? 'deleted trigger';
    this.alerts.record({
      tenantId: row.tenant_id,
      level: 'error',
      type: 'trigger.failed',
      title: `Trigger "${name}" failed to deliver ${row.event_type}`,
      message: `Gave up after ${attempts} attempt${attempts === 1 ? '' : 's'}: ${result.error ?? 'unknown error'}`,
      entityType: 'trigger',
      entityId: row.trigger_id,
      entityName: name,
      metadata: {
        trigger_type: trigger?.type ?? null,
        event_type: row.event_type,
        event_id: row.id,
        attempts,
        status_code: result.statusCode,
      },
      excludeTriggerId: row.trigger_id,
      vars: { 'trigger.failed_event': row.event_type, 'trigger.error': result.error ?? '' },
    });
  }

  /** Claims and delivers one specific row now (the test button). */
  async deliverNow(eventId: string, tenantId: string): Promise<DeliveryResult | null> {
    const claimId = randomUUID();
    const result = (await this.ds.query(
      `UPDATE trigger_events SET status = 'delivering', claim_id = $3, updated_at = NOW()
        WHERE id = $1 AND tenant_id = $2 AND status = 'pending'
        RETURNING id, tenant_id, trigger_id, event_type, payload, attempts, claim_id`,
      [eventId, tenantId, claimId],
    )) as unknown;
    const rows = (
      Array.isArray(result) && Array.isArray(result[0]) ? result[0] : result
    ) as QueueRow[];
    return rows?.[0] ? this.process(rows[0], true) : null;
  }

  private async ownerEmail(tenantId: string): Promise<string | null> {
    const rows = (await this.ds.query(
      `SELECT COALESCE(
                (SELECT ou.email FROM organization_members om
                   JOIN "user" ou ON ou.id = om.user_id
                  WHERE om.tenant_id = t.id AND om.role = 'owner'
                  ORDER BY om.created_at ASC LIMIT 1),
                u.email, t.email) AS email
         FROM tenants t
         LEFT JOIN "user" u ON u.id = t.owner_user_id
        WHERE t.id = $1`,
      [tenantId],
    )) as Array<{ email: string | null }>;
    return rows[0]?.email ?? null;
  }
}
