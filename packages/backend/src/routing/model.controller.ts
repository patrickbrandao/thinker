import { Controller, Get, NotFoundException, Optional, Param, Post, Query } from '@nestjs/common';
import { TenantCtx, TenantContext } from '../common/decorators/tenant-context.decorator';
import { ResolveAgentService } from './routing-core/resolve-agent.service';
import { CustomProviderService } from './custom-provider/custom-provider.service';
import { ProviderParamSpecService } from './routing-core/provider-param-spec.service';
import { ModelDiscoveryService } from '../model-discovery/model-discovery.service';
import { OpencodeCatalogService } from '../model-discovery/opencode-catalog.service';
import { OllamaSyncService } from '../database/ollama-sync.service';
import { PricingSyncService } from '../database/pricing-sync.service';
import { ModelsDevSyncService } from '../database/models-dev-sync.service';
import { ModelPricingCacheService } from '../model-prices/model-pricing-cache.service';
import { RoutingCacheService } from './routing-core/routing-cache.service';
import { isCatalogSyncEnabled } from '../common/utils/catalog-sync';
import { resolveProviderMetadataIdentity } from 'thinker-shared';
import {
  inputModalitiesFromCapabilities,
  resolveModelCapabilityMetadata,
} from '../model-discovery/model-capabilities';
import {
  dropShadowedGatewayModels,
  publishedOpencodeGoIds,
} from '../model-discovery/published-gateway-models';
import {
  AgentNameParamDto,
  AgentProviderParamDto,
  RemoveProviderQueryDto,
} from './dto/routing.dto';
import { InstanceAdminOnly, MinRole } from '../common/decorators/roles.decorator';
import { assertCanUseLocalRunners } from '../common/utils/private-url-policy';
import { serviceOutputOf } from '../model-discovery/service-models';

