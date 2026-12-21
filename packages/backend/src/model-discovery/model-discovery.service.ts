import {
  linkedGlobalRoutes,
  routesUseProvider,
} from '../routing/routing-core/global-virtual-grants';
import { Injectable, Logger, Inject, Optional } from '@nestjs/common';
import { emitAlert } from '../common/services/alert-sink';
import { modelChangeAlerts } from './model-change-alerts';
import { withRetirement } from './model-retirement';
import { diffModelIds, notifyModelCatalogChange } from './model-catalog-change';
import { ProxyEgressService } from '../proxy-servers/proxy-egress.service';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { type AuthType, type ModelModality } from 'thinker-shared';
import { asServiceModel, serviceOutputOf } from './service-models';
import { OPENCODE_FREE_KEY } from '../common/constants/subscription-clients';
import { TenantProvider } from '../entities/tenant-provider.entity';
import { AgentEnabledProvider } from '../entities/agent-enabled-provider.entity';
import {
  CustomProvider,
  type CustomProviderModel,
  type LocalModelCapability,
} from '../entities/custom-provider.entity';
import {
  ProviderModelFetcherService,
  PROVIDER_BLOCKLIST,
  PROVIDER_NON_CHAT,
  filterNonChatModels,
  type ModelUrlOverrides,
  type ProviderModelFetchOptions,
  modelsRegionEndpoint,
} from './provider-model-fetcher.service';
import { connectionUrls, resolveProviderUrl } from '../routing/provider-urls/provider-urls';
import { ProviderModelRegistryService } from './provider-model-registry.service';
import { DiscoveredModel, contextWindowFields, type RuntimeModelFacts } from './model-fetcher';
import { decryptWithAny, getDecryptionSecrets } from '../common/utils/crypto.util';
import { computeQualityScore } from '../database/quality-score.util';
import { PricingSyncService } from '../database/pricing-sync.service';
import {
  ModelsDevSyncService,
  type ModelsDevModelEntry,
} from '../database/models-dev-sync.service';
import { parseOAuthTokenBlob } from '../routing/oauth/core';
import { isBedrockProvider } from '../routing/bedrock-region';
import { isServiceAccountKey } from '../routing/cloud-credentials/cloud-credentials';
import { vertexEndpointKey } from '../routing/vertex-deployment';
import { CopilotTokenService } from '../routing/proxy/copilot-token.service';
import {
  findOpenRouterPrefix,
  lookupWithVariants,
  buildFallbackModels,
  buildModelsDevFallback,
  buildSubscriptionFallbackModels,
  reconcileCachedSubscriptionContextWindow,
  supplementWithKnownModels,
} from './model-fallback';
import { resolveMetadataEntry } from './metadata-identity';
import { lookupKnownPrice } from './known-model-prices';
import { lookupKnownModalities } from './known-model-modalities';
import {
  mergeModelCapabilities,
  modelSupportsStreaming,
  supportsDecisionModality,
} from './model-capabilities';
import { LiveContextService } from './live-context';
import { LocalServerRefreshService } from './local-server-refresh.service';
import { ModelPricingCacheService } from '../model-prices/model-pricing-cache.service';
import { localServerRootUrl, type LocalServerType } from '../common/constants/local-servers';
// Import static helpers directly to avoid circular dependency with RoutingModule
/** What a local server said its model does; null = it did not say. */
function localRuntimeFacts(type: LocalServerType, model: CustomProviderModel): RuntimeModelFacts {
  const fact = (capability: LocalModelCapability): boolean | null =>
    model.capabilities?.includes(capability)
      ? true
      : model.unsupported?.includes(capability)
        ? false
        : null;
  return {
    reasoning: fact('reasoning'),
    tools: fact('tools'),
    imageInput: fact('vision'),
    // Every known runtime constrains output to a JSON schema; another server may not.
    structuredOutputs: type === 'generic' ? null : true,
  };
}

const customProviderKey = (id: string) => `custom:${id}`;
const customModelKey = (id: string, modelName: string) => `custom:${id}/${modelName}`;

function isQwenProvider(providerId: string): boolean {
  const lower = providerId.toLowerCase();
  return lower === 'qwen' || lower === 'alibaba';
}

function modelsDevModelIdPrefix(providerId: string): string | undefined {
  const lower = providerId.toLowerCase();
  return lower === 'opencode-go' || lower === 'opencode' ? lower : undefined;
}

function nonChatFilterKey(providerId: string, authType: AuthType): string {
  const normalizedProvider = providerId.toLowerCase();
  if (authType !== 'subscription') return normalizedProvider;

  const subscriptionKey = `${normalizedProvider}-subscription`;
  if (PROVIDER_NON_CHAT[subscriptionKey] || PROVIDER_BLOCKLIST[subscriptionKey]) {
    return subscriptionKey;
  }
  return normalizedProvider;
}

/** 2-minute TTL for the per-agent discovered-model list, matching RoutingCacheService. */
const MODELS_CACHE_TTL_MS = 120_000;

interface ModelsCacheEntry {
  tenantId: string;
  data: DiscoveredModel[];
  expiresAt: number;
}

