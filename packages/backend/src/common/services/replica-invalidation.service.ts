import { Injectable, Logger, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { Client, type ClientConfig, type Notification } from 'pg';
import { randomUUID } from 'node:crypto';

export const INVALIDATION_CHANNEL = 'thinker_invalidate';
const RECONNECT_DELAY_MS = 3_000;

export type InvalidationMessage =
  | { kind: 'routing_agent'; agentId: string }
  | { kind: 'routing_tenant'; tenantId: string }
  | { kind: 'routing_model_params'; agentId: string }
  | { kind: 'agent_resolve'; tenantId: string; agentName: string }
  | { kind: 'agent_resolve_tenant'; tenantId: string }
  | { kind: 'agent_keys' };

type WireEnvelope = InvalidationMessage & { origin: string };
type InvalidationHandler = (msg: InvalidationMessage) => void;

interface PgPoolLike {
  options?: ClientConfig;
}

/**
 * Lightweight PostgreSQL LISTEN/NOTIFY invalidation bus so cache mutations on
 * one replica drop matching in-memory caches on peer replicas within milliseconds
 * without requiring Redis. Each process tags its payloads with a random `origin`
 * id so its own notifications are ignored locally.
 */
@Injectable()
export class ReplicaInvalidationService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ReplicaInvalidationService.name);
  private readonly origin = randomUUID();
  private readonly handlers = new Set<InvalidationHandler>();
  private client: Client | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private destroyed = false;

  constructor(@Optional() private readonly ds?: DataSource) {}

  onModuleInit(): void {
    if (process.env.NODE_ENV === 'test') return;
    void this.connectListener();
  }

  async onModuleDestroy(): Promise<void> {
    this.destroyed = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    const client = this.client;
    this.client = null;
    if (client) {
      client.removeAllListeners();
      await client.end().catch(() => undefined);
    }
    this.handlers.clear();
  }

  subscribe(handler: InvalidationHandler): () => void {
    this.handlers.add(handler);
    return () => {
      this.handlers.delete(handler);
    };
  }

  publish(message: InvalidationMessage): void {
    if (!this.ds || typeof this.ds.query !== 'function' || !this.ds.isInitialized) return;
    const payload = JSON.stringify({ ...message, origin: this.origin });
    void this.ds
      .query(`SELECT pg_notify($1, $2)`, [INVALIDATION_CHANNEL, payload])
      .catch((err: unknown) => {
        this.logger.warn(
          `Failed to publish replica invalidation (${message.kind}): ${err instanceof Error ? err.message : String(err)}`,
        );
      });
  }

  /** Exposed for unit tests to simulate an incoming PostgreSQL notification. */
  handlePayload(raw: string | undefined): void {
    if (!raw) return;
    let parsed: WireEnvelope;
    try {
      parsed = JSON.parse(raw) as WireEnvelope;
    } catch {
      return;
    }
    if (!parsed || typeof parsed !== 'object' || parsed.origin === this.origin) return;
    const msg = { ...parsed } as Record<string, unknown>;
    delete msg.origin;
    for (const handler of this.handlers) {
      try {
        handler(msg as unknown as InvalidationMessage);
      } catch {
        // Best-effort fan-out: one failing listener must not block peers.
      }
    }
  }

  private resolveClientConfig(): ClientConfig | null {
    const driver = this.ds?.driver as { master?: PgPoolLike } | undefined;
    const options = driver?.master?.options;
    if (!options || typeof options !== 'object') return null;
    return { ...options };
  }

  private async connectListener(): Promise<void> {
    if (this.destroyed || this.client) return;
    const config = this.resolveClientConfig();
    if (!config) return;

    const client = new Client(config);
    client.on('notification', (msg: Notification) => {
      if (msg.channel === INVALIDATION_CHANNEL) this.handlePayload(msg.payload);
    });
    const onDisconnect = () => {
      if (this.client === client) this.client = null;
      client.removeAllListeners();
      void client.end().catch(() => undefined);
      this.scheduleReconnect();
    };
    client.on('error', (err) => {
      this.logger.warn(`Replica invalidation listener error: ${err.message}`);
      onDisconnect();
    });
    client.on('end', onDisconnect);

    try {
      await client.connect();
      if (this.destroyed) {
        await client.end().catch(() => undefined);
        return;
      }
      await client.query(`LISTEN ${INVALIDATION_CHANNEL}`);
      this.client = client;
    } catch (err) {
      this.logger.warn(
        `Replica invalidation LISTEN failed: ${err instanceof Error ? err.message : String(err)}`,
      );
      client.removeAllListeners();
      await client.end().catch(() => undefined);
      this.scheduleReconnect();
    }
  }

  private scheduleReconnect(): void {
    if (this.destroyed || this.reconnectTimer) return;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      void this.connectListener();
    }, RECONNECT_DELAY_MS);
    if (typeof this.reconnectTimer === 'object' && 'unref' in this.reconnectTimer) {
      this.reconnectTimer.unref();
    }
  }
}