function formatModelSlug(slug: string): string {
  return slug.replace(/[-_]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

function displayNameForModel(
  provider: string,
  modelId: string,
  displayName: string | null | undefined,
  metadataName: string | null | undefined,
): string | null {
  const trimmedDisplay = displayName?.trim();
  if (trimmedDisplay && trimmedDisplay !== modelId) return trimmedDisplay;

  const trimmedMetadata = metadataName?.trim();
  if (trimmedMetadata && trimmedMetadata !== modelId) return trimmedMetadata;

  const metadata = resolveProviderMetadataIdentity(provider, modelId);
  if (
    provider.toLowerCase() === 'bedrock' &&
    metadata.provider &&
    metadata.provider !== provider &&
    metadata.model !== modelId
  ) {
    return formatModelSlug(metadata.model);
  }

  return trimmedDisplay || null;
}

@MinRole('admin')
@Controller('api/v1/routing')
export class ModelController {
  constructor(
    private readonly discoveryService: ModelDiscoveryService,
    private readonly ollamaSync: OllamaSyncService,
    private readonly resolveAgentService: ResolveAgentService,
    private readonly customProviderService: CustomProviderService,
    private readonly pricingSync: PricingSyncService,
    private readonly providerParamSpecs: ProviderParamSpecService,
    private readonly modelsDevSync: ModelsDevSyncService,
    private readonly opencodeCatalog: OpencodeCatalogService,
    private readonly routingCache: RoutingCacheService,
    @Optional() private readonly pricingCache?: ModelPricingCacheService,
  ) {}

  @Get('pricing-health')
  pricingHealth() {
    return {
      model_count: this.pricingSync.getAll().size,
      last_fetched_at: this.pricingSync.getLastFetchedAt()?.toISOString() ?? null,
      sync_enabled: isCatalogSyncEnabled(),
    };
  }

  @InstanceAdminOnly()
  @Post('pricing/refresh')
  async refreshPricing() {
    // With THINKER_CATALOG_SYNC=false this reaches nothing and reports ok: false.
    const modelCount = await this.pricingSync.refreshCache();
    if (modelCount > 0) {
      await this.pricingCache?.reload();
    }
    return {
      ok: modelCount > 0,
      model_count: modelCount,
      last_fetched_at: this.pricingSync.getLastFetchedAt()?.toISOString() ?? null,
      sync_enabled: isCatalogSyncEnabled(),
    };
  }

  @Post(':agentName/refresh-models')
  async refreshModels(@TenantCtx() ctx: TenantContext, @Param() params: AgentNameParamDto) {
    const agent = await this.resolveAgentService.resolve(ctx.tenantId, params.agentName);
    await this.discoveryService.discoverAllForAgent(agent.tenant_id, { forceRefresh: true });
    // Discovery bypasses ProviderService, so clear its caches explicitly.
    this.routingCache.invalidateAgent(agent.id);
    this.routingCache.invalidateTenant(agent.tenant_id);
    return { ok: true };
  }

  @Post(':agentName/providers/:provider/refresh-models')
  async refreshProviderModels(
    @TenantCtx() ctx: TenantContext,
    @Param() params: AgentProviderParamDto,
    @Query() query: RemoveProviderQueryDto,
  ) {
    const agent = await this.resolveAgentService.resolve(ctx.tenantId, params.agentName);
    const result = await this.discoveryService.refreshProvider(
      agent.tenant_id,
      params.provider,
      query.authType,
    );
    this.routingCache.invalidateAgent(agent.id);
    this.routingCache.invalidateTenant(agent.tenant_id);
    return result;
  }

  @Post('ollama/sync')
  async syncOllama(@TenantCtx() ctx: TenantContext) {
    assertCanUseLocalRunners(ctx);
    return this.ollamaSync.sync(ctx.tenantId);
  }

  @Get(':agentName/available-models')
  async getAvailableModels(@TenantCtx() ctx: TenantContext, @Param() params: AgentNameParamDto) {
    // allowPlayground: true — the Playground frontend reads available models for the
    // reserved Playground agent; all other model.controller endpoints remain blocked.
    const agent = await this.resolveAgentService.resolve(ctx.tenantId, params.agentName, {
      allowPlayground: true,
    });
    return this.availableModels(agent.tenant_id, agent.id);
  }

  /**
   * Every model of the organization's connections, whatever each harness has
   * enabled: what a global virtual model's chain can use (ADR 0019).
   */
  @Get('available-models')
  async getTenantAvailableModels(@TenantCtx() ctx: TenantContext) {
    if (!ctx.tenantId) throw new NotFoundException('Tenant not found');
    return this.availableModels(ctx.tenantId);
  }

  private async availableModels(tenantId: string, agentId?: string) {
    const models = await this.discoveryService.getModelsForAgent(tenantId, agentId);
    // Resolved after the rows are built: whether two OpenCode Go ids are the
    // same model is a question about the names the picker prints, not the ids.
    const publishedGatewayIds = await publishedOpencodeGoIds(
      models,
      { list: () => this.opencodeCatalog.list('opencode-go') },
      this.modelsDevSync,
    );

    // Build display name map for custom providers (tenant-global)
    const customProviders = await this.customProviderService.list(tenantId);
    const cpNameMap = new Map<string, string>();
    for (const cp of customProviders) {
      cpNameMap.set(CustomProviderService.providerKey(cp.id), cp.name);
    }

    const rows = await Promise.all(
      models.map(async (m) => {
        const isCustom = CustomProviderService.isCustom(m.provider);
        const authType = m.authType ?? 'api_key';
        const {
          capabilities: modelCapabilities,
          inputModalities: knownInputModalities,
          outputModalities,
          modelsDevEntry,
        } = await resolveModelCapabilityMetadata(m, this.providerParamSpecs, this.modelsDevSync);
        const inputModalities =
          knownInputModalities ?? inputModalitiesFromCapabilities(modelCapabilities);
        return {
          model_name: m.id,
          provider: m.provider,
          auth_type: authType,
          ...(m.keyLabels ? { key_labels: m.keyLabels } : {}),
          input_price_per_token: m.inputPricePerToken,
          output_price_per_token: m.outputPricePerToken,
          context_window: m.contextWindow,
          capability_reasoning: m.capabilityReasoning,
          capability_code: m.capabilityCode,
          ...(modelCapabilities ? { capabilities: modelCapabilities } : {}),
          input_modalities: inputModalities,
          output_modalities:
            outputModalities &&
            (outputModalities.includes('decisions') || serviceOutputOf({ outputModalities }))
              ? outputModalities
              : ['text'],
          quality_score: m.qualityScore,
          ...(m.retiresAt ? { retires_at: m.retiresAt } : {}),
          display_name: isCustom
            ? CustomProviderService.rawModelName(m.id)
            : displayNameForModel(m.provider, m.id, m.displayName, modelsDevEntry?.name),
          ...(isCustom && {
            provider_display_name: cpNameMap.get(m.provider) ?? m.provider,
          }),
        };
      }),
    );

    return dropShadowedGatewayModels(rows, publishedGatewayIds);
  }
}