interface DiscoverModelsOptions {
  forceRefresh?: boolean;
  skipModelsDevRefresh?: boolean;
}

@Injectable()
export class ModelDiscoveryService {
  private readonly logger = new Logger(ModelDiscoveryService.name);

  // Per-agent cache for getModelsForAgent(). This is the hottest uncached DB
  // hit on the routing decision path (every override/specificity request calls
  // it via isModelAvailable / getModelForAgent). The cache lives here rather
  // than in RoutingCacheService to avoid a module-level circular dependency:
  // RoutingCoreModule already imports ModelDiscoveryModule, so the reverse edge
  // would form a cycle. Invalidation is driven by the discovery write path
  // (below) and by ResolveService bridging RoutingCacheService.invalidateAgent
  // to invalidate() — see ResolveService for the wiring.
  private readonly modelsCache = new Map<string, ModelsCacheEntry>();

  constructor(
    @InjectRepository(TenantProvider)
    private readonly providerRepo: Repository<TenantProvider>,
    @InjectRepository(CustomProvider)
    private readonly customProviderRepo: Repository<CustomProvider>,
    private readonly fetcher: ProviderModelFetcherService,
    @Optional()
    @Inject(PricingSyncService)
    private readonly pricingSync: PricingSyncService | null,
    @Optional()
    @Inject(ModelsDevSyncService)
    private readonly modelsDevSync: ModelsDevSyncService | null,
    @Optional()
    @Inject(ProviderModelRegistryService)
    private readonly modelRegistry: ProviderModelRegistryService | null,
    @Optional()
    @Inject(CopilotTokenService)
    private readonly copilotTokenService: CopilotTokenService | null,
    @Optional()
    @InjectRepository(AgentEnabledProvider)
    private readonly enabledProviderRepo: Repository<AgentEnabledProvider> | null = null,
    @Optional()
    @Inject(ProxyEgressService)
    private readonly egress: ProxyEgressService | null = null,
    @Optional()
    @Inject(LiveContextService)
    private readonly liveContext: LiveContextService | null = null,
    @Optional()
    @Inject(LocalServerRefreshService)
    private readonly localRefresh: LocalServerRefreshService | null = null,
    @Optional()
    @Inject(ModelPricingCacheService)
    private readonly pricingCache: ModelPricingCacheService | null = null,
  ) {}

  /** Discovery goes out through the connection's outbound proxy chain. */
  async discoverModels(
    provider: TenantProvider,
    options: DiscoverModelsOptions = {},
  ): Promise<DiscoveredModel[]> {
    if (!this.egress) return this.discoverModelsInScope(provider, options);
    return this.egress.runForConnection(provider.tenant_id, provider.provider, provider.id, () =>
      this.discoverModelsInScope(provider, options),
    );
  }

