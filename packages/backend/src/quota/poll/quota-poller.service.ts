import { Injectable, Logger, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { decryptWithAny, getDecryptionSecrets } from '../../common/utils/crypto.util';
import { TenantProvider } from '../../entities/tenant-provider.entity';
import { ProxyEgressService } from '../../proxy-servers/proxy-egress.service';
import { AnthropicOauthService } from '../../routing/oauth/anthropic/anthropic-oauth.service';
import { parseOAuthTokenBlob } from '../../routing/oauth/core';
import { GeminiOauthService } from '../../routing/oauth/gemini/gemini-oauth.service';
import { KiroOauthService } from '../../routing/oauth/kiro/kiro-oauth.service';
import { MinimaxOauthService } from '../../routing/oauth/minimax/minimax-oauth.service';
import { OpenaiOauthService } from '../../routing/oauth/openai/openai-oauth.service';
import { OpencodeOauthService } from '../../routing/oauth/opencode/opencode-oauth.service';
import { XaiOauthService } from '../../routing/oauth/xai/xai-oauth.service';
import { defaultProviderUrl } from '../../routing/provider-urls/provider-url-defaults';
import {
  builtInProviderUrl,
  fetchProviderUrl,
  runWithProviderUrls,
} from '../../routing/provider-urls/provider-url-scope';
import { connectionUrls, resolveProviderUrl } from '../../routing/provider-urls/provider-urls';
import { resolveApiKey } from '../../routing/proxy/oauth-credentials';
import { ProxyFallbackService } from '../../routing/proxy/proxy-fallback.service';
import { QuotaSnapshotService, type QuotaConnectionRef } from '../quota-snapshot.service';
import type { QuotaReading, QuotaSnapshot } from '../quota-snapshot';
import { QUOTA_POLL_ADAPTERS } from './adapters';
import {
  originOf,
  type QuotaPollAdapter,
  type QuotaPollConnection,
  type QuotaPollHttp,
  type QuotaPollResult,
} from './quota-poll.types';

const MINUTE = 60_000;
const DEFAULT_INTERVAL_MS = 10 * MINUTE;
const TICK_MS = MINUTE;
const POLL_TIMEOUT_MS = 10_000;
const MAX_BODY_BYTES = 1_000_000;
const MAX_BACKOFF_MS = 6 * 60 * MINUTE;
/** A credential that cannot read its quota is asked again only this often. */
const UNAVAILABLE_RETRY_MS = 6 * 60 * MINUTE;
/** Only connections the proxy used this recently are polled on a timer. */
const ACTIVE_WINDOW_MS = 24 * 60 * MINUTE;
/** Wait a little after a quota error so the provider's meter has caught up. */
const AFTER_ERROR_DELAY_MS = 5_000;
const MAX_POLLS_PER_TICK = 20;

class QuotaPollUnavailable extends Error {}

interface PollState {
  /** Which admin key the state belongs to: a new or removed key starts over. */
  adminKeyMark?: string | null;
  lastAt: number;
  nextAllowedAt: number;
  failures: number;
  inflight?: Promise<QuotaSnapshot | null>;
}

/** `THINKER_QUOTA_POLLING=false` switches every quota request off. */
export function quotaPollingEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return (env.THINKER_QUOTA_POLLING ?? '').trim().toLowerCase() !== 'false';
}

/** Minutes between periodic polls of one connection (default 10; 0 = on demand only). */
export function quotaPollIntervalMs(env: NodeJS.ProcessEnv = process.env): number {
  const raw = (env.THINKER_QUOTA_POLL_INTERVAL_MINUTES ?? '').trim();
  if (!raw) return DEFAULT_INTERVAL_MS;
  const minutes = Number(raw);
  if (!Number.isFinite(minutes) || minutes < 0) return DEFAULT_INTERVAL_MS;
  return minutes === 0 ? 0 : Math.max(1, minutes) * MINUTE;
}

/** True when the reading shows the account can serve requests now. */
export function readingShowsQuota(reading: QuotaReading | undefined): boolean {
  if (!reading || reading.available === false) return false;
  const windows = reading.windows ?? [];
  const balance = reading.balance ?? [];
  if (windows.length === 0 && balance.length === 0 && reading.available !== true) return false;
  if (windows.some((w) => w.status === 'exhausted' || (w.usedPercent ?? 0) >= 100)) return false;
  if (balance.length > 0 && !balance.some((b) => b.amount > 0)) return false;
  return true;
}

/**
 * Asks each provider for the quota of a connection, at the provider's own
 * host and with the credential the connection already holds (ADR 0017). Runs
 * on demand, on a timer for connections in use, and shortly after a quota
 * error. Never throws to its callers: a failed poll is recorded and backed
 * off, and the last reading stays.
 */
