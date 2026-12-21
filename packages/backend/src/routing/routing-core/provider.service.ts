import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, In, FindOptionsWhere, EntityManager } from 'typeorm';
import { supportsAccountBaseUrl } from '../account-base-url';
import { adminKeyProblem, supportsAdminKey } from '../admin-key';
import {
  connectionUrls,
  effectiveUrlOverrides,
  legacyBaseUrlFor,
  legacyBaseUrlOverrides,
} from '../provider-urls/provider-urls';
import { TenantProvider } from '../../entities/tenant-provider.entity';
import { AgentEnabledProvider } from '../../entities/agent-enabled-provider.entity';
import { TierAssignment } from '../../entities/tier-assignment.entity';
import { Agent } from '../../entities/agent.entity';
import { VirtualModel } from '../../entities/virtual-model.entity';
import { ModelPricingCacheService } from '../../model-prices/model-pricing-cache.service';
import { RoutingCacheService } from './routing-cache.service';
import { randomUUID } from 'crypto';
import { PROVIDER_BY_ID_OR_ALIAS } from '../../common/constants/providers';
import { isSharedFreeKey } from '../../common/constants/subscription-clients';
import {
  encrypt,
  decryptWithAny,
  getEncryptionSecret,
  getDecryptionSecrets,
} from '../../common/utils/crypto.util';
import { isRevealableAuthType, looksLikeTokenBlob } from '../../common/utils/provider-key-mask';
import {
  isThinkerUsableProvider,
  isSupportedSubscriptionProvider,
} from '../../common/utils/subscription-support';
import { MAX_KEYS_PER_PROVIDER, type AuthType, type ModelRoute } from 'thinker-shared';
import {
  QWEN_REGION_VALIDATION_MESSAGE,
  detectQwenRegion,
  isQwenRegion,
  isQwenResolvedEndpoint,
  normalizeQwenCompatibleBaseUrl,
} from '../qwen-region';
import {
  ANTHROPIC_NO_WORKSPACE,
  ANTHROPIC_WORKSPACE_VALIDATION_MESSAGE,
  isAnthropicWorkspaceId,
} from '../anthropic-workspace';
import {
  DEFAULT_BEDROCK_REGION,
  detectBedrockRegionFromApiKey,
  isBedrockProvider,
  isBedrockRegion,
} from '../bedrock-region';
import {
  getSubscriptionEndpointRegionConfig,
  SubscriptionEndpointRegionConfig,
} from '../subscription-region';
import {
  MINIMAX_API_KEY_REGION_VALIDATION_MESSAGE,
  isMinimaxRegion,
} from '../oauth/minimax/minimax-oauth-helpers';
import {
  normalizeSubmittedKey,
  parseCloudCredential,
  storedKeyPrefix,
} from '../cloud-credentials/cloud-credentials';
import { parseVertexDeployment } from '../vertex-deployment';
import { isReconnectRequiredError } from '../oauth/core/oauth-reconnect';
import { emitAlert } from '../../common/services/alert-sink';

const MAX_LABEL_LENGTH = 50;
const DEFAULT_LABEL = 'Default';
// Bounds for withSubscriptionCredentialLock's critical section (the provider
// OAuth refresh HTTP call runs inside it). lock_timeout caps a second replica's
// wait for the row lock; idle_in_transaction caps how long a hung refresh pins
// the pooled connection.
const SUBSCRIPTION_LOCK_TIMEOUT = '5s';
// Strictly greater than OAUTH_REFRESH_TIMEOUT_MS (30s) so a slow provider
// refresh completes before PostgreSQL terminates the idle-in-transaction session.
const SUBSCRIPTION_REFRESH_IDLE_TIMEOUT = '60s';

function isTerminatedSessionError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code =
    (err as { code?: unknown; driverError?: { code?: unknown } }).code ??
    (err as { driverError?: { code?: unknown } }).driverError?.code;
  if (
    code === '25P03' || // idle_in_transaction_session_timeout
    code === '57P01' || // admin_shutdown
    code === '57P02' || // crash_shutdown
    code === '08003' || // connection_does_not_exist
    code === '08006' // connection_failure
  ) {
    return true;
  }
  const msg = String((err as { message?: unknown }).message ?? '').toLowerCase();
  return (
    msg.includes('idle-in-transaction') ||
    msg.includes('connection terminated') ||
    msg.includes('client has encountered a connection error') ||
    msg.includes('query runner already released')
  );
}

interface ProviderRouteReference {
  agentId: string;
  agentName: string;
  surface: 'tier' | 'virtual model';
  name: string;
  model: string;
  position: string;
}

function formatRouteSurface(ref: ProviderRouteReference): string {
  return ref.surface === 'virtual model'
    ? `virtual model "${ref.name}"`
    : `${ref.surface} ${ref.name}`;
}

interface OwnedAgentRouteTarget {
  id: string;
  name: string;
}

/** How long an armed re-authentication waits for the OAuth sign-in. */
const REAUTH_TARGET_TTL_MS = 15 * 60 * 1000;

@Injectable()
export class ProviderService {
  private readonly logger = new Logger(ProviderService.name);
  /**
   * Pending re-authentications, keyed by `${tenantId}:${provider}`. The next
   * OAuth sign-in for that provider reuses the target connection's label, so
   * `upsertProvider` refreshes that row in place (same id, harness access and
   * routes) instead of adding a new account. In-process only, like the OAuth
   * flows' own pending state.
   */
  private readonly reauthTargets = new Map<string, { label: string; expiresAt: number }>();

  constructor(
    @InjectRepository(TenantProvider)
    private readonly providerRepo: Repository<TenantProvider>,
    @InjectRepository(TierAssignment)
    private readonly tierRepo: Repository<TierAssignment>,
    @InjectRepository(Agent)
    private readonly agentRepo: Repository<Agent>,
    private readonly pricingCache: ModelPricingCacheService,
    private readonly routingCache: RoutingCacheService,
    @InjectRepository(AgentEnabledProvider)
    private readonly enabledProviderRepo: Repository<AgentEnabledProvider> | null = null,
    @InjectRepository(VirtualModel)
    private readonly virtualModelRepo: Repository<VirtualModel> | null = null,
  ) {}

  /**
   * Resolve the TenantProvider repository against an optional transaction
   * manager. Callers that need the companion-row dance to be atomic (custom
   * providers: custom_providers + tenant_providers must commit or roll back
   * together) pass the manager of their enclosing transaction; everyone else
   * gets the injected repository.
   */
  private tenantProviderRepo(manager?: EntityManager): Repository<TenantProvider> {
    return manager ? manager.getRepository(TenantProvider) : this.providerRepo;
  }

  /** Transaction-aware counterpart of `enabledProviderRepo` (see tenantProviderRepo). */
  private agentEnabledProviderRepo(
    manager?: EntityManager,
  ): Repository<AgentEnabledProvider> | null {
    if (!this.enabledProviderRepo) return null;
    return manager ? manager.getRepository(AgentEnabledProvider) : this.enabledProviderRepo;
  }

  private tierAssignmentRepo(manager?: EntityManager): Repository<TierAssignment> {
    return manager ? manager.getRepository(TierAssignment) : this.tierRepo;
  }

  private virtualModelRepository(manager?: EntityManager): Repository<VirtualModel> | null {
    if (!this.virtualModelRepo) return null;
    return manager ? manager.getRepository(VirtualModel) : this.virtualModelRepo;
  }

  /** Runs `fn` inside a transaction when a manager isn't already active. */
  private async runInTransaction<T>(
    manager: EntityManager | undefined,
    fn: (tx?: EntityManager) => Promise<T>,
  ): Promise<T> {
    if (manager) return fn(manager);
    const repoManager = this.providerRepo.manager;
    if (repoManager && typeof repoManager.transaction === 'function') {
      return repoManager.transaction((tx) => fn(tx));
    }
    return fn(undefined);
  }

  /**
   * Back-compat entry point retained for callers that used to refresh automatic
   * routes after provider/model changes. Model routing is now user-controlled,
   * so this only invalidates caches.
   */
  async recalculateTiers(agentId: string, tenantId: string): Promise<void> {
    this.routingCache.invalidateAgent(agentId);
    this.routingCache.invalidateTenant(tenantId);
  }

  /**
   * Invalidate routing/model caches for every owned agent. Provider lifecycle
   * changes no longer create, refresh, or remove model routes.
   */
  async recalculateTiersForTenant(tenantId: string): Promise<void> {
    for (const agentId of await this.listOwnedAgentIds(tenantId)) {
      this.routingCache.invalidateAgent(agentId);
    }
    this.routingCache.invalidateTenant(tenantId);
  }

  async getProviders(tenantId: string): Promise<TenantProvider[]> {
    const cached = this.routingCache.getProviders(tenantId);
    if (cached) return cached;

    await this.cleanupUnsupportedSubscriptionProviders(tenantId);
    const providers = (await this.providerRepo.find({ where: { tenant_id: tenantId } })).filter(
      isThinkerUsableProvider,
    );
    this.routingCache.setProviders(tenantId, providers);
    return providers;
  }