  private async discoverModelsInScope(
    provider: TenantProvider,
    options: DiscoverModelsOptions,
  ): Promise<DiscoveredModel[]> {
    let apiKey = '';
    let resourceUrl: string | undefined;
    const lowerProvider = provider.provider.toLowerCase();
    const urls = connectionUrls(provider);
    if (provider.api_key_encrypted) {
      try {
        apiKey = decryptWithAny(provider.api_key_encrypted, getDecryptionSecrets()).plaintext;
      } catch {
        this.logger.warn(`Failed to decrypt key for provider ${provider.provider}`);
        return [];
      }
    }

    // OAuth-backed subscription providers store an encrypted token blob.
    // Unwrap it so model discovery can call the provider-native /models endpoint.
    if (provider.auth_type === 'subscription' && apiKey) {
      if (
        lowerProvider === 'openai' ||
        lowerProvider === 'anthropic' ||
        lowerProvider === 'minimax' ||
        lowerProvider === 'kiro' ||
        lowerProvider === 'xai' ||
        lowerProvider === 'opencode-go'
      ) {
        // Kiro's token blob is an OAuthTokenBlob superset (source 'kiro-oidc',
        // plus client credentials), so the generic unwrap reads its access
        // token too. Refresh-on-expiry happens in the provider OAuth services;
        // discovery just uses the stored token.
        const blob = parseOAuthTokenBlob(apiKey);
        if (blob?.t) {
          apiKey = blob.t;
          if (lowerProvider === 'minimax' && blob.u) {
            resourceUrl = blob.u;
          }
        }
      } else if (lowerProvider === 'copilot' && this.copilotTokenService) {
        try {
          apiKey = await this.copilotTokenService.getCopilotToken(
            apiKey,
            resolveProviderUrl(urls, 'token_exchange') ?? undefined,
          );
        } catch {
          this.logger.warn(
            'Copilot token exchange failed for model discovery — falling back to known models',
          );
          apiKey = '';
        }
      }
    }
    // The regional or plan base of the listing (MiniMax's OAuth resource URL
    // included), the same one inference uses.
    const endpointOverride = modelsRegionEndpoint(
      provider.provider,
      provider.auth_type,
      provider.region,
      resourceUrl,
    );

    // The connection's own listing URLs (ADR 0012): an explicit override, or
    // one that follows an overridden inference base.
    const urlOverrides: ModelUrlOverrides = {};
    for (const slot of [
      'models',
      'models_base_catalog',
      'models_recommended',
      'cris_profiles',
    ] as const) {
      const resolved = resolveProviderUrl(urls, slot);
      if (resolved?.overridden) urlOverrides[slot] = resolved;
    }

    if (options.forceRefresh && !options.skipModelsDevRefresh) {
      await this.refreshModelsDevCache();
    }

    let raw: DiscoveredModel[];

    const useCuratedSubscriptionModels =
      provider.auth_type === 'subscription' &&
      (!apiKey || (lowerProvider === 'anthropic' && !urlOverrides.models));

    const fetchOptions: ProviderModelFetchOptions = {
      ...(options.forceRefresh ? { forceRefresh: true } : {}),
      ...(provider.label ? { connectionLabel: provider.label } : {}),
      // Bedrock keeps its last discovered CRIS profiles if the control plane fails.
      ...(isBedrockProvider(provider.provider)
        ? { previousModels: provider.cached_models ?? [] }
        : {}),
      ...(Object.keys(urlOverrides).length > 0 ? { urls: urlOverrides } : {}),
      // Bedrock lists its CRIS profiles in the connection's own region.
      // An organization-scoped Anthropic key lists under its workspace id.
      ...(isBedrockProvider(provider.provider) || lowerProvider === 'anthropic'
        ? { region: provider.region ?? null }
        : {}),
    };
    const fetchProviderModels = () =>
      this.fetcher.fetch(
        provider.provider,
        apiKey,
        provider.auth_type,
        endpointOverride,
        fetchOptions,
      );

    const buildModelsDevModels = () => {
      const models = buildModelsDevFallback(this.modelsDevSync, provider.provider, {
        idPrefix: modelsDevModelIdPrefix(provider.provider),
      });
      // The free OpenCode key reaches only the models without a price.
      if (lowerProvider === 'opencode' && apiKey === OPENCODE_FREE_KEY) {
        return models.filter((m) => m.inputPricePerToken === 0 && m.outputPricePerToken === 0);
      }
      // Google serves Claude and the other partners to access tokens only.
      if (lowerProvider === 'vertex' && !isServiceAccountKey(apiKey)) {
        return models.filter((m) => vertexEndpointKey(m.id) === 'vertex');
      }
      if (lowerProvider !== 'opencode-go') return models;
      // OpenCode Go is a subscription: its quota cost is recorded per request
      // from the OpenCode catalog, so the picker does not show token prices.
      return models.map((model) => ({
        ...model,
        inputPricePerToken: 0,
        outputPricePerToken: 0,
      }));
    };

    // Subscription providers without a token use curated fallback. Anthropic
    // subscription discovery is also static so connecting Claude Code does
    // not spend live /models or /messages calls before the first real request.
    if (useCuratedSubscriptionModels) {
      raw = buildSubscriptionFallbackModels(provider.provider);
      if (raw.length > 0) {
        this.logger.log(
          `Subscription provider ${provider.provider} — using ${raw.length} curated models`,
        );
      }
    } else {
      raw = await fetchProviderModels();

      // Register confirmed model IDs from native API for future fallback filtering
      if (raw.length > 0 && this.modelRegistry) {
        this.modelRegistry.registerModels(provider.provider, raw);
      }

      // Subscription providers whose `/models` endpoint either does not
      // exist (CodeAssist) or returns more than the subscription tier
      // actually grants must use the curated `knownModels` list — otherwise
      // the routing UI offers models that 404 at chat time.
      if (raw.length === 0 && provider.auth_type === 'subscription') {
        raw = buildSubscriptionFallbackModels(provider.provider);
        if (raw.length > 0) {
          this.logger.log(
            `Subscription provider ${provider.provider} — using ${raw.length} curated models`,
          );
        }
      }

      // External catalogs may enrich provider-discovered models, but they must
      // never determine which models a subscription can access.
      if (raw.length === 0 && provider.auth_type !== 'subscription') {
        raw = buildModelsDevModels();
        if (raw.length > 0) {
          this.logger.log(
            `Native API returned 0 models for ${provider.provider} — using ${raw.length} models from models.dev`,
          );
        }
      }
      // If models.dev also had nothing, fall back to OpenRouter filtered by confirmed models.
      // Qwen is excluded because OpenRouter/pricing ids can diverge from DashScope ids.
      if (
        raw.length === 0 &&
        provider.auth_type !== 'subscription' &&
        !isQwenProvider(provider.provider)
      ) {
        const confirmed = this.modelRegistry?.getConfirmedModels(provider.provider) ?? null;
        raw = buildFallbackModels(this.pricingSync, provider.provider, confirmed);
        if (raw.length > 0) {
          this.logger.log(
            `No models.dev data for ${provider.provider} — using ${raw.length} models from OpenRouter`,
          );
        }
      }
    }

    // For subscription providers, supplement live discovery with the explicit
    // curated list so users can always select known supported models.
    if (provider.auth_type === 'subscription') {
      raw = supplementWithKnownModels(raw, provider.provider);
    }

    // Preserve the full AuthType union (api_key / subscription / local) —
    // narrowing to the two legacy values would drop the 'local' tag that the
    // frontend uses to render the house badge and the Local tab.
    const authType: AuthType = provider.auth_type;
    const enriched = raw.map((model) => ({
      ...this.enrichModel(model, provider.provider),
      authType,
    }));
    const reconciled =
      provider.auth_type === 'subscription'
        ? enriched.map((model) => {
            const current = reconcileCachedSubscriptionContextWindow(model, provider.provider);
            return current === model ? model : this.computeScore(current);
          })
        : enriched;

    // Drop models that Thinker cannot serve: no text in (video analysis), or
    // neither text nor decisions out (video, image, speech generation).
    // Decision models are served by /v1/systemone and /v1/decisions; the
    // embedding, rerank and transcription models that got this far have a
    // route too (`filterNonChatModels`). Modalities are the ones enrichment resolved from the
    // provider's own /models response, models.dev, or the curated list; a
    // model no source describes is kept. Tool support is deliberately NOT a
    // criterion: routes are user-chosen, and a tool-less chat model (Groq's
    // allam-2-7b, #2963) still serves requests that send no tools.
    const filtered = reconciled.filter(
      (model) =>
        serviceOutputOf(model) !== null ||
        (carriesText(model.inputModalities) &&
          (carriesText(model.outputModalities) || supportsDecisionModality(model))),
    );

    const previousCachedCount = Array.isArray(provider.cached_models)
      ? provider.cached_models.length
      : 0;

    if (filtered.length === 0 && previousCachedCount > 0) {
      this.logger.warn(
        `Discovery returned 0 models for ${provider.provider} (tenant ${provider.tenant_id}); kept ${previousCachedCount} cached models`,
      );
      return provider.cached_models ?? [];
    }

    const changes = modelChangeAlerts(provider, provider.cached_models, filtered);
    const diff = diffModelIds(provider.cached_models, filtered);
    provider.cached_models = filtered;
    provider.models_fetched_at = new Date().toISOString();
    await this.providerRepo.save(provider);
    for (const alert of changes) emitAlert(alert);
    await this.invalidateProviderAccess(provider);
    notifyModelCatalogChange({
      connection: {
        id: provider.id,
        tenant_id: provider.tenant_id,
        provider: provider.provider,
        auth_type: provider.auth_type,
        label: provider.label ?? null,
      },
      ...diff,
    });

    this.logger.log(
      `Discovered ${filtered.length} models for provider ${provider.provider} (tenant ${provider.tenant_id})`,
    );
    return filtered;
  }

