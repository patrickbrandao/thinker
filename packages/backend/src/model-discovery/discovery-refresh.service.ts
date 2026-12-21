import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
  Optional,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Like, Repository } from 'typeorm';
import type { Subscription } from 'rxjs';
import { TenantProvider } from '../entities/tenant-provider.entity';
import {
  TriggerSignalService,
  type TriggerSignal,
} from '../common/services/trigger-signal.service';
import { isContextLengthText } from '../routing/proxy/upstream-error-classifier';
import { isModelUnavailable } from '../triggers/trigger-listener.service';
import { LocalServerRefreshService } from './local-server-refresh.service';
import { ModelDiscoveryService } from './model-discovery.service';

/** Default hours between two periodic rediscoveries of every connection. */
export const DEFAULT_DISCOVERY_INTERVAL_HOURS = 6;
/** Minimum time between two rediscoveries of one connection after a model error. */
export const MODEL_ERROR_REDISCOVERY_COOLDOWN_MS = 5 * 60_000;
/** Maximum wall-clock time a single connection may hold a periodic refresh round. */
export const PER_CONNECTION_DISCOVERY_TIMEOUT_MS = 30_000;
/** Lets the server finish starting before it calls out. */
const LOCAL_BOOT_DELAY_MS = 15_000;
const LOCAL_REFRESH_CONCURRENCY = 4;
/** At most one read of a local server per this long because of its traffic. */
const LOCAL_READ_COOLDOWN_MS = 10 * 60 * 1000;
const MAX_TRACKED = 5_000;

/** `THINKER_DISCOVERY_INTERVAL_HOURS`: hours between rounds, 0 turns them off. */
export function discoveryIntervalMs(env: NodeJS.ProcessEnv = process.env): number {
  const raw = env.THINKER_DISCOVERY_INTERVAL_HOURS;
  if (raw === undefined || raw.trim() === '') return DEFAULT_DISCOVERY_INTERVAL_HOURS * 3_600_000;
  const hours = Number(raw);
  if (!Number.isFinite(hours) || hours <= 0) return 0;
  return Math.max(hours, 0.25) * 3_600_000;
}

type AttemptSignal = Extract<TriggerSignal, { kind: 'attempt' }>;

/**
 * Keeps each connection's model list current so routes go out of and back
 * into service without a manual refresh:
 * - every THINKER_DISCOVERY_INTERVAL_HOURS (default 6, 0 off) every active
 *   connection is rediscovered, one at a time;
 * - when a provider says a model does not exist (the `model.error`
 *   heuristic), that connection alone is rediscovered in the background, at
 *   most once per MODEL_ERROR_REDISCOVERY_COOLDOWN_MS.
 * Registered local servers follow the same two rules, plus one read shortly
 * after boot and one after an answer while a model's running window is still
 * unknown (LocalServerRefreshService).
 * All of it is traffic to configured connections, never phone-home. The
 * manual refresh stays as it is.
 */