  async enableProviderForAgent(
    agentId: string,
    userProviderId: string,
    manager?: EntityManager,
  ): Promise<void> {
    const enabledRepo = this.agentEnabledProviderRepo(manager);
    if (!enabledRepo) return;
    await enabledRepo
      .createQueryBuilder()
      .insert()
      .into(AgentEnabledProvider)
      .values({ agent_id: agentId, tenant_provider_id: userProviderId })
      .orIgnore()
      .execute();
  }

  /**
   * Symmetric auto-connect, direction 1 (a NEW agent appears).
   *
   * Providers are tenant-global and ON by default for every agent, so a freshly
   * created agent must immediately inherit every usable provider the user has
   * already connected. Route assignment remains user-controlled.
   */
  async enableAllProvidersForAgent(agentId: string, tenantId: string): Promise<void> {
    const providers = await this.getProviders(tenantId);
    const enabledRepo = this.agentEnabledProviderRepo();
    if (enabledRepo && providers.length > 0) {
      await enabledRepo
        .createQueryBuilder()
        .insert()
        .into(AgentEnabledProvider)
        .values(providers.map((p) => ({ agent_id: agentId, tenant_provider_id: p.id })))
        .orIgnore()
        .execute();
    }
    this.routingCache.invalidateAgent(agentId);
    this.routingCache.invalidateTenant(tenantId);
  }

  /**
   * Symmetric auto-connect, direction 2 (a NEW provider is connected).
   *
   * A newly connected provider is global and ON by default, so every agent the
   * user already owns must immediately gain access to it. Route assignment
   * remains user-controlled. No-op safe when the tenant owns 0 agents.
   */
  async enableProviderForAllAgents(
    tenantId: string,
    userProviderId: string,
    manager?: EntityManager,
  ): Promise<void> {
    const agentIds = await this.listOwnedAgentIds(tenantId);
    const enabledRepo = this.agentEnabledProviderRepo(manager);
    if (enabledRepo && agentIds.length > 0) {
      await enabledRepo
        .createQueryBuilder()
        .insert()
        .into(AgentEnabledProvider)
        .values(
          agentIds.map((agentId) => ({ agent_id: agentId, tenant_provider_id: userProviderId })),
        )
        .orIgnore()
        .execute();
    }
    for (const agentId of agentIds) {
      this.routingCache.invalidateAgent(agentId);
    }
    this.routingCache.invalidateTenant(tenantId);
  }

  /**
   * Restore the global ON-by-default invariant when a previously disconnected
   * row is reconnected. removeProvider() deletes agent_enabled_providers rows
   * for EVERY agent, so a reactivation must fan back out to all owned agents —
   * afterProviderChange alone only re-enables the connecting agent (or none,
   * when agentId is null on the custom-provider path). Rotating an active key
   * never reaches this (wasInactive=false), preserving per-agent disables.
   */
  private async fanOutIfReactivated(
    wasInactive: boolean,
    tenantId: string,
    userProviderId: string,
    manager?: EntityManager,
  ): Promise<void> {
    if (!wasInactive) return;
    await this.enableProviderForAllAgents(tenantId, userProviderId, manager);
  }

  private async deleteProviderAccess(
    userProviderIds: string[],
    manager?: EntityManager,
  ): Promise<void> {
    const enabledRepo = this.agentEnabledProviderRepo(manager);
    if (!enabledRepo || userProviderIds.length === 0) return;
    await enabledRepo.delete({ tenant_provider_id: In(userProviderIds) });
  }

  /**
   * Read the freshest persisted subscription credential straight from the DB,
   * decrypted, bypassing the routing cache. Prefer
   * {@link withSubscriptionCredentialLock} for OAuth refresh — that path
   * holds a row lock so multi-replica refreshes cannot collide.
   */
  async getFreshSubscriptionCredential(
    tenantId: string,
    provider: string,
    label?: string,
  ): Promise<string | null> {
    // Match the label case-insensitively, consistent with the rest of the
    // label handling and the unique index on (tenant_id, provider, auth_type,
    // LOWER(label)). A pinned route may carry a different casing than the
    // stored row; a case-sensitive lookup would miss it and refresh from the
    // stale caller blob instead of the freshest DB row.
    const wantedLabel = (label ?? DEFAULT_LABEL).toLowerCase();
    const rows = await this.providerRepo.find({
      where: { tenant_id: tenantId, provider, auth_type: 'subscription' },
    });
    const row = rows.find((r) => r.label.toLowerCase() === wantedLabel);
    if (!row?.api_key_encrypted) return null;
    try {
      return decryptWithAny(row.api_key_encrypted, getDecryptionSecrets()).plaintext;
    } catch {
      return null;
    }
  }

  /**
   * Run OAuth refresh work while holding a row lock on the subscription
   * credential (`SELECT … FOR UPDATE`). Multi-replica backends serialize on
   * this lock so two instances cannot rotate the same refresh token.
   *
   * Keep the critical section short: re-read → maybe refresh → write. The
   * provider refresh HTTP call runs while the lock is held (needed so two
   * replicas cannot both rotate), so the section is BOUNDED: `lock_timeout`
   * caps how long a second replica waits for the lock, and
   * `idle_in_transaction_session_timeout` caps how long a hung refresh can pin
   * this pooled connection — without them a stuck provider could hold a
   * connection indefinitely and starve the pool. `SET LOCAL` scopes both to
   * this transaction (the sanctioned pattern under PgBouncer, which strips the
   * server defaults).
   */
  async withSubscriptionCredentialLock<T>(
    tenantId: string,
    provider: string,
    label: string | undefined,
    fn: (ops: {
      readFreshRaw: () => Promise<string | null>;
      writeRaw: (raw: string) => Promise<void>;
      reconnectRequired: () => boolean;
    }) => Promise<T>,
  ): Promise<T> {
    // Trim before lowercasing to match normalizeLabel (which trims at store
    // time) — a label carrying stray whitespace must still find its stored row,
    // otherwise the lock misses an existing credential and a rotated token is
    // discarded (bricking it).
    const wantedLabel = (label ?? DEFAULT_LABEL).trim().toLowerCase();
    let didWrite = false;
    let fallbackSaved = false;
    let fnCompleted = false;
    let fnResult!: T;
    let lockedRowId = null as string | null;
    const run = this.providerRepo.manager.transaction(async (manager) => {
      const repo = manager.getRepository(TenantProvider);
      await manager.query(`SET LOCAL lock_timeout = '${SUBSCRIPTION_LOCK_TIMEOUT}'`);
      await manager.query(
        `SET LOCAL idle_in_transaction_session_timeout = '${SUBSCRIPTION_REFRESH_IDLE_TIMEOUT}'`,
      );
      // Lock the matching subscription row for this tenant/provider/label.
      // LOWER(label) matches the unique index and pinned-route casing quirks.
      const row =
        (await repo
          .createQueryBuilder('tp')
          .setLock('pessimistic_write')
          .where('tp.tenant_id = :tenantId', { tenantId })
          .andWhere('tp.provider = :provider', { provider })
          .andWhere(`tp.auth_type = 'subscription'`)
          .andWhere('LOWER(tp.label) = :label', { label: wantedLabel })
          .getOne()) ?? null;
      lockedRowId = row?.id ?? null;

      const out = await fn({
        reconnectRequired: () => !!row?.reconnect_required_at,
        readFreshRaw: async () => {
          if (!row?.api_key_encrypted) return null;
          try {
            return decryptWithAny(row.api_key_encrypted, getDecryptionSecrets()).plaintext;
          } catch {
            return null;
          }
        },
        writeRaw: async (raw: string) => {
          if (!row) {
            throw new Error(
              `No subscription credential row to persist for ${provider}/${wantedLabel}`,
            );
          }
          const encrypted = encrypt(raw, getEncryptionSecret());
          const keyPrefix = raw.substring(0, 8);
          const updatedAt = new Date().toISOString();
          // Write inside a SAVEPOINT (nested transaction) so a transient save
          // failure rolls back only this statement, not the whole locked
          // transaction. If the outer session was terminated while waiting on
          // the provider (e.g. idle_in_transaction_session_timeout), persist
          // via a fresh connection on providerRepo so a rotated refresh token
          // is never discarded (075).
          try {
            await manager.transaction(async (sub) => {
              await sub
                .getRepository(TenantProvider)
                .update(
                  { id: row.id },
                  { api_key_encrypted: encrypted, key_prefix: keyPrefix, updated_at: updatedAt },
                );
            });
          } catch (saveErr) {
            if (!isTerminatedSessionError(saveErr)) throw saveErr;
            this.logger.warn(
              `Locked OAuth refresh session died for ${provider}/${wantedLabel}; persisting rotated credential out-of-transaction`,
            );
            await this.providerRepo.update(
              { id: row.id },
              { api_key_encrypted: encrypted, key_prefix: keyPrefix, updated_at: updatedAt },
            );
            fallbackSaved = true;
          }
          // Keep the in-memory row consistent for any subsequent readFreshRaw.
          row.api_key_encrypted = encrypted;
          row.key_prefix = keyPrefix;
          row.updated_at = updatedAt;
          didWrite = true;
          // Cache invalidation is deferred until AFTER commit (below).
          // Invalidating here — before COMMIT — opens a window where a
          // concurrent read re-caches the still-committed pre-rotation blob,
          // which would then be refreshed again on the next hop.
        },
      });
      fnResult = out;
      fnCompleted = true;
      return out;
    });
    let result: T;
    try {
      result = await run;
    } catch (err) {
      if (fallbackSaved && fnCompleted) {
        this.routingCache.invalidateTenant(tenantId);
        return fnResult;
      }
      // The provider refused the refresh token for good (#757): the locked
      // transaction rolled back, so the mark is its own write.
      if (isReconnectRequiredError(err) && lockedRowId) {
        await this.markReconnectRequired(tenantId, lockedRowId, err.reason).catch((markErr) =>
          this.logger.warn(
            `Could not mark ${provider}/${wantedLabel} reconnect required: ${markErr}`,
          ),
        );
      }
      throw err;
    }
    // Post-commit: the rotated blob is durable, so busting the cache now
    // guarantees the next hop reads the new value and no reader can re-cache the
    // old one.
    if (didWrite) this.routingCache.invalidateTenant(tenantId);
    return result;
  }