  async discoverAllForAgent(tenantId: string, options: DiscoverModelsOptions = {}): Promise<void> {
    if (options.forceRefresh) {
      await this.refreshModelsDevCache();
    }
    const discoveryOptions = options.forceRefresh
      ? { ...options, skipModelsDevRefresh: true }
      : options;
    const providers = await this.providerRepo.find({
      where: { tenant_id: tenantId, is_active: true },
    });
    const customSeen = new Set<string>();
    await Promise.all(
      providers.map((p) => {
        if (p.provider.startsWith('custom:')) {
          // One server may have several keys; it is read once.
          if (customSeen.has(p.provider)) return undefined;
          customSeen.add(p.provider);
          this.liveContext?.expire(p.provider);
          // Not `byUser`: this refreshes every account, not this server.
          return this.localRefresh?.refresh(p, { byUser: false }).catch((err) => {
            this.logger.warn(`Local server refresh failed for ${p.provider}: ${err}`);
          });
        }
        return this.discoverModels(p, discoveryOptions).catch((err) => {
          this.logger.warn(`Discovery failed for ${p.provider}: ${err}`);
          alertDiscoveryFailure(p, err);
        });
      }),
    );
  }

  private async refreshModelsDevCache(): Promise<void> {
    if (!this.modelsDevSync) return;
    try {
      const total = await this.modelsDevSync.refreshCache();
      if (total > 0) {
        await this.pricingCache?.reload();
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.warn(`models.dev refresh failed during manual model discovery: ${message}`);
    }
  }

  async refreshProvider(
    tenantId: string,
    providerId: string,
    authType?: AuthType,
  ): Promise<{
    ok: boolean;
    model_count: number;
    last_fetched_at: string | null;
    error: string | null;
  }> {
    const where: { tenant_id: string; provider: string; is_active: true; auth_type?: AuthType } = {
      tenant_id: tenantId,
      provider: providerId,
      is_active: true,
    };
    if (authType) where.auth_type = authType;
    // A tenant can connect multiple keys for the same provider/auth type. The
    // picker reads whichever rows are enabled for the agent, so refresh all of
    // them instead of leaving an arbitrary `findOne` row's siblings stale.
    const providers = await this.providerRepo.find({ where });
    if (providers.length === 0) {
      return { ok: false, model_count: 0, last_fetched_at: null, error: 'Provider not found' };
    }

    if (providers[0].provider.startsWith('custom:')) {
      this.liveContext?.expire(providers[0].provider);
      const refreshed = await this.localRefresh?.refresh(providers[0], { byUser: true });
      if (refreshed) return refreshed;
      // A custom provider's models live on its custom_providers row, entered by
      // hand. The connection row's discovery cache is never filled, so report
      // the real list rather than a 0 that reads like a wiped catalog.
      const custom = await this.customProviderRepo.findOne({
        where: { id: providers[0].provider.slice('custom:'.length), tenant_id: tenantId },
      });
      const modelCount = Array.isArray(custom?.models) ? custom.models.length : 0;
      const previousFetchedAt = providers
        .map((provider) => provider.models_fetched_at)
        .filter((value): value is string => value !== null)
        .sort()
        .pop();
      return {
        ok: false,
        model_count: modelCount,
        last_fetched_at: previousFetchedAt ?? null,
        error: 'Custom providers are managed manually — edit the provider to update its model list',
      };
    }

    await this.refreshModelsDevCache();
    const results = await Promise.all(
      providers.map(async (provider) => {
        const previousCount = Array.isArray(provider.cached_models)
          ? provider.cached_models.length
          : 0;
        const previousFetchedAt = provider.models_fetched_at;
        try {
          const models = await this.discoverModels(provider, {
            forceRefresh: true,
            skipModelsDevRefresh: true,
          });
          return {
            ok: models.length > 0,
            modelCount: models.length,
            lastFetchedAt: provider.models_fetched_at,
            error: models.length === 0 ? 'Provider returned no models' : null,
          };
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          this.logger.warn(
            `Per-provider refresh failed for ${provider.provider} (tenant ${tenantId}): ${message}`,
          );
          alertDiscoveryFailure(provider, err);
          return {
            ok: false,
            modelCount: previousCount,
            lastFetchedAt: previousFetchedAt,
            error: message,
          };
        }
      }),
    );

    const failed = results.find((result) => !result.ok);
    const lastFetchedAt = results
      .map((result) => result.lastFetchedAt)
      .filter((value): value is string => value !== null)
      .sort()
      .pop();
    return {
      ok: failed === undefined,
      model_count: Math.max(...results.map((result) => result.modelCount)),
      last_fetched_at: lastFetchedAt ?? null,
      error: failed?.error ?? null,
    };
  }

  /**
   * Cached view of an agent's discovered models (2-minute TTL). Returns the
   * cached list when warm, otherwise runs the full DB-backed assembly and
   * caches the result. Invalidated on any provider mutation (see invalidate()).
   */
  /**
   * The agent's catalog snapshot (one per `/v1/models` or proxied request).
   * llama.cpp windows are lowered to the server's live `n_ctx` here, so the
   * listing, `auto`/virtual windows and context-window fit all see it.
   */
  async getModelsForAgent(tenantId: string, agentId?: string): Promise<DiscoveredModel[]> {
    const models = await this.getRegisteredModelsForAgent(tenantId, agentId);
    return this.liveContext ? this.liveContext.apply(models) : models;
  }

  private async getRegisteredModelsForAgent(
    tenantId: string,
    agentId?: string,
  ): Promise<DiscoveredModel[]> {
    if (!agentId) return this.fetchModelsForAgent(tenantId);

    const cached = this.modelsCache.get(agentId);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.data;
    }
    if (cached) this.modelsCache.delete(agentId);

    const models = await this.fetchModelsForAgent(tenantId, agentId);
    const now = Date.now();
    // Sweep expired entries on populate so the cache can't grow unbounded as
    // agents come and go (entries are otherwise only dropped on miss/invalidate).
    for (const [key, entry] of this.modelsCache) {
      if (entry.expiresAt <= now) this.modelsCache.delete(key);
    }
    this.modelsCache.set(agentId, {
      tenantId,
      data: models,
      expiresAt: now + MODELS_CACHE_TTL_MS,
    });
    return models;
  }