@Injectable()
export class DiscoveryRefreshService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(DiscoveryRefreshService.name);
  private timer: ReturnType<typeof setInterval> | null = null;
  private bootTimer: ReturnType<typeof setTimeout> | null = null;
  private subscription: Subscription | null = null;
  private running = false;
  private localRunning = false;
  /** Connection id → last read of a local server because of its traffic. */
  private readonly lastLocalRead = new Map<string, number>();
  /** Connection id → last rediscovery triggered by a model error. */
  private readonly lastReaction = new Map<string, number>();
  private readonly inFlight = new Set<string>();

  constructor(
    @InjectRepository(TenantProvider)
    private readonly providerRepo: Repository<TenantProvider>,
    private readonly discovery: ModelDiscoveryService,
    @Optional() private readonly signals?: TriggerSignalService,
    @Optional() private readonly localServers?: LocalServerRefreshService,
  ) {}

  /** Clock, overridable in tests. */
  protected now(): number {
    return Date.now();
  }

  /** Per-connection wall-clock cap for periodic discovery, overridable in tests. */
  protected connectionTimeoutMs(): number {
    return PER_CONNECTION_DISCOVERY_TIMEOUT_MS;
  }

  private async discoverWithTimeout(provider: TenantProvider): Promise<unknown> {
    const limitMs = this.connectionTimeoutMs();
    const task = this.discovery.discoverModels(provider);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        // Avoid unhandled rejection if the slow discovery settles after we moved on.
        void task.catch(() => undefined);
        reject(new Error(`discovery timed out after ${limitMs}ms`));
      }, limitMs);
      timer.unref?.();
    });
    try {
      return await Promise.race([task, timeout]);
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }

  onApplicationBootstrap(): void {
    const interval = discoveryIntervalMs();
    if (interval > 0) {
      this.timer = setInterval(() => void this.refreshAll(), interval);
      this.timer.unref?.();
      this.bootTimer = setTimeout(() => void this.refreshLocalServers(), LOCAL_BOOT_DELAY_MS);
      this.bootTimer.unref?.();
    }
    this.subscription =
      this.signals?.signals().subscribe((signal) => {
        if (signal.kind === 'attempt') void this.onAttempt(signal);
      }) ?? null;
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
    if (this.bootTimer) clearTimeout(this.bootTimer);
    this.subscription?.unsubscribe();
  }

  /** One periodic round over every active connection. Never overlaps itself. */
  async refreshAll(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      const providers = await this.providerRepo.find({ where: { is_active: true } });
      for (const provider of providers) {
        if (provider.provider.startsWith('custom:')) continue;
        await this.discoverWithTimeout(provider).catch((err) => {
          this.logger.warn(`Periodic discovery failed for ${provider.provider}: ${String(err)}`);
        });
      }
    } catch (err) {
      this.logger.warn(`Periodic discovery round failed: ${String(err)}`);
    } finally {
      this.running = false;
    }
    await this.refreshLocalServers();
  }

  /**
   * Reads every registered local server again: after each round, and once
   * shortly after boot, because a server's loaded model and window change far
   * more often than a cloud catalog.
   */
  async refreshLocalServers(): Promise<void> {
    if (!this.localServers || this.localRunning) return;
    this.localRunning = true;
    try {
      const connections = await this.providerRepo.find({
        where: { is_active: true, provider: Like('custom:%') },
        order: { priority: 'ASC' },
      });
      // One server may have several keys; it is read once.
      const servers = new Map<string, TenantProvider>();
      for (const c of connections) if (!servers.has(c.provider)) servers.set(c.provider, c);
      const queue = [...servers.values()];
      const worker = async () => {
        for (let next = queue.shift(); next; next = queue.shift()) {
          const { provider } = next;
          // A server that is off is normal on a personal machine: not a warning.
          await this.localServers!.refresh(next, { byUser: false }).catch((err) =>
            this.logger.debug(`Local refresh failed for ${provider}: ${String(err)}`),
          );
        }
      };
      await Promise.all(Array.from({ length: LOCAL_REFRESH_CONCURRENCY }, worker));
    } catch (err) {
      this.logger.warn(`Local server refresh round failed: ${String(err)}`);
    } finally {
      this.localRunning = false;
    }
  }

  /**
   * A local server loads a model on its first request, often with a smaller
   * window than the maximum it showed while unloaded, and unloads it minutes
   * later: the answer (or a context overflow) is the moment to read it.
   */
  private async readLoadedWindow(signal: AttemptSignal): Promise<void> {
    const overflow = !signal.ok && isContextLengthText(signal.errorMessage);
    if (!this.localServers || !(signal.ok || overflow)) return;
    const id = signal.tenantProviderId!;
    const last = this.lastLocalRead.get(id);
    if (last !== undefined && this.now() - last < LOCAL_READ_COOLDOWN_MS) return;
    if (this.lastLocalRead.size > MAX_TRACKED) this.lastLocalRead.clear();
    this.lastLocalRead.set(id, this.now());
    try {
      const connection = await this.providerRepo.findOne({
        where: { id, tenant_id: signal.tenantId, is_active: true },
      });
      if (!connection) return;
      await this.localServers.refresh(connection, { byUser: false, onlyIfUnloaded: !overflow });
    } catch (err) {
      this.logger.debug(`Reading the loaded window failed: ${String(err)}`);
    }
  }

  /** Rediscovers the connection of a failed attempt the provider blamed on the model. */
  async onAttempt(signal: AttemptSignal): Promise<void> {
    if (!signal.tenantProviderId) return;
    if (signal.provider?.startsWith('custom:')) await this.readLoadedWindow(signal);
    if (signal.ok) return;
    if (signal.errorCode || signal.errorOrigin === 'thinker') return;
    if (!isModelUnavailable(signal.httpStatus, signal.errorMessage, signal.model ?? null)) return;
    const id = signal.tenantProviderId;
    const now = this.now();
    const last = this.lastReaction.get(id);
    if (
      this.inFlight.has(id) ||
      (last !== undefined && now - last < MODEL_ERROR_REDISCOVERY_COOLDOWN_MS)
    ) {
      return;
    }
    this.lastReaction.set(id, now);
    if (this.lastReaction.size > MAX_TRACKED) this.lastReaction.clear();
    this.inFlight.add(id);
    try {
      const provider = await this.providerRepo.findOne({
        where: { id, tenant_id: signal.tenantId, is_active: true },
      });
      if (!provider) return;
      if (provider.provider.startsWith('custom:')) {
        await this.localServers?.refresh(provider, { byUser: false });
        return;
      }
      this.logger.log(
        `${provider.provider} reported ${signal.model ?? 'a model'} unavailable; rediscovering its models`,
      );
      await this.discovery.discoverModels(provider);
    } catch (err) {
      this.logger.warn(`Rediscovery after a model error failed: ${String(err)}`);
    } finally {
      this.inFlight.delete(id);
    }
  }
}