  /**
   * Mark a subscription "reconnect required" (#757): its refresh token was
   * refused for good, so routing skips it until a new login replaces the
   * credential. Only the first mark (across replicas) logs and emits
   * `oauth.reconnect_required`; returns whether this call made it.
   */
  async markReconnectRequired(tenantId: string, rowId: string, reason: string): Promise<boolean> {
    const rows = (await this.providerRepo.query(
      `UPDATE "tenant_providers"
          SET "reconnect_required_at" = NOW(), "reconnect_reason" = $3
        WHERE "id" = $1 AND "tenant_id" = $2 AND "reconnect_required_at" IS NULL
        RETURNING "provider", "label"`,
      [rowId, tenantId, reason.slice(0, 64)],
    )) as unknown;
    // node-postgres answers an UPDATE … RETURNING as [rows, count].
    const list = (Array.isArray(rows) && Array.isArray(rows[0]) ? rows[0] : rows) as Array<{
      provider: string;
      label: string;
    }>;
    const marked = Array.isArray(list) ? list[0] : undefined;
    if (!marked) return false;
    this.routingCache.invalidateTenant(tenantId);
    this.logger.warn(
      `Subscription ${marked.provider} "${marked.label}" needs reconnecting (${reason}); ` +
        `it leaves rotation until a new login (tenant=${tenantId})`,
    );
    emitAlert({
      tenantId,
      level: 'error',
      type: 'oauth.reconnect_required',
      title: `Reconnect required: ${marked.provider} "${marked.label}"`,
      message: `The ${marked.provider} subscription "${marked.label}" was signed out by the provider (${reason}). It is skipped by routing until you sign in again from its connection page.`,
      entityType: 'connection',
      entityId: rowId,
      entityName: `${marked.provider} "${marked.label}"`,
      metadata: { provider: marked.provider, label: marked.label, reason },
      dedupeKey: `oauth.reconnect_required:${rowId}`,
      dedupeWindowMs: 60_000,
      vars: {
        'connection.provider': marked.provider,
        'connection.label': marked.label,
        'connection.error': reason,
      },
    });
    return true;
  }

  async upsertProvider(
    agentId: string | null,
    tenantId: string,
    provider: string,
    apiKey?: string,
    authType?: AuthType,
    region?: string,
    label?: string,
    createdByUserId?: string | null,
    manager?: EntityManager,
  ): Promise<{ provider: TenantProvider; isNew: boolean }> {
    const effectiveAuthType = authType ?? 'api_key';
    if (apiKey) apiKey = normalizeSubmittedKey(provider, effectiveAuthType, apiKey);
    const trimmedLabel = this.normalizeLabel(label, effectiveAuthType);
    const repo = this.tenantProviderRepo(manager);

    if (trimmedLabel) {
      return this.upsertProviderWithLabel(
        agentId,
        tenantId,
        provider,
        apiKey,
        effectiveAuthType,
        region,
        trimmedLabel,
        createdByUserId,
        manager,
      );
    }

    // Legacy single-key path: matches on (tenant_id, provider, auth_type) +
    // label='Default' and updates the existing row in place. Preserves the
    // back-compat surface for clients that don't know about labels — the
    // migration backfilled every pre-existing row with label='Default', so
    // this lookup is unambiguous (the unique index guarantees at most one
    // 'Default' row per tuple).
    //
    // Connections renamed to `<provider>-N` no longer carry 'Default', so
    // without one the unlabeled path updates the primary connection
    // (lowest priority) instead of adding a second one.
    const existing =
      (await repo.findOne({
        where: {
          tenant_id: tenantId,
          provider,
          auth_type: effectiveAuthType,
          label: DEFAULT_LABEL,
        },
      })) ??
      (await repo.findOne({
        where: { tenant_id: tenantId, provider, auth_type: effectiveAuthType },
        order: { priority: 'ASC' },
      }));
    const resolvedRegion = await this.resolveProviderRegion(
      provider,
      effectiveAuthType,
      region,
      apiKey,
      existing,
    );
    const apiKeyEncrypted = apiKey ? encrypt(apiKey, getEncryptionSecret()) : null;
    const keyPrefix = apiKey ? storedKeyPrefix(apiKey) : null;

    if (existing) {
      // Captured BEFORE mutation: a disconnected row being reconnected must
      // fan back out below; rotating an active key must NOT (per-agent
      // disables survive rotation).
      const wasInactive = !existing.is_active;
      if (apiKeyEncrypted !== null) {
        existing.api_key_encrypted = apiKeyEncrypted;
        existing.key_prefix = keyPrefix;
        // A new login (or key) ends a "reconnect required" state (#757).
        existing.reconnect_required_at = null;
        existing.reconnect_reason = null;
      }
      existing.region = resolvedRegion;
      existing.is_active = true;
      existing.updated_at = new Date().toISOString();
      await repo.save(existing);
      await this.fanOutIfReactivated(wasInactive, tenantId, existing.id, manager);
      await this.afterProviderChange(agentId, tenantId, existing.id, manager);
      return { provider: existing, isNew: false };
    }

    const record: TenantProvider = Object.assign(new TenantProvider(), {
      id: randomUUID(),
      tenant_id: tenantId,
      created_by_user_id: createdByUserId ?? null,
      provider,
      auth_type: effectiveAuthType,
      // Local runners keep one 'Default' row (normalizeLabel refuses names).
      label:
        effectiveAuthType === 'local'
          ? DEFAULT_LABEL
          : await this.nextConnectionLabel(tenantId, provider, manager),
      priority: 0,
      api_key_encrypted: apiKeyEncrypted,
      key_prefix: keyPrefix,
      region: resolvedRegion,
      is_active: true,
      connected_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    });

    await repo.insert(record);
    // A brand-new provider is global + ON by default: enable it for every agent
    // the tenant owns, without changing model routes.
    await this.enableProviderForAllAgents(tenantId, record.id, manager);
    return { provider: record, isNew: true };
  }

  private async upsertProviderWithLabel(
    agentId: string | null,
    tenantId: string,
    provider: string,
    apiKey: string | undefined,
    authType: AuthType,
    region: string | undefined,
    label: string,
    createdByUserId?: string | null,
    manager?: EntityManager,
  ): Promise<{ provider: TenantProvider; isNew: boolean }> {
    const repo = this.tenantProviderRepo(manager);
    const existingRows = await repo.find({
      where: { tenant_id: tenantId, provider, auth_type: authType },
    });
    const existing =
      existingRows.find((r) => r.label.toLowerCase() === label.toLowerCase()) ?? null;
    const resolvedRegion = await this.resolveProviderRegion(
      provider,
      authType,
      region,
      apiKey,
      existing,
    );
    const apiKeyEncrypted = apiKey ? encrypt(apiKey, getEncryptionSecret()) : null;
    const keyPrefix = apiKey ? storedKeyPrefix(apiKey) : null;

    if (existing) {
      // Captured BEFORE mutation — see the same dance in upsertProvider.
      const wasInactive = !existing.is_active;
      if (apiKeyEncrypted !== null) {
        existing.api_key_encrypted = apiKeyEncrypted;
        existing.key_prefix = keyPrefix;
        // A new login (or key) ends a "reconnect required" state (#757).
        existing.reconnect_required_at = null;
        existing.reconnect_reason = null;
      }
      existing.region = resolvedRegion;
      existing.is_active = true;
      existing.updated_at = new Date().toISOString();
      await repo.save(existing);
      await this.fanOutIfReactivated(wasInactive, tenantId, existing.id, manager);
      await this.afterProviderChange(agentId, tenantId, existing.id, manager);
      return { provider: existing, isNew: false };
    }

    const activeCount = existingRows.filter((r) => r.is_active).length;
    if (activeCount >= MAX_KEYS_PER_PROVIDER) {
      throw new BadRequestException(
        `You can connect at most ${MAX_KEYS_PER_PROVIDER} keys per provider`,
      );
    }

    // If the same API key value already exists (active or inactive), update
    // that row instead of creating a duplicate. This handles OAuth reconnects
    // where the token is the same but nextOAuthLabel() generated a new label.
    // A provider's shared free key (OpenCode's `public`) identifies no account,
    // so every new label with it is its own connection.
    if (apiKey && !isSharedFreeKey(provider, apiKey)) {
      const sameKey = existingRows.find(
        (r) => !!r.api_key_encrypted && this.decryptOrNull(r.api_key_encrypted) === apiKey,
      );
      if (sameKey) {
        // Captured BEFORE mutation — see the same dance in upsertProvider.
        const wasInactive = !sameKey.is_active;
        sameKey.region = resolvedRegion;
        sameKey.is_active = true;
        sameKey.updated_at = new Date().toISOString();
        await repo.save(sameKey);
        await this.fanOutIfReactivated(wasInactive, tenantId, sameKey.id, manager);
        await this.afterProviderChange(agentId, tenantId, sameKey.id, manager);
        return { provider: sameKey, isNew: false };
      }
    }

    const record: TenantProvider = Object.assign(new TenantProvider(), {
      id: randomUUID(),
      tenant_id: tenantId,
      created_by_user_id: createdByUserId ?? null,
      provider,
      auth_type: authType,
      label,
      priority: this.nextPriority(existingRows),
      api_key_encrypted: apiKeyEncrypted,
      key_prefix: keyPrefix,
      region: resolvedRegion,
      is_active: true,
      connected_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    });

    await repo.insert(record);
    // A brand-new provider is global + ON by default: enable it for every agent
    // the tenant owns, without changing model routes.
    await this.enableProviderForAllAgents(tenantId, record.id, manager);
    return { provider: record, isNew: true };
  }