  /**
   * Drop the cached model list for an agent. Called whenever the agent's
   * provider set or cached_models change so callers never see a stale list.
   */
  invalidate(agentId: string): void {
    this.modelsCache.delete(agentId);
  }

  /**
   * Drop the cached model list of every agent in a tenant. Custom providers
   * are tenant-global, so their alias, name or model-list edits change what
   * every agent publishes at once (bridged from RoutingCacheService).
   */
  invalidateTenant(tenantId: string): void {
    for (const [agentId, entry] of this.modelsCache) {
      if (entry.tenantId === tenantId) this.modelsCache.delete(agentId);
    }
  }

  /** Register a callback for a refresh that changed a local server's models. */
  onLocalServerChanged(listener: (tenantId: string) => void): void {
    this.localRefresh?.onChanged(listener);
  }

  private async invalidateProviderAccess(provider: TenantProvider): Promise<void> {
    if (provider.agent_id) this.invalidate(provider.agent_id);
    if (!this.enabledProviderRepo) return;

    const rows = await this.enabledProviderRepo.find({
      where: { tenant_provider_id: provider.id },
    });
    for (const row of rows) {
      this.invalidate(row.agent_id);
    }
  }

  private async fetchModelsForAgent(
    tenantId: string,
    agentId?: string,
  ): Promise<DiscoveredModel[]> {
    const allProviders = await this.providerRepo.find({
      where: { tenant_id: tenantId, is_active: true },
    });
    const providers = await this.filterProvidersForAgent(allProviders, agentId);

    const models: DiscoveredModel[] = [];
    const seen = new Map<string, number>();

    // Priority order, so each model's account list starts with the primary key.
    const byPriority = [...providers].sort((a, b) => (a.priority ?? 0) - (b.priority ?? 0));
    for (const p of byPriority) {
      if (p.provider.startsWith('custom:')) continue;
      const rawCached = p.cached_models;
      if (!Array.isArray(rawCached)) continue;
      const providerAuthType: AuthType = p.auth_type;
      const providerId = p.provider.toLowerCase();
      const filterKey = nonChatFilterKey(providerId, providerAuthType);
      const cached = filterNonChatModels(rawCached, filterKey);
      for (const cachedModel of cached) {
        const reconciled =
          providerAuthType === 'subscription'
            ? reconcileCachedSubscriptionContextWindow(cachedModel, p.provider)
            : cachedModel;
        const m = withRetirement(reconciled, providerId, providerAuthType);
        if (!m) continue;
        const effectiveAuthType = m.authType ?? providerAuthType;
        // Deduplicate by the routable tuple, not just model ID. Multiple
        // providers can expose the same native model name, and the picker must
        // keep each provider-specific route selectable.
        const dedupeKey = `${providerId}::${effectiveAuthType}::${m.id}`;
        const existing = seen.get(dedupeKey);
        if (existing === undefined) {
          seen.set(dedupeKey, models.length);
          models.push({
            ...m,
            provider: p.provider,
            authType: effectiveAuthType,
            keyLabels: [p.label],
          });
        } else {
          const labels = models[existing]!.keyLabels;
          if (labels && !labels.includes(p.label)) labels.push(p.label);
        }
      }
    }

    // Build auth_type lookup for custom providers from their tenant_providers rows
    const customAuthTypes = new Map<string, AuthType>();
    for (const p of providers) {
      if (p.provider.startsWith('custom:')) {
        customAuthTypes.set(p.provider, p.auth_type);
      }
    }

    // With an agent context, only custom providers attached through their
    // backing tenant_provider row are visible. Tenant-wide lookups keep all custom
    // providers for global provider pages and background refreshes.
    const customProviders: CustomProvider[] = await this.customProviderRepo.find({
      where: { tenant_id: tenantId },
    });
    for (const cp of customProviders) {
      if (!Array.isArray(cp.models)) continue;
      const cpKey = customProviderKey(cp.id);
      // A single-model llama.cpp server reports its runtime context on
      // /props; router mode (several models) has no single n_ctx.
      this.liveContext?.setTarget(
        cpKey,
        cp.local_type === 'llamacpp' && cp.local_config && cp.models.length === 1
          ? { rootUrl: localServerRootUrl(cp.local_config) }
          : null,
      );
      if (agentId && !customAuthTypes.has(cpKey)) continue;
      for (const m of cp.models) {
        const modelKey = customModelKey(cp.id, m.model_name);
        if (seen.has(modelKey)) continue;
        seen.set(modelKey, models.length);
        const inputPerToken =
          m.input_price_per_million_tokens != null
            ? m.input_price_per_million_tokens / 1_000_000
            : null;
        const outputPerToken =
          m.output_price_per_million_tokens != null
            ? m.output_price_per_million_tokens / 1_000_000
            : null;
        models.push({
          id: modelKey,
          displayName: m.model_name,
          provider: cpKey,
          authType: customAuthTypes.get(cpKey) ?? 'api_key',
          ...contextWindowFields(m.context_window),
          inputPricePerToken: inputPerToken,
          outputPricePerToken: outputPerToken,
          capabilityReasoning: m.capabilities?.includes('reasoning') === true,
          capabilityCode: false,
          ...(cp.local_type ? { runtimeFacts: localRuntimeFacts(cp.local_type, m) } : {}),
          // Local servers report tools/vision at probe time.
          ...(m.capabilities?.includes('tools')
            ? { capabilities: ['text', 'tools'] as const }
            : {}),
          ...(m.capabilities?.includes('vision')
            ? { inputModalities: ['text', 'image'] as const }
            : {}),
          ...(m.output_modalities ? { outputModalities: m.output_modalities } : {}),
          qualityScore: 2,
          providerName: cp.name,
          ...(cp.alias ? { providerAlias: cp.alias } : {}),
        });
      }
    }

    return models;
  }

