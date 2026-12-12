import { Injectable, Logger, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { mergeLocalModel } from 'thinker-shared';
import { localServerBaseUrl } from '../common/constants/local-servers';
import { IngestEventBusService } from '../common/services/ingest-event-bus.service';
import { decryptWithAny, getDecryptionSecrets } from '../common/utils/crypto.util';
import { allowsPrivateDestination } from '../common/utils/private-url-policy';
import { validatePublicUrl } from '../common/utils/url-validation';
import { ssrfSafeFetch } from '../common/utils/ssrf-safe-fetch';
import { CustomProvider } from '../entities/custom-provider.entity';
import { TenantProvider } from '../entities/tenant-provider.entity';
import { ProxyEgressService } from '../proxy-servers/proxy-egress.service';
import { LocalProbeError, probeLocalServer } from '../routing/custom-provider/local-server-probe';

const CUSTOM_PREFIX = 'custom:';
/** Nobody waits for a background read: one slow server must not hold the round. */
const BACKGROUND_PROBE_TIMEOUT_MS = 10_000;

export interface LocalRefreshResult {
  ok: boolean;
  model_count: number;
  last_fetched_at: string | null;
  error: string | null;
}

/**
 * Reads a registered local server again and updates what it says about the
 * models the user configured: running window, capabilities, reasoning levels
 * and sampling defaults. It never adds or removes a model (the user picked
 * the list) and never overwrites a field the user typed.
 */
@Injectable()
export class LocalServerRefreshService {
  private readonly logger = new Logger(LocalServerRefreshService.name);
  private readonly listeners: Array<(tenantId: string) => void> = [];

  constructor(
    @InjectRepository(CustomProvider)
    private readonly customProviders: Repository<CustomProvider>,
    @InjectRepository(TenantProvider)
    private readonly connections: Repository<TenantProvider>,
    @Optional() private readonly egress?: ProxyEgressService,
    @Optional() private readonly eventBus?: IngestEventBusService,
  ) {}

  /** Called after a refresh changed a server (routing drops its caches here). */
  onChanged(listener: (tenantId: string) => void): void {
    this.listeners.push(listener);
  }

  /**
   * Refreshes the server behind a connection. Null when the connection is not
   * a local server (a hand-managed custom endpoint). `byUser` also replaces
   * the window of models saved before Thinker recorded which were typed.
   * `onlyIfUnloaded` reads only a server with a model whose running window is
   * still unknown.
   */
  async refresh(
    connection: TenantProvider,
    options: { byUser: boolean; onlyIfUnloaded?: boolean },
  ): Promise<LocalRefreshResult | null> {
    if (!connection.provider.startsWith(CUSTOM_PREFIX)) return null;
    const where = {
      id: connection.provider.slice(CUSTOM_PREFIX.length),
      tenant_id: connection.tenant_id,
    };
    const server = await this.customProviders.findOne({ where });
    if (!server?.local_type || !server.local_config) return null;

    if (options.onlyIfUnloaded && !server.models?.some((m) => m.context_source === 'max')) {
      return null;
    }
    const count = server.models?.length ?? 0;
    const failure = (error: string): LocalRefreshResult => ({
      ok: false,
      model_count: count,
      last_fetched_at: connection.models_fetched_at ?? null,
      error,
    });

    let reports: Map<string, Awaited<ReturnType<typeof probeLocalServer>>['models'][number]>;
    try {
      const { models } = await this.probe(server, connection, options.byUser);
      // A model may have been saved under another id of its own (`key:2`).
      reports = new Map([
        ...models.flatMap((m) => (m.aliases ?? []).map((id) => [id, m] as const)),
        ...models.map((m) => [m.model_name, m] as const),
      ]);
    } catch (err) {
      if (err instanceof LocalProbeError) return failure(err.message);
      throw err;
    }

    const result = await this.customProviders.manager.transaction(async (manager) => {
      const repo = manager.getRepository(CustomProvider);
      // Read again, locked: the form may have saved the server while it was probed.
      const current = await repo.findOne({ where, lock: { mode: 'pessimistic_write' } });
      if (
        !current?.local_config ||
        localServerBaseUrl(current.local_config) !== localServerBaseUrl(server.local_config!)
      ) {
        return null;
      }
      const before = current.models ?? [];
      const after = before.map((model) => {
        const report = reports.get(model.model_name);
        return report ? mergeLocalModel(model, report, options.byUser) : model;
      });
      const changed = JSON.stringify(after) !== JSON.stringify(before);
      if (changed) await repo.update(where, { models: after });
      return { models: after, changed };
    });
    if (!result) return failure('The server settings changed during the refresh');
    if (result.changed) {
      for (const listener of this.listeners) listener(connection.tenant_id);
      this.eventBus?.emit(connection.tenant_id, 'routing');
    }
    const fetchedAt = new Date().toISOString();
    await this.connections.update(
      { tenant_id: connection.tenant_id, provider: connection.provider },
      { models_fetched_at: fetchedAt },
    );
    const missing = result.models
      .filter((m) => !reports.has(m.model_name))
      .map((m) => m.model_name);
    return {
      ok: missing.length === 0,
      model_count: result.models.length,
      last_fetched_at: fetchedAt,
      error:
        missing.length === 0
          ? null
          : `The server no longer lists: ${missing.slice(0, 5).join(', ')}`,
    };
  }

  private async probe(server: CustomProvider, connection: TenantProvider, byUser: boolean) {
    let apiKey: string | undefined;
    if (connection.api_key_encrypted) {
      try {
        apiKey = decryptWithAny(connection.api_key_encrypted, getDecryptionSecrets()).plaintext;
      } catch {
        this.logger.warn(`Failed to decrypt the key of ${connection.provider}`);
      }
    }
    const allowPrivate = allowsPrivateDestination(server.allow_private_destination);
    // The same check the form and the proxy make. The connection guard in
    // ssrfSafeFetch does not refuse plain http to a public address, which
    // would show the stored key.
    try {
      await validatePublicUrl(localServerBaseUrl(server.local_config!), { allowPrivate });
    } catch (err) {
      throw new LocalProbeError(err instanceof Error ? err.message : String(err));
    }
    const run = () =>
      probeLocalServer(
        server.local_type!,
        server.local_config!,
        apiKey,
        (url, init) => ssrfSafeFetch(url, init, { allowPrivate }),
        {
          first: (server.models ?? []).map((m) => m.model_name),
          ...(byUser ? {} : { maxTimeoutMs: BACKGROUND_PROBE_TIMEOUT_MS }),
        },
      );
    return this.egress
      ? this.egress.runForConnection(connection.tenant_id, connection.provider, connection.id, run)
      : run();
  }
}