  async renameKey(
    agentId: string | null,
    tenantId: string,
    provider: string,
    authType: AuthType,
    currentLabel: string,
    newLabel: string,
  ): Promise<TenantProvider> {
    const trimmed = newLabel.trim();
    this.assertLabelLooksValid(trimmed);

    const rows = await this.providerRepo.find({
      where: { tenant_id: tenantId, provider, auth_type: authType },
    });
    const target = rows.find((r) => r.label.toLowerCase() === currentLabel.toLowerCase());
    if (!target) throw new NotFoundException('Provider key not found');
    if (rows.some((r) => r.id !== target.id && r.label.toLowerCase() === trimmed.toLowerCase())) {
      throw new BadRequestException(`A key named "${trimmed}" already exists for this provider`);
    }

    const previousLabel = target.label;
    target.label = trimmed;
    target.updated_at = new Date().toISOString();
    const mutatedAgentIds = await this.runInTransaction(undefined, async (tx) => {
      await this.tenantProviderRepo(tx).save(target);
      return this.relabelOverrides(tenantId, provider, authType, previousLabel, trimmed, tx);
    });
    for (const id of mutatedAgentIds) this.routingCache.invalidateAgent(id);
    if (agentId !== null) this.routingCache.invalidateAgent(agentId);
    this.routingCache.invalidateTenant(tenantId);
    return target;
  }

  /**
   * Set or clear (null) a connection's stream warm-up override in ms (#244).
   * Scoped to the tenant: an id from another tenant is a 404. Callers
   * invalidate the routing caches so the proxy reads the new value.
   */
  /**
   * Arm a re-authentication for a subscription connection: the next OAuth
   * sign-in for its provider (within REAUTH_TARGET_TTL_MS) writes into this
   * connection instead of creating another one.
   */
  async startReauth(tenantId: string, connectionId: string): Promise<TenantProvider> {
    const row = await this.providerRepo.findOne({
      where: { id: connectionId, tenant_id: tenantId },
    });
    if (!row) throw new NotFoundException('Provider connection not found');
    if (row.auth_type !== 'subscription') {
      throw new BadRequestException('Only subscription connections sign in again');
    }
    this.reauthTargets.set(`${tenantId}:${row.provider}`, {
      label: row.label,
      expiresAt: Date.now() + REAUTH_TARGET_TTL_MS,
    });
    return row;
  }

  /** Disarm a pending re-authentication (the sign-in was abandoned). */
  async cancelReauth(tenantId: string, connectionId: string): Promise<void> {
    const row = await this.providerRepo.findOne({
      where: { id: connectionId, tenant_id: tenantId },
    });
    if (!row) return;
    const key = `${tenantId}:${row.provider}`;
    if (this.reauthTargets.get(key)?.label === row.label) this.reauthTargets.delete(key);
  }

  private takeReauthTarget(tenantId: string, provider: string): string | undefined {
    const key = `${tenantId}:${provider}`;
    const target = this.reauthTargets.get(key);
    if (!target) return undefined;
    this.reauthTargets.delete(key);
    return target.expiresAt > Date.now() ? target.label : undefined;
  }

  /**
   * The full API key of one connection, for the owner-only reveal endpoint.
   * Tenant-scoped by id; subscription credentials (OAuth token blobs, pasted
   * tokens) are never returned. The caller checks the role and logs the reveal.
   */
  async revealApiKey(
    tenantId: string,
    connectionId: string,
  ): Promise<{ row: TenantProvider; apiKey: string }> {
    const row = await this.providerRepo.findOne({
      where: { id: connectionId, tenant_id: tenantId },
    });
    if (!row) throw new NotFoundException('Provider connection not found');
    if (!isRevealableAuthType(row.auth_type)) {
      throw new BadRequestException({
        message: 'Subscription credentials cannot be revealed.',
        code: 'credential_not_revealable',
      });
    }
    if (!row.api_key_encrypted) {
      throw new NotFoundException({
        message: 'This connection has no stored key.',
        code: 'no_stored_key',
      });
    }
    const apiKey = this.decryptOrNull(row.api_key_encrypted);
    if (apiKey === null) {
      throw new ConflictException({
        message: 'The stored key could not be decrypted with the current encryption key.',
        code: 'key_not_decryptable',
      });
    }
    if (looksLikeTokenBlob(apiKey)) {
      throw new BadRequestException({
        message: 'Login tokens and cloud credentials cannot be revealed.',
        code: 'credential_not_revealable',
      });
    }
    return { row, apiKey };
  }

  /**
   * Set, replace or clear (null) the optional admin key of a connection. Only
   * connections that support one (OpenAI by API key) accept it; the key is
   * stored encrypted and never sent on inference.
   */
  async setAdminKey(
    tenantId: string,
    connectionId: string,
    adminKey: string | null,
  ): Promise<TenantProvider> {
    const row = await this.providerRepo.findOne({
      where: { id: connectionId, tenant_id: tenantId },
    });
    if (!row) throw new NotFoundException('Provider connection not found');
    if (!supportsAdminKey(row.provider, row.auth_type)) {
      throw new BadRequestException({
        message: 'This connection does not take an admin key.',
        code: 'admin_key_not_supported',
      });
    }
    if (adminKey !== null) {
      const problem = adminKeyProblem(row.provider, adminKey);
      if (problem) throw new BadRequestException({ message: problem, code: 'invalid_admin_key' });
    }
    row.admin_key_encrypted = adminKey ? encrypt(adminKey, getEncryptionSecret()) : null;
    row.updated_at = new Date().toISOString();
    await this.providerRepo.save(row);
    return row;
  }

  async revealAdminKey(
    tenantId: string,
    connectionId: string,
  ): Promise<{ row: TenantProvider; adminKey: string }> {
    const row = await this.providerRepo.findOne({
      where: { id: connectionId, tenant_id: tenantId },
    });
    if (!row) throw new NotFoundException('Provider connection not found');
    if (!row.admin_key_encrypted || !supportsAdminKey(row.provider, row.auth_type)) {
      throw new NotFoundException({
        message: 'This connection has no stored admin key.',
        code: 'no_stored_key',
      });
    }
    const adminKey = this.decryptOrNull(row.admin_key_encrypted);
    if (adminKey === null) {
      throw new ConflictException({
        message: 'The stored key could not be decrypted with the current encryption key.',
        code: 'key_not_decryptable',
      });
    }
    return { row, adminKey };
  }

  async setStreamIdleTimeout(
    tenantId: string,
    connectionId: string,
    streamIdleTimeoutMs: number | null,
  ): Promise<TenantProvider> {
    const row = await this.providerRepo.findOne({
      where: { id: connectionId, tenant_id: tenantId },
    });
    if (!row) throw new NotFoundException('Provider connection not found');
    row.stream_idle_timeout_ms = streamIdleTimeoutMs;
    row.updated_at = new Date().toISOString();
    await this.providerRepo.save(row);
    return row;
  }

  async setStreamLoopGuard(
    tenantId: string,
    connectionId: string,
    enabled: boolean,
  ): Promise<TenantProvider> {
    const row = await this.providerRepo.findOne({
      where: { id: connectionId, tenant_id: tenantId },
    });
    if (!row) throw new NotFoundException('Provider connection not found');
    row.stream_loop_guard = enabled;
    row.updated_at = new Date().toISOString();
    await this.providerRepo.save(row);
    return row;
  }

  async setUpstreamRetryMode(
    tenantId: string,
    connectionId: string,
    mode: string | null,
  ): Promise<TenantProvider> {
    const row = await this.providerRepo.findOne({
      where: { id: connectionId, tenant_id: tenantId },
    });
    if (!row) throw new NotFoundException('Provider connection not found');
    row.upstream_retry_mode = mode;
    row.updated_at = new Date().toISOString();
    await this.providerRepo.save(row);
    return row;
  }