  private async filterProvidersForAgent(
    providers: TenantProvider[],
    agentId?: string,
  ): Promise<TenantProvider[]> {
    if (!agentId || !this.enabledProviderRepo) return providers;
    const [rows, granted] = await Promise.all([
      this.enabledProviderRepo.find({ where: { agent_id: agentId } }),
      // Connections a linked global virtual model's chain uses (ADR 0019).
      linkedGlobalRoutes(this.enabledProviderRepo.manager, agentId),
    ]);
    if (rows.length === 0 && granted.length === 0) return [];
    const enabledIds = new Set(rows.map((r) => r.tenant_provider_id));
    return providers.filter((p) => enabledIds.has(p.id) || routesUseProvider(granted, p));
  }

  async getModelForAgent(
    tenantId: string,
    modelName: string,
    agentId?: string,
  ): Promise<DiscoveredModel | undefined> {
    const all = await this.getModelsForAgent(tenantId, agentId);
    const matches = all.filter((m) => m.id === modelName);
    // Provider-less lookups are legacy fallbacks. Once multiple providers can
    // expose the same model ID, only a single matching route is safe to infer.
    return matches.length === 1 ? matches[0] : undefined;
  }

  /**
   * Modality authority: the provider's own /models response, then models.dev,
   * then the curated list. Capability lists are positive facts and merge from
   * every source.
   */
  private enrichModel(model: DiscoveredModel, providerId: string): DiscoveredModel {
    const service = serviceOutputOf(model);
    if (service) {
      // Only embeddings are billed per token, the unit the catalogs price in.
      return service === 'embeddings'
        ? asServiceModel(this.enrichFromCatalogs(model, providerId), service)
        : model;
    }
    const known = lookupKnownModalities(providerId, model.id);
    if (!known) return this.enrichFromCatalogs(model, providerId);
    const enriched = this.enrichFromCatalogs(
      { ...model, capabilities: mergeModelCapabilities(model.capabilities, known.capabilities) },
      providerId,
    );
    return {
      ...enriched,
      inputModalities: enriched.inputModalities ?? known.input,
      outputModalities: enriched.outputModalities ?? known.output,
    };
  }