@Injectable()
export class QuotaPollerService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(QuotaPollerService.name);
  private readonly state = new Map<string, PollState>();
  private readonly adapters: QuotaPollAdapter[] = QUOTA_POLL_ADAPTERS;
  private timer: NodeJS.Timeout | null = null;
  private ticking = false;

  constructor(
    @InjectRepository(TenantProvider)
    private readonly providerRepo: Repository<TenantProvider>,
    private readonly snapshots: QuotaSnapshotService,
    private readonly moduleRef: ModuleRef,
    @Optional() private readonly openaiOauth?: OpenaiOauthService,
    @Optional() private readonly minimaxOauth?: MinimaxOauthService,
    @Optional() private readonly anthropicOauth?: AnthropicOauthService,
    @Optional() private readonly geminiOauth?: GeminiOauthService,
    @Optional() private readonly kiroOauth?: KiroOauthService,
    @Optional() private readonly xaiOauth?: XaiOauthService,
    @Optional() private readonly opencodeOauth?: OpencodeOauthService,
    @Optional() private readonly egress?: ProxyEgressService,
  ) {}

  get enabled(): boolean {
    return quotaPollingEnabled();
  }

  onModuleInit(): void {
    this.snapshots.onQuotaError((ref) => this.afterQuotaError(ref));
    if (!this.enabled || quotaPollIntervalMs() === 0 || process.env.NODE_ENV === 'test') return;
    this.timer = setInterval(() => void this.tick().catch(() => undefined), TICK_MS);
    this.timer.unref?.();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  adapterFor(
    provider: string,
    authType: string | null | undefined,
    hasAdminKey = false,
  ): QuotaPollAdapter | null {
    const ref = {
      provider: provider.toLowerCase(),
      authType: authType ?? 'api_key',
      secret: '',
      ...(hasAdminKey ? { adminKey: 'set' } : {}),
    };
    return this.adapters.find((a) => a.supports(ref)) ?? null;
  }

  isPollable(
    row: Pick<TenantProvider, 'provider' | 'auth_type'> &
      Partial<Pick<TenantProvider, 'admin_key_encrypted'>>,
  ): boolean {
    return !!this.adapterFor(row.provider, row.auth_type, !!row.admin_key_encrypted);
  }

  /**
   * The connection's admin key was set, replaced or removed: forget the poll
   * state so the next read asks again, and drop what only the admin key could
   * read when it is gone.
   */
  adminKeyChanged(tenantId: string, connectionId: string, present: boolean): void {
    this.state.delete(connectionId);
    if (!present) this.snapshots.dropPolled(tenantId, connectionId);
  }

  /** True when the last poll of the connection is older than the periodic interval. */
  isStale(snapshot: QuotaSnapshot | null, now = Date.now()): boolean {
    const at = snapshot?.poll?.at ? Date.parse(snapshot.poll.at) : NaN;
    if (Number.isNaN(at)) return true;
    return now - at >= (quotaPollIntervalMs() || DEFAULT_INTERVAL_MS);
  }

  /**
   * Poll one connection now, unless its adapter's minimum interval or a
   * backoff says to wait; then the stored snapshot is returned as it is.
   */
  async refresh(tenantId: string, connectionId: string): Promise<QuotaSnapshot | null> {
    if (!this.enabled) return this.snapshots.get(tenantId, connectionId);
    const row = await this.providerRepo.findOne({
      where: { id: connectionId, tenant_id: tenantId },
    });
    if (!row) return null;
    return this.pollRow(row);
  }

  /** One periodic pass: every due connection the proxy used lately. */
  async tick(now = Date.now()): Promise<number> {
    const interval = quotaPollIntervalMs();
    if (!this.enabled || interval === 0 || this.ticking) return 0;
    this.ticking = true;
    let polled = 0;
    try {
      const due = this.snapshots
        .recentTraffic(now - ACTIVE_WINDOW_MS)
        .filter(({ connectionId }) => {
          const state = this.state.get(connectionId);
          return !state || (now >= state.nextAllowedAt && now - state.lastAt >= interval);
        })
        .slice(0, MAX_POLLS_PER_TICK);
      for (const { connectionId, tenantId } of due) {
        const row = await this.providerRepo.findOne({
          where: { id: connectionId, tenant_id: tenantId, is_active: true },
        });
        if (!row || !this.isPollable(row)) {
          // Nothing to ask: remember it so the next ticks skip the lookup.
          this.state.set(connectionId, {
            lastAt: now,
            nextAllowedAt: now + UNAVAILABLE_RETRY_MS,
            failures: 0,
          });
          continue;
        }
        await this.pollRow(row);
        polled++;
      }
    } catch (err) {
      this.logger.debug(`Quota tick failed: ${String(err)}`);
    } finally {
      this.ticking = false;
    }
    return polled;
  }

  private afterQuotaError(ref: QuotaConnectionRef): void {
    if (!this.enabled || !ref.connectionId || !ref.tenantId) return;
    // The row decides for real in pollRow; an admin key may make it pollable.
    if (!this.adapterFor(ref.provider, ref.authType, true)) return;
    const { connectionId, tenantId } = ref;
    const timer = setTimeout(() => {
      void this.refresh(tenantId, connectionId).catch(() => undefined);
    }, AFTER_ERROR_DELAY_MS);
    timer.unref?.();
  }

  private async pollRow(row: TenantProvider): Promise<QuotaSnapshot | null> {
    const adapter = this.adapterFor(row.provider, row.auth_type, !!row.admin_key_encrypted);
    if (!adapter) return this.snapshots.get(row.tenant_id, row.id);
    const now = Date.now();
    const adminKeyMark = row.admin_key_encrypted ?? null;
    let state = this.state.get(row.id);
    if (state && (state.adminKeyMark ?? null) !== adminKeyMark && !state.inflight) {
      this.state.delete(row.id);
      state = undefined;
    }
    if (state?.inflight) return state.inflight;
    if (state && (now < state.nextAllowedAt || now - state.lastAt < adapter.minIntervalMs)) {
      return this.snapshots.get(row.tenant_id, row.id);
    }
    const next: PollState = {
      adminKeyMark,
      lastAt: now,
      nextAllowedAt: now + adapter.minIntervalMs,
      failures: state?.failures ?? 0,
    };
    next.inflight = this.runPoll(row, adapter, next).finally(() => {
      next.inflight = undefined;
    });
    this.state.set(row.id, next);
    if (this.state.size > 10_000) this.state.delete(this.state.keys().next().value as string);
    return next.inflight;
  }

  private async runPoll(
    row: TenantProvider,
    adapter: QuotaPollAdapter,
    state: PollState,
  ): Promise<QuotaSnapshot | null> {
    const ref: QuotaConnectionRef = {
      connectionId: row.id,
      tenantId: row.tenant_id,
      provider: row.provider,
      authType: row.auth_type ?? 'api_key',
    };
    let result: QuotaPollResult;
    try {
      // The stored snapshot is loaded first, so a poll adds to it instead of
      // replacing what an earlier run persisted.
      await this.snapshots.get(row.tenant_id, row.id);
      const execute = (): Promise<QuotaPollResult> =>
        runWithProviderUrls(connectionUrls(row), async (): Promise<QuotaPollResult> => {
          const conn = await this.pollConnection(row);
          if (!conn || !adapter.supports(conn)) {
            return { status: 'unavailable', message: 'no usable credential' };
          }
          const http = this.httpFor(row, !!adapter.usesAdminKey);
          return adapter.poll(conn, http, Date.now());
        });
      result = this.egress
        ? await this.egress.runForConnection(row.tenant_id, row.provider, row.id, execute)
        : await execute();
    } catch (err) {
      result =
        err instanceof QuotaPollUnavailable
          ? { status: 'unavailable', message: err.message }
          : { status: 'error', message: err instanceof Error ? err.name : 'error' };
    }

    const now = Date.now();
    if (result.status === 'ok') {
      state.failures = 0;
      state.nextAllowedAt = now + adapter.minIntervalMs;
    } else if (result.status === 'unavailable') {
      state.failures = 0;
      state.nextAllowedAt = now + UNAVAILABLE_RETRY_MS;
    } else {
      state.failures += 1;
      const base = Math.max(adapter.minIntervalMs, quotaPollIntervalMs() || DEFAULT_INTERVAL_MS);
      const backoff = Math.min(MAX_BACKOFF_MS, base * 2 ** Math.min(state.failures, 6));
      state.nextAllowedAt = now + Math.max(backoff, result.retryAfterMs ?? 0);
      this.logger.debug(
        `Quota poll failed for ${row.provider} (${adapter.id}): ${result.message ?? 'error'}`,
      );
    }

    const snapshot = this.snapshots.apply(ref, result.reading ?? {}, 'poll', {
      at: new Date(now).toISOString(),
      ok: result.status === 'ok',
      status: result.status,
      ...(result.message ? { message: result.message.slice(0, 200) } : {}),
    });
    if (result.status === 'ok' && adapter.authoritative && readingShowsQuota(result.reading)) {
      this.releaseQuotaCooldowns(row);
    }
    return snapshot;
  }

  /** The account has quota again: let the proxy use the connection now. */
  private releaseQuotaCooldowns(row: TenantProvider): void {
    try {
      const cleared = this.fallback()?.clearConnectionCooldowns({
        tenantId: row.tenant_id,
        provider: row.provider,
        authType: row.auth_type ?? 'api_key',
        providerKeyLabel: row.label,
        quotaScopesOnly: true,
      });
      if (cleared) {
        this.logger.log(
          `Quota available again: provider=${row.provider} label=${row.label}, ${cleared} cooldown(s) released`,
        );
      }
    } catch (err) {
      this.logger.debug(`Cooldown release skipped: ${String(err)}`);
    }
  }

  /** The connection as an adapter sees it, its secret decrypted (and refreshed when OAuth). */
  private async pollConnection(row: TenantProvider): Promise<QuotaPollConnection | null> {
    if (!row.api_key_encrypted) return null;
    let raw: string;
    try {
      raw = decryptWithAny(row.api_key_encrypted, getDecryptionSecrets()).plaintext;
    } catch {
      return null;
    }
    const provider = row.provider.toLowerCase();
    const authType = row.auth_type ?? 'api_key';
    const blob = authType === 'subscription' ? parseOAuthTokenBlob(raw) : null;
    let secret: string | null = raw;
    let resource: string | undefined = blob?.u;
    if (blob) {
      if (
        !this.openaiOauth ||
        !this.minimaxOauth ||
        !this.anthropicOauth ||
        !this.geminiOauth ||
        !this.kiroOauth ||
        !this.xaiOauth
      ) {
        return null;
      }
      const resolved = await resolveApiKey(
        provider,
        raw,
        authType,
        '',
        row.tenant_id,
        this.openaiOauth,
        this.minimaxOauth,
        this.anthropicOauth,
        this.geminiOauth,
        this.kiroOauth,
        this.xaiOauth,
        row.label,
        this.opencodeOauth,
      );
      // An OAuth blob no service unwrapped must never go out as a bearer.
      secret = resolved.apiKey && !parseOAuthTokenBlob(resolved.apiKey) ? resolved.apiKey : null;
      resource = resolved.resourceUrl ?? resource;
    }
    if (!secret) return null;
    let adminKey: string | undefined;
    if (row.admin_key_encrypted && !blob) {
      try {
        adminKey = decryptWithAny(row.admin_key_encrypted, getDecryptionSecrets()).plaintext;
      } catch {
        adminKey = undefined;
      }
    }
    return {
      provider,
      authType,
      region: row.region ?? null,
      secret,
      inferenceUrl: defaultProviderUrl(provider, authType, row.region ?? null, 'inference'),
      account: { resource, orgId: blob?.u },
      oauth: !!blob,
      ...(adminKey ? { adminKey } : {}),
    };
  }

  /**
   * `fetch` for an adapter. With the built-in URLs the request goes to the
   * provider's own host. With an overridden inference URL the credential
   * belongs to that host: a usage URL under the default inference origin is
   * moved onto it, anything else is not asked at all. With `builtInHostOnly`
   * (an admin key) an overridden inference URL means nothing is asked.
   */
  private httpFor(row: TenantProvider, builtInHostOnly = false): QuotaPollHttp {
    const urls = connectionUrls(row);
    const inference = resolveProviderUrl(urls, 'inference');
    const builtIn = defaultProviderUrl(
      row.provider.toLowerCase(),
      row.auth_type ?? 'api_key',
      row.region ?? null,
      'inference',
    );
    // A provider with its own `usage` slot (OpenCode Go) may have it overridden.
    const usageDefault = defaultProviderUrl(
      row.provider.toLowerCase(),
      row.auth_type ?? 'api_key',
      row.region ?? null,
      'usage',
    );
    const usage = usageDefault ? resolveProviderUrl(urls, 'usage') : null;
    return async (request) => {
      let resolved = builtInProviderUrl(request.url);
      if (usage?.overridden && request.url === usageDefault) {
        resolved = usage;
      } else if (inference?.overridden && builtInHostOnly) {
        // An admin key belongs to the provider's own host, never a custom one.
        throw new QuotaPollUnavailable('custom URL');
      } else if (inference?.overridden) {
        const from = originOf(builtIn);
        const to = originOf(inference.url);
        if (!from || !to || originOf(request.url) !== from) {
          throw new QuotaPollUnavailable('custom URL');
        }
        resolved = { ...inference, url: `${to}${request.url.slice(from.length)}` };
      }
      const response = await fetchProviderUrl(resolved, {
        method: request.method ?? 'GET',
        headers: request.headers,
        ...(request.body !== undefined ? { body: request.body } : {}),
        signal: AbortSignal.timeout(POLL_TIMEOUT_MS),
      });
      const text = (await response.text()).slice(0, MAX_BODY_BYTES);
      let json: unknown = null;
      try {
        json = text ? JSON.parse(text) : null;
      } catch {
        json = null;
      }
      return { status: response.status, json, text, headers: response.headers };
    };
  }

  /** Looked up lazily: the proxy depends on the quota module, not the reverse. */
  private fallback(): ProxyFallbackService | null {
    try {
      return this.moduleRef.get(ProxyFallbackService, { strict: false });
    } catch {
      return null;
    }
  }
}