  async setStreamWarmup(
    tenantId: string,
    connectionId: string,
    streamWarmupMs: number | null,
  ): Promise<TenantProvider> {
    const row = await this.providerRepo.findOne({
      where: { id: connectionId, tenant_id: tenantId },
    });
    if (!row) throw new NotFoundException('Provider connection not found');
    row.stream_warmup_ms = streamWarmupMs;
    row.updated_at = new Date().toISOString();
    await this.providerRepo.save(row);
    return row;
  }

  /** Remove a connection's stored key (local servers may run without one). */
  async clearApiKey(tenantId: string, connectionId: string): Promise<void> {
    const row = await this.providerRepo.findOne({
      where: { id: connectionId, tenant_id: tenantId },
    });
    if (!row) throw new NotFoundException('Provider connection not found');
    row.api_key_encrypted = null;
    row.key_prefix = null;
    row.updated_at = new Date().toISOString();
    await this.providerRepo.save(row);
    this.routingCache.invalidateTenant(tenantId);
  }

  /**
   * Set or clear (null) an API-key connection's base URL: the shortcut of
   * its inference slot (ADR 0012). The caller has normalized and SSRF-checked
   * it (routing/account-base-url.ts).
   */
  async setBaseUrl(
    tenantId: string,
    connectionId: string,
    baseUrl: string | null,
    /** What the private-URL policy allowed the caller (ADR 0006 item 7). */
    allowPrivate = true,
  ): Promise<TenantProvider> {
    const row = await this.providerRepo.findOne({
      where: { id: connectionId, tenant_id: tenantId },
    });
    if (!row) throw new NotFoundException('Provider connection not found');
    if (baseUrl !== null && !supportsAccountBaseUrl(row.provider, row.auth_type)) {
      throw new BadRequestException(
        'Only API-key connections of a built-in provider take a base URL',
      );
    }
    const overrides = { ...effectiveUrlOverrides(connectionUrls(row)) };
    const slotPrivate: Record<string, boolean> = {};
    for (const slot of Object.keys(overrides)) {
      slotPrivate[slot] =
        row.url_overrides_private?.[slot] ?? row.allow_private_destination !== false;
    }
    for (const slot of Object.keys(legacyBaseUrlOverrides(row.provider, 'api_key', 'x'))) {
      delete overrides[slot];
      delete slotPrivate[slot];
    }
    const nextLegacy = legacyBaseUrlOverrides(row.provider, row.auth_type, baseUrl);
    Object.assign(overrides, nextLegacy);
    for (const slot of Object.keys(nextLegacy)) {
      slotPrivate[slot] = allowPrivate;
    }
    return this.saveUrlOverrides(row, overrides, allowPrivate, slotPrivate);
  }

  /**
   * Replace a connection's URL overrides (ADR 0012), already validated by
   * `checkUrlOverrides`. The legacy `base_url` mirrors the inference slot of
   * an API-key connection, for rollback.
   */
  async setUrlOverrides(
    tenantId: string,
    connectionId: string,
    overrides: Record<string, string>,
    allowPrivate: boolean,
    slotPrivate?: Record<string, boolean>,
  ): Promise<TenantProvider> {
    const row = await this.providerRepo.findOne({
      where: { id: connectionId, tenant_id: tenantId },
    });
    if (!row) throw new NotFoundException('Provider connection not found');
    return this.saveUrlOverrides(row, overrides, allowPrivate, slotPrivate);
  }

  private async saveUrlOverrides(
    row: TenantProvider,
    overrides: Record<string, string>,
    allowPrivate: boolean,
    slotPrivate?: Record<string, boolean>,
  ): Promise<TenantProvider> {
    row.url_overrides = { ...overrides };
    const resolvedSlotPrivate: Record<string, boolean> = {};
    for (const slot of Object.keys(overrides)) {
      resolvedSlotPrivate[slot] = slotPrivate?.[slot] ?? allowPrivate;
    }
    row.url_overrides_private =
      Object.keys(resolvedSlotPrivate).length > 0 ? resolvedSlotPrivate : null;
    row.base_url =
      (row.auth_type ?? 'api_key') === 'api_key' ? legacyBaseUrlFor(row.provider, overrides) : null;
    // Keep the legacy row-level boolean conservative: true only when every
    // active override permits private destinations (or no overrides remain).
    row.allow_private_destination =
      Object.keys(overrides).length === 0
        ? true
        : Object.values(resolvedSlotPrivate).every(Boolean);
    row.updated_at = new Date().toISOString();
    await this.providerRepo.save(row);
    this.routingCache.invalidateTenant(row.tenant_id);
    return row;
  }

  async reorderKeys(
    agentId: string,
    tenantId: string,
    provider: string,
    authType: AuthType,
    orderedLabels: string[],
  ): Promise<TenantProvider[]> {
    const allRows = await this.providerRepo.find({
      where: { tenant_id: tenantId, provider, auth_type: authType },
    });
    const rows = allRows.filter((r) => r.is_active);
    if (rows.length === 0) throw new NotFoundException('Provider not found');

    const byLabel = new Map(rows.map((r) => [r.label.toLowerCase(), r]));
    if (orderedLabels.length !== rows.length) {
      throw new BadRequestException(
        `Reorder must include exactly ${rows.length} labels for this provider`,
      );
    }
    const seen = new Set<string>();
    for (const label of orderedLabels) {
      const lower = label.toLowerCase();
      if (seen.has(lower)) {
        throw new BadRequestException(`Duplicate label "${label}" in reorder request`);
      }
      seen.add(lower);
      if (!byLabel.has(lower)) {
        throw new BadRequestException(`Unknown label "${label}" in reorder request`);
      }
    }

    const now = new Date().toISOString();
    const updated: TenantProvider[] = [];
    for (let i = 0; i < orderedLabels.length; i++) {
      const row = byLabel.get(orderedLabels[i].toLowerCase())!;
      row.priority = i;
      row.updated_at = now;
      updated.push(row);
    }
    await this.providerRepo.save(updated);
    this.routingCache.invalidateAgent(agentId);
    this.routingCache.invalidateTenant(tenantId);
    return updated;
  }

  private async resolveProviderRegion(
    provider: string,
    authType: AuthType,
    requestedRegion: string | undefined,
    apiKey: string | undefined,
    existing: TenantProvider | null,
  ): Promise<string | null> {
    const lower = provider.toLowerCase();

    if (lower === 'minimax' && authType === 'api_key') {
      if (requestedRegion === undefined) {
        return isMinimaxRegion(existing?.region ?? undefined) ? existing!.region : null;
      }
      if (!isMinimaxRegion(requestedRegion)) {
        throw new BadRequestException(MINIMAX_API_KEY_REGION_VALIDATION_MESSAGE);
      }
      return requestedRegion;
    }

    const subscriptionRegionConfig = getSubscriptionEndpointRegionConfig(lower, authType);
    if (subscriptionRegionConfig) {
      return this.resolveSubscriptionEndpointRegion(
        subscriptionRegionConfig,
        requestedRegion,
        existing,
      );
    }

    if (isBedrockProvider(lower) && authType === 'api_key') {
      if (requestedRegion !== undefined) {
        if (!isBedrockRegion(requestedRegion)) {
          throw new BadRequestException('AWS Bedrock region must be a valid AWS region code');
        }
        return requestedRegion;
      }

      const detectedRegion = detectBedrockRegionFromApiKey(apiKey);
      if (detectedRegion) return detectedRegion;
      return isBedrockRegion(existing?.region) ? existing.region : DEFAULT_BEDROCK_REGION;
    }

    if (PROVIDER_BY_ID_OR_ALIAS.get(lower)?.id === 'vertex' && authType === 'api_key') {
      if (requestedRegion && requestedRegion !== 'express') {
        if (!parseVertexDeployment(requestedRegion)) {
          throw new BadRequestException(
            'Vertex AI needs project/location (for example my-project/us-central1) or express',
          );
        }
        return requestedRegion;
      }
      if (requestedRegion === undefined && parseVertexDeployment(existing?.region)) {
        return existing!.region;
      }
      // A service account has no express mode: it names its own project.
      const credential = parseCloudCredential(apiKey);
      return credential?.type === 'service_account' ? `${credential.project_id}/global` : null;
    }

    if (lower === 'anthropic' && authType === 'api_key') {
      if (requestedRegion === undefined) {
        return isAnthropicWorkspaceId(existing?.region) ? existing.region : null;
      }
      if (requestedRegion === ANTHROPIC_NO_WORKSPACE) return null;
      if (!isAnthropicWorkspaceId(requestedRegion)) {
        throw new BadRequestException(ANTHROPIC_WORKSPACE_VALIDATION_MESSAGE);
      }
      return requestedRegion;
    }

    const isQwenProvider = lower === 'qwen' || lower === 'alibaba';
    if (!isQwenProvider || authType !== 'api_key') return null;

    if (requestedRegion === undefined) {
      if (apiKey) {
        return this.detectQwenRegionOrThrow(apiKey);
      }
      return isQwenResolvedEndpoint(existing?.region) ? existing.region : null;
    }

    if (!isQwenRegion(requestedRegion)) {
      throw new BadRequestException(QWEN_REGION_VALIDATION_MESSAGE);
    }

    const qwenEndpoint = normalizeQwenCompatibleBaseUrl(requestedRegion);
    if (qwenEndpoint) return qwenEndpoint;
    if (requestedRegion !== 'auto') return requestedRegion;

    const keyToProbe = await this.getQwenDetectionKey(apiKey, existing);
    if (!keyToProbe) {
      return isQwenResolvedEndpoint(existing?.region) ? existing.region : null;
    }

    return this.detectQwenRegionOrThrow(keyToProbe);
  }