  private enrichFromCatalogs(model: DiscoveredModel, providerId: string): DiscoveredModel {
    // Skip pricing enrichment when both prices are already set (price=0 for free/subscription)
    // but still apply capability flags from models.dev for better scoring
    if (
      model.inputPricePerToken !== null &&
      model.inputPricePerToken >= 0 &&
      model.outputPricePerToken !== null &&
      model.outputPricePerToken >= 0
    ) {
      return this.computeScore(this.applyCapabilities(model, providerId));
    }

    // Priority 1: hardcoded known prices — hand-curated, per-provider intent.
    // These have to win over models.dev / OpenRouter because the same model id
    // (e.g. `qwen/qwen3-32b`) can exist on multiple inference providers at
    // different prices, and a connection's pricing must reflect THAT
    // connection's provider, not the cheapest place the model id happens to
    // appear in upstream catalogs. For models we don't curate (the vast
    // majority), this is a no-op and we fall through to models.dev / OR.
    //
    // Even when known-prices wins on pricing we still consult models.dev for
    // capability flags (reasoning / tool-call) — those drive tier auto-
    // assignment quality scoring and shouldn't be lost just because we
    // overrode the price. Mirrors the price-already-set branch above.
    const { metadata, entry: metadataEntry } = resolveMetadataEntry(
      providerId,
      model.id,
      (lookupProvider, lookupModel) =>
        this.modelsDevSync?.lookupModel(lookupProvider, lookupModel) ?? null,
    );
    const metadataProvider = metadata.provider ?? providerId;
    const metadataModel = metadata.model;
    const isBedrock = providerId.toLowerCase() === 'bedrock';
    const modelWithMetadataName =
      metadataEntry?.name && metadataEntry.name !== model.id
        ? { ...model, displayName: metadataEntry.name }
        : model;
    const pricingProvider = isBedrock ? providerId : metadataProvider;
    const pricingModel = isBedrock ? model.id : metadataModel;
    const known =
      lookupKnownPrice(pricingModel, providerId) ?? lookupKnownPrice(model.id, providerId);
    if (known) {
      return this.computeScore(
        this.applyCapabilities(
          {
            ...modelWithMetadataName,
            inputPricePerToken: known.input,
            outputPricePerToken: known.output,
            ...(known.cacheRead !== undefined ? { cacheReadPricePerToken: known.cacheRead } : {}),
          },
          providerId,
        ),
      );
    }

    // Priority 2: models.dev — uses native provider IDs. Bedrock pricing must
    // come from a Bedrock/AWS entry keyed by the AWS model ID; underlying
    // vendor metadata may still provide the display name/capabilities.
    if (this.modelsDevSync) {
      const mdEntry =
        pricingProvider === metadataProvider && pricingModel === metadataModel
          ? metadataEntry
          : this.modelsDevSync.lookupModel(pricingProvider, pricingModel);
      if (mdEntry && mdEntry.inputPricePerToken !== null) {
        const capabilityEntry = metadataEntry ?? mdEntry;
        return this.computeScore({
          ...modelWithMetadataName,
          inputPricePerToken: mdEntry.inputPricePerToken,
          outputPricePerToken: mdEntry.outputPricePerToken,
          ...catalogContextWindow(
            modelWithMetadataName,
            mdEntry.contextWindow ?? capabilityEntry.contextWindow,
          ),
          displayName: capabilityEntry.name || mdEntry.name || modelWithMetadataName.displayName,
          capabilityReasoning: capabilityEntry.reasoning ?? model.capabilityReasoning,
          capabilityCode: capabilityEntry.toolCall ?? model.capabilityCode,
          ...providerModalitiesFirst(model, capabilityEntry),
          capabilities: mergeModelCapabilities(
            model.capabilities,
            capabilityEntry.capabilities,
            modelSupportsStreaming(metadataProvider, metadataModel) ? ['stream'] : undefined,
          ),
        });
      }
    }

    // Priority 3: OpenRouter cache — broader coverage, needs prefix + variant matching
    let priced = modelWithMetadataName;
    if (this.pricingSync && !isBedrock) {
      const orPrefix = findOpenRouterPrefix(metadataProvider);
      const orPricing = orPrefix
        ? lookupWithVariants(this.pricingSync, orPrefix, metadataModel)
        : null;
      const pricing = orPricing ?? this.pricingSync.lookupPricing(model.id);
      if (pricing) {
        priced = {
          ...modelWithMetadataName,
          inputPricePerToken: pricing.input,
          outputPricePerToken: pricing.output,
          ...catalogContextWindow(modelWithMetadataName, pricing.contextWindow),
          displayName: pricing.displayName || modelWithMetadataName.displayName,
        };
      }
    }

    // Capabilities are independent of which catalog priced the model: a miss on
    // every pricing source still leaves modalities and capability flags to
    // apply. Providers whose own /models endpoint publishes no modality data
    // (Kilo, Pioneer, Cline Pass, Xiaomi) reach models.dev only here.
    return this.computeScore(this.applyCapabilities(priced, providerId));
  }