  private resolveSubscriptionEndpointRegion(
    config: SubscriptionEndpointRegionConfig,
    requestedRegion: string | undefined,
    existing: TenantProvider | null,
  ): string | null {
    if (requestedRegion === undefined) {
      const existingRegion = existing?.region;
      return typeof existingRegion === 'string' && config.isRegion(existingRegion)
        ? existingRegion
        : null;
    }
    if (!config.isRegion(requestedRegion)) {
      throw new BadRequestException(config.validationMessage);
    }
    return requestedRegion;
  }

  private async getQwenDetectionKey(
    apiKey: string | undefined,
    existing: TenantProvider | null,
  ): Promise<string | null> {
    if (apiKey) return apiKey;
    if (!existing?.api_key_encrypted) return null;

    try {
      return decryptWithAny(existing.api_key_encrypted, getDecryptionSecrets()).plaintext;
    } catch {
      this.logger.warn('Failed to decrypt API key while auto-detecting Alibaba region');
      return null;
    }
  }

  private async detectQwenRegionOrThrow(apiKey: string): Promise<string> {
    const detected = await detectQwenRegion(apiKey);
    if (detected) return detected;

    throw new BadRequestException(
      'Could not auto-detect Alibaba region from this API key. Verify the key and try again.',
    );
  }

  async registerSubscriptionProvider(
    agentId: string,
    tenantId: string,
    provider: string,
    createdByUserId?: string | null,
  ): Promise<{ isNew: boolean }> {
    if (!isSupportedSubscriptionProvider(provider)) {
      this.logger.debug(`Ignoring unsupported subscription provider registration for ${provider}`);
      return { isNew: false };
    }

    const existing = await this.providerRepo.findOne({
      where: { tenant_id: tenantId, provider, auth_type: 'subscription' },
    });

    if (existing) {
      // Deliberately do NOT reactivate an inactive row here. Unlike the
      // user-driven upsert paths (an explicit reconnect via the providers UI),
      // this entry point is the agent's automatic capability re-registration.
      // A subscription the user explicitly removed (is_active = false) must stay
      // removed until the user re-adds it — otherwise a background agent report
      // would silently resurrect it. We still re-grant the calling agent access
      // so an active row stays usable; for an inactive row that grant is inert.
      await this.afterProviderChange(agentId, tenantId, existing.id);
      return { isNew: false };
    }
    const hasApiKey = await this.providerRepo.findOne({
      where: { tenant_id: tenantId, provider, auth_type: 'api_key', is_active: true },
    });
    if (hasApiKey) return { isNew: false };

    const record: TenantProvider = Object.assign(new TenantProvider(), {
      id: randomUUID(),
      tenant_id: tenantId,
      created_by_user_id: createdByUserId ?? null,
      provider,
      auth_type: 'subscription',
      label: await this.nextConnectionLabel(tenantId, provider),
      priority: 0,
      api_key_encrypted: null,
      key_prefix: null,
      is_active: true,
      connected_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    });

    await this.providerRepo.insert(record);
    // A brand-new subscription provider is global + ON by default: enable it for
    // every agent the tenant owns, without changing model routes.
    await this.enableProviderForAllAgents(tenantId, record.id);
    return { isNew: true };
  }

  private async afterProviderChange(
    agentId: string | null,
    tenantId: string,
    userProviderId?: string,
    manager?: EntityManager,
  ): Promise<void> {
    if (agentId === null) {
      await this.recalculateTiersForTenant(tenantId);
    } else {
      if (userProviderId) await this.enableProviderForAgent(agentId, userProviderId, manager);
      this.routingCache.invalidateAgent(agentId);
    }
    this.routingCache.invalidateTenant(tenantId);
  }

  /**
   * Flip `auth_type` on an existing `tenant_providers` row in-place without
   * deactivating it or cleaning up tier overrides. Used by custom-provider
   * renames that cross the local ↔ api_key boundary (LM Studio ↔ freeform
   * name), where going through removeProvider+upsertProvider would churn
   * tier assignments for what is visually just a name change.
   */
  async retagAuthType(
    agentId: string | null,
    tenantId: string,
    provider: string,
    nextAuthType: AuthType,
  ): Promise<void> {
    // Wrap the dedupe + flip in a transaction so a crash between the
    // collision DELETE and the retag SAVE can't leave the row set in a
    // half-updated state (losing the collision row while the source still
    // carries the old auth_type).
    const invalidated = await this.providerRepo.manager.transaction(async (manager) => {
      const txRepo = manager.getRepository(TenantProvider);
      const rows = await txRepo.find({ where: { tenant_id: tenantId, provider } });
      // A custom provider can hold several connections; all of them move.
      const targets = rows.filter((r) => r.auth_type !== nextAuthType && r.is_active);
      if (targets.length === 0) return false;

      for (const target of targets) {
        // Protect the unique index on (tenant_id, provider, auth_type, LOWER(label)):
        // if a row already exists for the destination auth_type with the same
        // label, the UPDATE would fail. Drop the stale destination row first.
        const collision = rows.find(
          (r) =>
            r.auth_type === nextAuthType && r.label.toLowerCase() === target.label.toLowerCase(),
        );
        if (collision) {
          await txRepo.remove(collision);
        }

        target.auth_type = nextAuthType;
        target.updated_at = new Date().toISOString();
        await txRepo.save(target);
      }
      return true;
    });

    if (invalidated) {
      if (agentId !== null) this.routingCache.invalidateAgent(agentId);
      this.routingCache.invalidateTenant(tenantId);
    }
  }

  async removeProvider(
    agentId: string | null,
    tenantId: string,
    provider: string,
    authType?: AuthType,
    label?: string,
    manager?: EntityManager,
  ): Promise<{ notifications: string[] }> {
    if (label) {
      return this.removeKeyByLabel(agentId, tenantId, provider, authType, label, manager);
    }

    // Legacy disconnect: deactivate every active key for the (provider,
    // [auth_type]) tuple. Route rows are user-controlled, so disconnect is
    // blocked until all routes pointing at the target provider/key are removed
    // explicitly through the routing UI.
    const repo = this.tenantProviderRepo(manager);
    const where: FindOptionsWhere<TenantProvider> = {
      tenant_id: tenantId,
      provider,
      is_active: true,
    };
    if (authType) where.auth_type = authType;
    const activeRows = await repo.find({ where });
    let affectedRows = activeRows;

    if (activeRows.length === 0) {
      const fallbackWhere: FindOptionsWhere<TenantProvider> = { tenant_id: tenantId, provider };
      if (authType) fallbackWhere.auth_type = authType;
      const any = await repo.findOne({ where: fallbackWhere });
      if (!any) throw new NotFoundException('Provider not found');
      affectedRows = [any];
    } else {
      await this.assertProviderRoutesNotUsed(tenantId, activeRows);
      const now = new Date().toISOString();
      for (const row of activeRows) {
        row.is_active = false;
        row.updated_at = now;
      }
      await repo.save(activeRows);
    }
    await this.deleteProviderAccess(
      affectedRows.map((row) => row.id),
      manager,
    );

    const targetAgentIds = await this.listOwnedAgentIds(tenantId);
    for (const target of targetAgentIds) {
      this.routingCache.invalidateAgent(target);
    }
    if (agentId !== null) this.routingCache.invalidateAgent(agentId);
    this.routingCache.invalidateTenant(tenantId);

    return { notifications: [] };
  }

  /** Resolve the ids of every non-deleted agent the tenant owns. */
  async listOwnedAgentIds(tenantId: string): Promise<string[]> {
    return (await this.listOwnedAgentRouteTargets(tenantId)).map((agent) => agent.id);
  }

  private async listOwnedAgentRouteTargets(tenantId: string): Promise<OwnedAgentRouteTarget[]> {
    const agents = await this.agentRepo
      .createQueryBuilder('a')
      .where('a.tenant_id = :tenantId', { tenantId })
      .andWhere('a.deleted_at IS NULL')
      .select(['a.id AS id', 'a.name AS name', 'a.display_name AS display_name'])
      .getRawMany<{ id: string; name: string | null; display_name: string | null }>();
    return agents.map((agent) => {
      const displayName = agent.display_name?.trim();
      const name = agent.name?.trim();
      return {
        id: agent.id,
        name: displayName || name || agent.id,
      };
    });
  }

  private async assertProviderRoutesNotUsed(
    tenantId: string,
    providerRows: TenantProvider[],
  ): Promise<void> {
    if (providerRows.length === 0) return;

    const first = await this.findFirstProviderRouteReference(tenantId, providerRows);
    if (!first) return;

    throw new ConflictException(
      `Cannot disconnect provider while its models are assigned to routing. ` +
        `Update routing first (agent "${first.agentName}", ${formatRouteSurface(first)}, ` +
        `${first.position}: ${first.model}).`,
    );
  }

  private async findFirstProviderRouteReference(
    tenantId: string,
    providerRows: TenantProvider[],
  ): Promise<ProviderRouteReference | null> {
    const agents = await this.listOwnedAgentRouteTargets(tenantId);
    if (agents.length === 0) return null;

    const agentIds = agents.map((agent) => agent.id);
    const agentNamesById = new Map(agents.map((agent) => [agent.id, agent.name]));
    const enabledIdsByAgent = await this.listEnabledProviderIdsByAgent(agentIds);
    const providerRowsForAgent = (agentId: string) => {
      if (!enabledIdsByAgent) return providerRows;
      const enabled = enabledIdsByAgent.get(agentId);
      if (!enabled || enabled.size === 0) return [];
      return providerRows.filter((row) => enabled.has(row.id));
    };
    const agentName = (agentId: string) => agentNamesById.get(agentId) ?? agentId;

    const tiers = await this.tierRepo.find({ where: { agent_id: In(agentIds) } });
    for (const tier of tiers) {
      const match = this.findProviderRouteReferenceInRoutes(
        tier.agent_id,
        agentName(tier.agent_id),
        'tier',
        tier.tier,
        tier.override_route,
        tier.fallback_routes,
        providerRowsForAgent(tier.agent_id),
      );
      if (match) return match;
    }

    // Virtual models (ADR 0004): enabled and disabled rows both count, since a
    // disabled row keeps its chain and would come back with a dangling route.
    // Routes a virtual inherits from Default are not stored on the row and are
    // already protected by the tier scan above.
    if (this.virtualModelRepo) {
      const virtualModels = await this.virtualModelRepo.find({
        where: { tenant_id: tenantId, agent_id: In(agentIds) },
        order: { sort_order: 'ASC' },
      });
      for (const vm of virtualModels) {
        const match = this.findProviderRouteReferenceInRoutes(
          vm.agent_id,
          agentName(vm.agent_id),
          'virtual model',
          vm.name,
          vm.override_route,
          vm.fallback_routes,
          providerRowsForAgent(vm.agent_id),
        );
        if (match) return match;
      }
    }

    return null;
  }

  private async listEnabledProviderIdsByAgent(
    agentIds: string[],
  ): Promise<Map<string, Set<string>> | null> {
    if (!this.enabledProviderRepo) return null;
    const rows = await this.enabledProviderRepo.find({ where: { agent_id: In(agentIds) } });
    const byAgent = new Map<string, Set<string>>();
    for (const row of rows) {
      const enabled = byAgent.get(row.agent_id) ?? new Set<string>();
      enabled.add(row.tenant_provider_id);
      byAgent.set(row.agent_id, enabled);
    }
    return byAgent;
  }

  private findProviderRouteReferenceInRoutes(
    agentId: string,
    agentName: string,
    surface: ProviderRouteReference['surface'],
    name: string,
    overrideRoute: ModelRoute | null,
    fallbackRoutes: ModelRoute[] | null,
    providerRows: TenantProvider[],
  ): ProviderRouteReference | null {
    if (providerRows.length === 0) return null;
    if (this.routeBelongsToProviderRows(overrideRoute, providerRows)) {
      return {
        agentId,
        agentName,
        surface,
        name,
        model: overrideRoute!.model,
        position: 'primary',
      };
    }

    for (const [i, fallback] of (fallbackRoutes ?? []).entries()) {
      if (!this.routeBelongsToProviderRows(fallback, providerRows)) continue;
      return {
        agentId,
        agentName,
        surface,
        name,
        model: fallback.model,
        position: `fallback ${i + 1}`,
      };
    }
    return null;
  }

  private routeBelongsToProviderRows(route: ModelRoute | null, rows: TenantProvider[]): boolean {
    if (!route) return false;
    return rows.some((row) => this.routeBelongsToProviderRow(route, row));
  }

  private routeBelongsToProviderRow(route: ModelRoute, row: TenantProvider): boolean {
    const providerName = row.provider.toLowerCase();
    const rowLabel = (row.label ?? DEFAULT_LABEL).toLowerCase();
    const routeProvider = route.provider?.toLowerCase();

    if (routeProvider) {
      if (routeProvider !== providerName) return false;
      if (route.authType && route.authType !== row.auth_type) return false;

      const routeLabel = route.keyLabel?.toLowerCase();
      if (routeLabel) return routeLabel === rowLabel;
      return row.priority === 0;
    }

    if (route.authType && route.authType !== row.auth_type) return false;
    const routeLabel = route.keyLabel?.toLowerCase();
    if (routeLabel) return routeLabel === rowLabel;
    if (row.priority !== 0) return false;

    const model = route.model.toLowerCase();
    if (model.startsWith(`${providerName}/`)) return true;
    if (
      Array.isArray(row.cached_models) &&
      row.cached_models.some((cached) => cached.id.toLowerCase() === model)
    ) {
      return true;
    }
    const pricing = this.pricingCache.getByModel(route.model)?.provider.toLowerCase();
    return pricing === providerName;
  }

  /**
   * Delete a single labeled key from a provider's chain. If it was the last
   * key for the (agent, provider, auth_type) tuple, falls through to the
   * existing whole-provider teardown. Routes pinned to an active key block
   * deletion; inactive keys are already disconnected, so deleting them clears
   * stale label pins and removes the row.
   */
  private async removeKeyByLabel(
    agentId: string | null,
    tenantId: string,
    provider: string,
    authType: AuthType | undefined,
    label: string,
    manager?: EntityManager,
  ): Promise<{ notifications: string[] }> {
    const repo = this.tenantProviderRepo(manager);
    const where: FindOptionsWhere<TenantProvider> = { tenant_id: tenantId, provider };
    if (authType) where.auth_type = authType;
    const matching = await repo.find({ where });
    if (matching.length === 0) throw new NotFoundException('Provider not found');

    const target = matching.find((r) => r.label.toLowerCase() === label.toLowerCase());
    if (!target) throw new NotFoundException('Provider key not found');

    if (!target.is_active) {
      const mutatedAgentIds = await this.runInTransaction(manager, async (tx) => {
        const mutated = await this.relabelOverrides(
          tenantId,
          provider,
          target.auth_type,
          target.label,
          null,
          tx,
        );
        // Historical agent_messages are preserved via the FK ON DELETE SET NULL,
        // consistent with active-key deletion.
        await this.tenantProviderRepo(tx).remove(target);
        await this.deleteProviderAccess([target.id], tx);
        await this.renumberPriorities(tenantId, provider, target.auth_type, tx);
        return mutated;
      });
      for (const id of mutatedAgentIds) this.routingCache.invalidateAgent(id);
      if (agentId !== null) this.routingCache.invalidateAgent(agentId);
      this.routingCache.invalidateTenant(tenantId);
      return { notifications: [] };
    }

    const stillHasOtherKeys = matching.some(
      (r) => r.id !== target.id && r.is_active && isThinkerUsableProvider(r),
    );

    if (!stillHasOtherKeys) {
      // Last key — delegate to the no-label path. We pass authType through so
      // the lookup matches what we just deleted.
      return this.removeProvider(agentId, tenantId, provider, target.auth_type, undefined, manager);
    }

    await this.assertProviderRoutesNotUsed(tenantId, [target]);
    await this.runInTransaction(manager, async (tx) => {
      await this.tenantProviderRepo(tx).remove(target);
      await this.deleteProviderAccess([target.id], tx);
      await this.renumberPriorities(tenantId, provider, target.auth_type, tx);
    });
    if (agentId !== null) this.routingCache.invalidateAgent(agentId);
    this.routingCache.invalidateTenant(tenantId);
    return { notifications: [] };
  }

  async deactivateAllProviders(agentId: string, tenantId: string): Promise<void> {
    const activeProviders = await this.providerRepo.find({
      where: { tenant_id: tenantId, is_active: true },
    });
    await this.assertProviderRoutesNotUsed(tenantId, activeProviders);

    await this.providerRepo.update(
      { tenant_id: tenantId },
      { is_active: false, updated_at: new Date().toISOString() },
    );
    await this.deleteProviderAccess(activeProviders.map((provider) => provider.id));
    // The deactivation is tenant-wide, so every owned agent's routing cache is
    // stale — not just the agent whose page triggered it.
    for (const ownedAgentId of await this.listOwnedAgentIds(tenantId)) {
      this.routingCache.invalidateAgent(ownedAgentId);
    }
    this.routingCache.invalidateAgent(agentId);
    this.routingCache.invalidateTenant(tenantId);
  }