  /** Merge capability flags from models.dev without touching pricing or display name. */
  private applyCapabilities(model: DiscoveredModel, providerId: string): DiscoveredModel {
    if (!this.modelsDevSync) return model;
    const { metadata, entry: mdEntry } = resolveMetadataEntry(
      providerId,
      model.id,
      (lookupProvider, lookupModel) =>
        this.modelsDevSync!.lookupModelCapabilities(lookupProvider, lookupModel),
    );
    const metadataProvider = metadata.provider ?? providerId;
    if (!mdEntry) return model;
    return {
      ...model,
      capabilityReasoning: mdEntry.reasoning ?? model.capabilityReasoning,
      capabilityCode: mdEntry.toolCall ?? model.capabilityCode,
      ...providerModalitiesFirst(model, mdEntry),
      capabilities: mergeModelCapabilities(
        model.capabilities,
        mdEntry.capabilities,
        modelSupportsStreaming(metadataProvider, metadata.model) ? ['stream'] : undefined,
      ),
    };
  }

  private computeScore(model: DiscoveredModel): DiscoveredModel {
    const score = computeQualityScore({
      model_name: model.id,
      input_price_per_token: model.inputPricePerToken,
      output_price_per_token: model.outputPricePerToken,
      capability_reasoning: model.capabilityReasoning,
      capability_code: model.capabilityCode,
      context_window: model.contextWindow,
    });
    return { ...model, qualityScore: score };
  }
}

/**
 * A catalog (models.dev, OpenRouter) window replaces the provider's, and a
 * real value clears the `default` stand-in mark.
 */
function catalogContextWindow(
  model: DiscoveredModel,
  catalogWindow: number | null | undefined,
): Pick<DiscoveredModel, 'contextWindow' | 'contextWindowSource'> {
  if (typeof catalogWindow !== 'number' || !Number.isFinite(catalogWindow) || catalogWindow <= 0) {
    return { contextWindow: model.contextWindow, contextWindowSource: model.contextWindowSource };
  }
  return {
    contextWindow: catalogWindow,
    contextWindowSource:
      model.contextWindowSource === 'default' ? undefined : model.contextWindowSource,
  };
}

/** Unknown modalities (no list) count as text so the model is kept. */
function carriesText(modalities: readonly ModelModality[] | undefined): boolean {
  return !modalities || modalities.includes('text');
}

/** Modalities the provider stated win; models.dev only fills the gaps. */
function providerModalitiesFirst(
  model: DiscoveredModel,
  entry: Pick<ModelsDevModelEntry, 'inputModalities' | 'outputModalities'>,
): Pick<DiscoveredModel, 'inputModalities' | 'outputModalities'> {
  const inputModalities = model.inputModalities ?? entry.inputModalities;
  const outputModalities = model.outputModalities ?? entry.outputModalities;
  return {
    ...(inputModalities ? { inputModalities } : {}),
    ...(outputModalities ? { outputModalities } : {}),
  };
}

/** catalog.sync_failed (instance event) for a failed model discovery, at most hourly per provider. */
function alertDiscoveryFailure(
  provider: { provider: string; tenant_id: string; label?: string | null },
  err: unknown,
): void {
  const message = err instanceof Error ? err.message : String(err);
  emitAlert({
    tenantId: null,
    level: 'warning',
    type: 'catalog.sync_failed',
    title: `Model discovery failed for ${provider.provider}`,
    message: message.slice(0, 1000),
    entityType: 'provider',
    entityId: provider.provider,
    entityName: provider.provider,
    metadata: { source: 'discovery', tenant_id: provider.tenant_id, label: provider.label ?? null },
    dedupeKey: `catalog.sync_failed:discovery:${provider.provider}`,
    dedupeWindowMs: 60 * 60_000,
  });
}