  private async cleanupUnsupportedSubscriptionProviders(tenantId: string): Promise<void> {
    const activeProviders = await this.providerRepo.find({
      where: { tenant_id: tenantId, is_active: true },
    });
    const unsupported = activeProviders.filter(
      (record) => record.auth_type === 'subscription' && !isThinkerUsableProvider(record),
    );
    if (unsupported.length === 0) return;

    const now = new Date().toISOString();
    for (const record of unsupported) {
      record.is_active = false;
      record.updated_at = now;
    }
    await this.providerRepo.save(unsupported);

    const unsupportedIds = new Set(unsupported.map((record) => record.id));
    const remainingActive = activeProviders.filter((record) => !unsupportedIds.has(record.id));
    const usableProviders = remainingActive.filter(isThinkerUsableProvider);

    const removedProviders = Array.from(
      new Set(
        unsupported
          .map((record) => record.provider)
          .filter(
            (provider) =>
              !usableProviders.some(
                (record) => record.provider.toLowerCase() === provider.toLowerCase(),
              ),
          ),
      ),
    );

    // Routes that still name these providers are skipped at resolution time
    // (every request re-checks availability), but cached resolutions would keep
    // serving them until they expire: drop them for every owned agent.
    for (const ownedAgentId of await this.listOwnedAgentIds(tenantId)) {
      this.routingCache.invalidateAgent(ownedAgentId);
    }

    if (removedProviders.length > 0) {
      this.logger.debug(
        `Deactivated unsupported subscription providers for tenant=${tenantId}: ${removedProviders.join(', ')}`,
      );
    }
    this.routingCache.invalidateTenant(tenantId);
  }

  /**
   * Update tier_assignments and virtual_models rows that reference a
   * specific provider key by label. Pass `nextLabel = null` to clear the
   * binding (used when the key is deleted — the assignment then resolves to
   * the new primary key).
   */
  private async relabelOverrides(
    tenantId: string,
    provider: string,
    authType: AuthType,
    previousLabel: string,
    nextLabel: string | null,
    manager?: EntityManager,
  ): Promise<Set<string>> {
    const providerLower = provider.toLowerCase();
    const previousLower = previousLabel.toLowerCase();
    // Scope a route match to the (provider, authType) tuple so renaming one
    // provider's "Default" key doesn't accidentally rewrite another provider's
    // pinned label that happens to share the same string. Cubic flagged this
    // as P1 — keep it tight.
    const routeMatchesKey = (route: ModelRoute | null): boolean => {
      if (!route) return false;
      if (!route.keyLabel) return false;
      if (route.keyLabel.toLowerCase() !== previousLower) return false;
      if (route.provider.toLowerCase() !== providerLower) return false;
      if (route.authType !== authType) return false;
      return true;
    };
    const replaceKeyLabel = (route: ModelRoute): ModelRoute => ({
      ...route,
      keyLabel: nextLabel ?? null,
    });

    // Keys are tenant-global: a rename must rewrite pinned routes on every
    // agent the tenant owns, not just the one whose page triggered it. Stale
    // labels make the proxy silently fall back to the first key by priority.
    const mutatedAgentIds = new Set<string>();
    const ownedAgentIds = await this.listOwnedAgentIds(tenantId);
    if (ownedAgentIds.length === 0) return mutatedAgentIds;
    const tierRepo = this.tierAssignmentRepo(manager);
    const tiers = await tierRepo.find({ where: { agent_id: In(ownedAgentIds) } });
    const tiersToSave: TierAssignment[] = [];
    const now = new Date().toISOString();
    for (const t of tiers) {
      let mutated = false;
      if (routeMatchesKey(t.override_route)) {
        t.override_route = replaceKeyLabel(t.override_route!);
        mutated = true;
      }
      if (t.fallback_routes && t.fallback_routes.some(routeMatchesKey)) {
        t.fallback_routes = t.fallback_routes.map((r) =>
          routeMatchesKey(r) ? replaceKeyLabel(r) : r,
        );
        mutated = true;
      }
      if (mutated) {
        t.updated_at = now;
        tiersToSave.push(t);
        mutatedAgentIds.add(t.agent_id);
      }
    }
    if (tiersToSave.length > 0) await tierRepo.save(tiersToSave);

    // Virtual models (ADR 0004) pin keys the same way. Without this a virtual
    // pinned to a renamed key would fall back to the provider's first key and
    // bill another account. Enabled and disabled rows alike, as for the guard.
    const vmRepo = this.virtualModelRepository(manager);
    if (vmRepo) {
      const virtualModels = await vmRepo.find({ where: { tenant_id: tenantId } });
      const virtualModelsToSave: VirtualModel[] = [];
      for (const vm of virtualModels) {
        let mutated = false;
        if (routeMatchesKey(vm.override_route)) {
          vm.override_route = replaceKeyLabel(vm.override_route!);
          mutated = true;
        }
        if (vm.fallback_routes && vm.fallback_routes.some(routeMatchesKey)) {
          vm.fallback_routes = vm.fallback_routes.map((r) =>
            routeMatchesKey(r) ? replaceKeyLabel(r) : r,
          );
          mutated = true;
        }
        if (mutated) {
          vm.updated_at = now;
          virtualModelsToSave.push(vm);
          mutatedAgentIds.add(vm.agent_id);
        }
      }
      if (virtualModelsToSave.length > 0) await vmRepo.save(virtualModelsToSave);
    }

    return mutatedAgentIds;
  }

  private async renumberPriorities(
    tenantId: string,
    provider: string,
    authType: AuthType,
    manager?: EntityManager,
  ): Promise<void> {
    const repo = this.tenantProviderRepo(manager);
    const allRows = await repo.find({
      where: { tenant_id: tenantId, provider, auth_type: authType },
      order: { priority: 'ASC' },
    });
    // Only contiguous-renumber active rows. Inactive rows are deactivated
    // history; their priorities don't affect the user-visible chain and we
    // don't want to "re-promote" a dormant key by collapsing the index.
    const rows = allRows.filter((r) => r.is_active);
    const now = new Date().toISOString();
    let changed = false;
    for (let i = 0; i < rows.length; i++) {
      if (rows[i].priority !== i) {
        rows[i].priority = i;
        rows[i].updated_at = now;
        changed = true;
      }
    }
    if (changed) await repo.save(rows);
  }

  private normalizeLabel(label: string | undefined, authType: AuthType): string | undefined {
    if (label === undefined) return undefined;
    const trimmed = label.trim();
    if (trimmed.length === 0) {
      throw new BadRequestException('Key name must not be empty');
    }
    // Local providers (Ollama, LM Studio) don't store credentials, so a
    // multi-key chain has no semantic meaning — keep them at one row.
    if (authType === 'local' && trimmed.toLowerCase() !== DEFAULT_LABEL.toLowerCase()) {
      throw new BadRequestException(
        `Custom key names are not supported for local providers (got auth_type=${authType})`,
      );
    }
    this.assertLabelLooksValid(trimmed);
    return trimmed;
  }

  private assertLabelLooksValid(label: string): void {
    if (label.length === 0) {
      throw new BadRequestException('Key name must not be empty');
    }
    if (label.length > MAX_LABEL_LENGTH) {
      throw new BadRequestException(`Key name must be at most ${MAX_LABEL_LENGTH} characters`);
    }
  }

  private decryptOrNull(encrypted: string): string | null {
    try {
      return decryptWithAny(encrypted, getDecryptionSecrets()).plaintext;
    } catch {
      return null;
    }
  }

  private nextPriority(existing: TenantProvider[]): number {
    const active = existing.filter((r) => r.is_active);
    if (active.length === 0) return 0;
    return Math.max(...active.map((r) => r.priority)) + 1;
  }

  /**
   * Returns a unique label for a new OAuth key. If no row exists yet for this
   * (user, provider, subscription) tuple, returns undefined so the caller
   * falls through to the legacy single-key upsert (creating "Default"). When
   * a "Default" row already exists, returns "Key 2", "Key 3", etc.
   */
  /**
   * The label for a new subscription connection: the re-auth target when one
   * is armed, else `<provider>-N` with the lowest N free among the provider's
   * connections of any auth type (a removed `anthropic-1` is suggested again).
   */
  async nextOAuthLabel(tenantId: string, provider: string): Promise<string | undefined> {
    const reauthLabel = this.takeReauthTarget(tenantId, provider);
    if (reauthLabel) return reauthLabel;
    return this.nextConnectionLabel(tenantId, provider);
  }

  /**
   * The name for a new connection: `<provider>-N` (`custom-N` for custom
   * providers) with the lowest N no connection of that provider uses, across
   * every auth type. Removing `anthropic-1` frees the name for the next one.
   */
  async nextConnectionLabel(
    tenantId: string,
    provider: string,
    manager?: EntityManager,
  ): Promise<string> {
    const existing = await this.tenantProviderRepo(manager).find({
      where: { tenant_id: tenantId, provider },
      select: { label: true },
    });
    return nextConnectionLabelFrom(
      provider,
      existing.map((r) => r.label),
    );
  }
}

/** Lowest free `<prefix>-N` among `labels` (case-insensitive). */
export function nextConnectionLabelFrom(provider: string, labels: string[]): string {
  const lower = provider.toLowerCase();
  const prefix = lower.startsWith('custom:') ? 'custom' : lower;
  const taken = new Set(labels.map((l) => l.toLowerCase()));
  let n = 1;
  while (taken.has(`${prefix}-${n}`)) n++;
  return `${prefix}-${n}`;
}
