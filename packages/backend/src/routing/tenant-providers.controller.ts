import { Audit } from '../alerts/audit.decorator';
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Header,
  Inject,
  Logger,
  NotFoundException,
  Param,
  Patch,
  Post,
  Optional,
  Query,
} from '@nestjs/common';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import type { Cache } from 'cache-manager';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { TenantCtx, TenantContext } from '../common/decorators/tenant-context.decorator';
import { TenantProvider } from '../entities/tenant-provider.entity';
import { ModelPricingCacheService } from '../model-prices/model-pricing-cache.service';
import { CustomProviderService } from './custom-provider/custom-provider.service';
import { ProviderService } from './routing-core/provider.service';
import { RoutingCacheService } from './routing-core/routing-cache.service';
import { ModelDiscoveryService } from '../model-discovery/model-discovery.service';
import {
  ProviderKeyParamDto,
  ProviderParamDto,
  RemoveProviderQueryDto,
  RenameProviderKeyDto,
  SetStreamWarmupDto,
  SetStreamIdleDto,
  SetUpstreamRetryDto,
  SetStreamLoopGuardDto,
  SetBaseUrlDto,
  SetUrlOverridesDto,
  SetAdminKeyDto,
} from './dto/routing.dto';
import { adminKeyDisplay } from './admin-key';
import { QuotaPollerService } from '../quota/poll/quota-poller.service';
import {
  canRedirectStoredCredential,
  checkUrlOverrides,
  connectionUrls,
  connectionUrlViews,
  effectiveUrlOverrides,
  emitUrlsChangedAlert,
  legacyBaseUrlOverrides,
  parseUrlOverridesInput,
  sameUrlOrigin,
  urlSlotViews,
} from './provider-urls/provider-urls';
import { MinRole } from '../common/decorators/roles.decorator';
import { OrganizationsService } from '../organizations/organizations.service';
import { providerKeyDisplay } from '../common/utils/provider-key-mask';
import { canUsePrivateDestinations } from '../common/utils/private-url-policy';
import { checkAccountBaseUrl, baseUrlFields } from './account-base-url-check';
import { defaultAccountBaseUrl, supportsAccountBaseUrl } from './account-base-url';
import { buildProviderModels } from './provider-models';

/**
 * Tenant-level provider management endpoints.
 * Returns all providers for the tenant (not scoped to a specific agent).
 *
 * CONFIG ONLY. This endpoint must stay cheap: it reads `tenant_providers`
 * (small) plus the in-memory pricing cache, and never touches `agent_messages`.
 * Usage stats (consumption_*, last_used_at, sparkline_7d) moved to
 * `GET /api/v1/providers/usage` (ProviderUsageController) so a config read no
 * longer triggers two multi-second scans over the 8GB messages table. The
 * frontend fetches the two halves independently and merges by
 * (provider, auth_type).
 *
 * The mutations below (disconnect, rename, refresh) are the tenant-level
 * twins of the `/routing/:agentName/providers/*` routes. Connections belong to
 * the tenant, so managing one must not require a harness to exist.
 */
@MinRole('admin')
@Controller('api/v1/providers')
export class TenantProvidersController {
  private readonly logger = new Logger(TenantProvidersController.name);

  constructor(
    @InjectRepository(TenantProvider)
    private readonly providerRepo: Repository<TenantProvider>,
    private readonly pricingCache: ModelPricingCacheService,
    private readonly customProviderService: CustomProviderService,
    private readonly providerService: ProviderService,
    private readonly discoveryService: ModelDiscoveryService,
    private readonly routingCache: RoutingCacheService,
    @Inject(CACHE_MANAGER) private readonly cacheManager: Cache,
    private readonly organizations: OrganizationsService,
    @Optional() private readonly quotaPoller?: QuotaPollerService,
  ) {}

  private requireTenant(ctx: TenantContext): string {
    if (!ctx.tenantId) throw new NotFoundException('Provider not found');
    return ctx.tenantId;
  }

  /** Drop every routing cache that can hold a now-stale view of the tenant's providers. */
  private async invalidateTenantRouting(tenantId: string): Promise<void> {
    for (const agentId of await this.providerService.listOwnedAgentIds(tenantId)) {
      this.routingCache.invalidateAgent(agentId);
    }
    this.routingCache.invalidateTenant(tenantId);
  }

  /**
   * Every model the workspace's connections offer (Providers → Models), with
   * the accounts serving each one. Active connections only, unless
   * `include_inactive=true`.
   */
  @Get('models')
  async listModels(
    @TenantCtx() ctx: TenantContext,
    @Query('include_inactive') includeInactive?: string,
  ) {
    const tenantId = this.requireTenant(ctx);
    const [rows, customProviders] = await Promise.all([
      this.providerRepo.find({ where: { tenant_id: tenantId } }),
      this.customProviderService.list(tenantId),
    ]);
    return {
      models: buildProviderModels(rows, customProviders, includeInactive === 'true'),
    };
  }

  /**
   * The editable URLs of an account that does not exist yet (ADR 0012): one
   * entry per slot, with the default it would use (region and plan included).
   */
  @Get('url-slots')
  urlSlots(
    @Query('provider') provider: string,
    @Query('auth_type') authType?: string,
    @Query('region') region?: string,
  ) {
    if (!provider) throw new BadRequestException('provider is required');
    return { slots: urlSlotViews(provider, authType || 'api_key', region || null) };
  }

  /**
   * Change a connection's editable URLs: `{ overrides: { slot: url | null } }`,
   * null back to the default. Unknown slots are a 400; a subscription needs
   * the organization owner or an instance admin. Emits `provider.urls_changed`
   * and discovers the models again.
   */
  @Audit({
    entity: 'connection',
    action: 'updated',
    lookup: { table: 'tenant_providers', nameColumn: 'label' },
  })
  @Patch('connections/:id/urls')
  async setUrls(
    @TenantCtx() ctx: TenantContext,
    @Param('id') id: string,
    @Body() body: SetUrlOverridesDto,
  ) {
    const tenantId = this.requireTenant(ctx);
    const row = await this.providerRepo.findOne({ where: { id, tenant_id: tenantId } });
    if (!row) throw new NotFoundException('Provider connection not found');
    const conn = connectionUrls(row);
    const { overrides, changed, allowPrivate, slotPrivate } = await checkUrlOverrides(
      conn,
      effectiveUrlOverrides(conn),
      parseUrlOverridesInput(body.overrides) ?? {},
      ctx,
      {
        hasStoredCredential: Boolean(row.api_key_encrypted),
        currentAllowPrivate: row.allow_private_destination,
        currentSlotPrivate: row.url_overrides_private,
      },
    );
    if (changed.length === 0) return { id: row.id, urls: connectionUrlViews(conn) };
    const updated = await this.providerService.setUrlOverrides(
      tenantId,
      id,
      overrides,
      allowPrivate,
      slotPrivate,
    );
    emitUrlsChangedAlert({ tenantId, userId: ctx.userId, connection: updated, changed });
    await this.invalidateTenantRouting(tenantId);
    try {
      await this.discoveryService.discoverModels(updated);
    } catch {
      // Non-fatal: "Refresh models" retries.
    }
    return { id: updated.id, urls: connectionUrlViews(connectionUrls(updated)) };
  }

  /** Official base URL of a provider (and region), for the base URL field's placeholder. */
  @Get('default-base-url')
  defaultBaseUrl(
    @Query('provider') provider: string,
    @Query('auth_type') authType?: string,
    @Query('region') region?: string,
  ) {
    const supports = !!provider && supportsAccountBaseUrl(provider, authType || 'api_key');
    return {
      supports_base_url: supports,
      default_base_url: supports
        ? defaultAccountBaseUrl(provider, authType || 'api_key', region || null)
        : null,
    };
  }

  @Post('refresh-models')
  async refreshModels(@TenantCtx() ctx: TenantContext) {
    const tenantId = this.requireTenant(ctx);
    await this.discoveryService.discoverAllForAgent(tenantId, { forceRefresh: true });
    await this.invalidateTenantRouting(tenantId);
    return { ok: true };
  }

  @Audit({
    entity: 'connection',
    action: 'updated',
    idParam: 'label',
    nameParams: ['provider', 'label'],
  })
  @Patch(':provider/keys/:label')
  async renameProviderKey(
    @TenantCtx() ctx: TenantContext,
    @Param() params: ProviderKeyParamDto,
    @Body() body: RenameProviderKeyDto,
  ) {
    const tenantId = this.requireTenant(ctx);
    const updated = await this.providerService.renameKey(
      null,
      tenantId,
      params.provider,
      body.authType ?? 'api_key',
      params.label,
      body.newLabel,
    );
    await this.invalidateTenantRouting(tenantId);
    return {
      id: updated.id,
      provider: updated.provider,
      auth_type: updated.auth_type,
      label: updated.label,
      priority: updated.priority,
    };
  }

  /**
   * Set or clear an API-key connection's base URL. Same URL rules as custom
   * providers: SSRF validation with THINKER_PROVIDER_PRIVATE_URLS. Models are
   * discovered again against the new URL.
   */
  @Audit({
    entity: 'connection',
    action: 'updated',
    lookup: { table: 'tenant_providers', nameColumn: 'label' },
  })
  @Patch('connections/:id/base-url')
  async setBaseUrl(
    @TenantCtx() ctx: TenantContext,
    @Param('id') id: string,
    @Body() body: SetBaseUrlDto,
  ) {
    const tenantId = this.requireTenant(ctx);
    const baseUrl = await checkAccountBaseUrl(body.base_url, ctx);
    const before = await this.providerRepo.findOne({ where: { id, tenant_id: tenantId } });
    if (before?.api_key_encrypted && baseUrl && !canRedirectStoredCredential(ctx)) {
      const prevEffective =
        before.base_url ?? defaultAccountBaseUrl(before.provider, before.auth_type, before.region);
      if (!sameUrlOrigin(prevEffective, baseUrl)) {
        throw new ForbiddenException(
          'Only the organization owner or an instance admin can redirect the base URL of a connection with a stored key',
        );
      }
    }
    const updated = await this.providerService.setBaseUrl(
      tenantId,
      id,
      baseUrl,
      canUsePrivateDestinations(ctx),
    );
    if ((before?.base_url ?? null) !== (updated.base_url ?? null)) {
      emitUrlsChangedAlert({
        tenantId,
        userId: ctx.userId,
        connection: updated,
        changed: Object.keys(legacyBaseUrlOverrides(updated.provider, 'api_key', 'x')),
      });
    }
    await this.invalidateTenantRouting(tenantId);
    try {
      await this.discoveryService.discoverModels(updated);
    } catch {
      // Non-fatal: "Refresh models" retries.
    }
    return {
      id: updated.id,
      base_url: updated.base_url ?? null,
      default_base_url: defaultAccountBaseUrl(updated.provider, updated.auth_type, updated.region),
    };
  }

  /** Set or clear a connection's stream idle timeout override. */
  @Audit({
    entity: 'connection',
    action: 'updated',
    lookup: { table: 'tenant_providers', nameColumn: 'label' },
  })
  @Patch('connections/:id/stream-idle')
  async setStreamIdle(
    @TenantCtx() ctx: TenantContext,
    @Param('id') id: string,
    @Body() body: SetStreamIdleDto,
  ) {
    const tenantId = this.requireTenant(ctx);
    const updated = await this.providerService.setStreamIdleTimeout(
      tenantId,
      id,
      body.stream_idle_timeout_ms,
    );
    await this.invalidateTenantRouting(tenantId);
    return { id: updated.id, stream_idle_timeout_ms: updated.stream_idle_timeout_ms };
  }

  /** Turn a connection's degenerate stream guard on or off (#766). */
  @Audit({
    entity: 'connection',
    action: 'updated',
    lookup: { table: 'tenant_providers', nameColumn: 'label' },
  })
  @Patch('connections/:id/stream-loop-guard')
  async setStreamLoopGuard(
    @TenantCtx() ctx: TenantContext,
    @Param('id') id: string,
    @Body() body: SetStreamLoopGuardDto,
  ) {
    const tenantId = this.requireTenant(ctx);
    const updated = await this.providerService.setStreamLoopGuard(
      tenantId,
      id,
      body.stream_loop_guard,
    );
    await this.invalidateTenantRouting(tenantId);
    return { id: updated.id, stream_loop_guard: updated.stream_loop_guard };
  }

  /** Set or clear a connection's same-route retry mode override (#764). */
  @Audit({
    entity: 'connection',
    action: 'updated',
    lookup: { table: 'tenant_providers', nameColumn: 'label' },
  })
  @Patch('connections/:id/upstream-retry')
  async setUpstreamRetry(
    @TenantCtx() ctx: TenantContext,
    @Param('id') id: string,
    @Body() body: SetUpstreamRetryDto,
  ) {
    const tenantId = this.requireTenant(ctx);
    const updated = await this.providerService.setUpstreamRetryMode(
      tenantId,
      id,
      body.upstream_retry_mode ?? null,
    );
    await this.invalidateTenantRouting(tenantId);
    return { id: updated.id, upstream_retry_mode: updated.upstream_retry_mode };
  }

  /** Set or clear a connection's stream warm-up override (#244). */
  @Audit({
    entity: 'connection',
    action: 'updated',
    lookup: { table: 'tenant_providers', nameColumn: 'label' },
  })
  @Patch('connections/:id/stream-warmup')
  async setStreamWarmup(
    @TenantCtx() ctx: TenantContext,
    @Param('id') id: string,
    @Body() body: SetStreamWarmupDto,
  ) {
    const tenantId = this.requireTenant(ctx);
    const updated = await this.providerService.setStreamWarmup(tenantId, id, body.stream_warmup_ms);
    await this.invalidateTenantRouting(tenantId);
    return { id: updated.id, stream_warmup_ms: updated.stream_warmup_ms };
  }

  /**
   * Reveal a connection's full API key. Owner only: the RolesGuard checks the
   * role resolved for the request, and the membership is re-checked here so a
   * credential without a user (or an internal context) never passes. OAuth and
   * subscription credentials are refused. Every reveal is logged without the key.
   */
  @MinRole('owner')
  @Post('connections/:id/reveal-key')
  @Header('Cache-Control', 'no-store')
  async revealKey(@TenantCtx() ctx: TenantContext, @Param('id') id: string) {
    const tenantId = this.requireTenant(ctx);
    if (!ctx.userId) {
      throw new ForbiddenException({
        message: 'Only an organization owner can reveal a provider key.',
        code: 'insufficient_role',
      });
    }
    await this.organizations.require(ctx.userId, tenantId, 'owner');
    const { row, apiKey } = await this.providerService.revealApiKey(tenantId, id);
    this.logger.log(
      `Provider key revealed: user=${ctx.userId} tenant=${tenantId} connection=${row.id} provider=${row.provider}`,
    );
    return { id: row.id, api_key: apiKey };
  }

  /**
   * Set, replace or remove (null) a connection's optional admin key (OpenAI
   * API only). It is stored encrypted, read only by the quota poller to show
   * the month's spend, tokens and spend limit, and never returned in clear.
   */
  @Audit({
    entity: 'connection',
    action: 'updated',
    lookup: { table: 'tenant_providers', nameColumn: 'label' },
  })
  @Patch('connections/:id/admin-key')
  async setAdminKey(
    @TenantCtx() ctx: TenantContext,
    @Param('id') id: string,
    @Body() body: SetAdminKeyDto,
  ) {
    const tenantId = this.requireTenant(ctx);
    const key = typeof body.admin_key === 'string' ? body.admin_key.trim() : null;
    const updated = await this.providerService.setAdminKey(tenantId, id, key || null);
    this.quotaPoller?.adminKeyChanged(tenantId, updated.id, !!updated.admin_key_encrypted);
    return { id: updated.id, ...adminKeyDisplay(updated) };
  }

  /** Reveal a connection's admin key: same rules and log line as reveal-key. */
  @MinRole('owner')
  @Post('connections/:id/reveal-admin-key')
  @Header('Cache-Control', 'no-store')
  async revealAdminKey(@TenantCtx() ctx: TenantContext, @Param('id') id: string) {
    const tenantId = this.requireTenant(ctx);
    if (!ctx.userId) {
      throw new ForbiddenException({
        message: 'Only an organization owner can reveal a provider key.',
        code: 'insufficient_role',
      });
    }
    await this.organizations.require(ctx.userId, tenantId, 'owner');
    const { row, adminKey } = await this.providerService.revealAdminKey(tenantId, id);
    this.logger.log(
      `Provider admin key revealed: user=${ctx.userId} tenant=${tenantId} connection=${row.id} provider=${row.provider}`,
    );
    return { id: row.id, admin_key: adminKey };
  }

  /**
   * Arm a re-authentication: the next subscription sign-in for this
   * connection's provider updates this connection in place.
   */
  @Post('connections/:id/reauth')
  async startReauth(@TenantCtx() ctx: TenantContext, @Param('id') id: string) {
    const tenantId = this.requireTenant(ctx);
    const row = await this.providerService.startReauth(tenantId, id);
    return { id: row.id, provider: row.provider, label: row.label };
  }

  @Delete('connections/:id/reauth')
  async cancelReauth(@TenantCtx() ctx: TenantContext, @Param('id') id: string) {
    const tenantId = this.requireTenant(ctx);
    await this.providerService.cancelReauth(tenantId, id);
    return { ok: true };
  }

  @Audit({ entity: 'connection', action: 'deleted', idParam: 'provider', nameParams: ['provider'] })
  @Delete(':provider')
  async removeProvider(
    @TenantCtx() ctx: TenantContext,
    @Param() params: ProviderParamDto,
    @Query() query: RemoveProviderQueryDto,
  ) {
    const tenantId = this.requireTenant(ctx);
    const { notifications } = await this.providerService.removeProvider(
      null,
      tenantId,
      params.provider,
      query.authType,
      query.label,
    );
    await this.invalidateTenantRouting(tenantId);
    await this.cacheManager.clear();
    return { ok: true, notifications };
  }

  /**
   * List all tenant-level providers (config only). Groups by
   * (provider, auth_type) and returns the connected keys, model counts, and
   * display names. No usage aggregation — see ProviderUsageController.
   */
  @Get()
  async listProviders(@TenantCtx() ctx: TenantContext) {
    const tenantId = ctx.tenantId;
    const providers = tenantId
      ? await this.providerRepo.find({ where: { tenant_id: tenantId } })
      : [];

    // Group providers and build response
    const grouped = new Map<
      string,
      {
        provider: string;
        auth_type: string;
        connections: Array<{
          id: string;
          label: string;
          key_prefix: string | null;
          key_masked: string | null;
          priority: number;
          connected_at: string;
          reconnect_required_at: string | null;
          reconnect_reason: string | null;
          models_fetched_at: string | null;
          cached_model_count: number;
          is_active: boolean;
          stream_warmup_ms: number | null;
          stream_idle_timeout_ms: number | null;
          stream_loop_guard: boolean;
          region: string | null;
          base_url: string | null;
          default_base_url: string | null;
          supports_base_url: boolean;
        }>;
        total_models: number;
      }
    >();

    // A custom provider's models are entered by hand on its custom_providers
    // row; discovery never fills the connection's cached_models.
    const customProviders = tenantId ? await this.customProviderService.list(tenantId) : [];
    const customModelCount = new Map(
      customProviders.map((cp) => [
        `custom:${cp.id}`,
        Array.isArray(cp.models) ? cp.models.length : 0,
      ]),
    );

    for (const p of providers) {
      const key = `${p.provider}::${p.auth_type}`;
      const existing = grouped.get(key);
      const modelCount =
        customModelCount.get(p.provider) ??
        (Array.isArray(p.cached_models) ? p.cached_models.length : 0);
      const display = providerKeyDisplay(p);

      if (existing) {
        existing.connections.push({
          id: p.id,
          label: p.label,
          ...display,
          priority: p.priority,
          connected_at: p.connected_at,
          reconnect_required_at: p.reconnect_required_at ?? null,
          reconnect_reason: p.reconnect_reason ?? null,
          models_fetched_at: p.models_fetched_at,
          cached_model_count: modelCount,
          is_active: p.is_active,
          stream_warmup_ms: p.stream_warmup_ms ?? null,
          stream_idle_timeout_ms: p.stream_idle_timeout_ms ?? null,
          stream_loop_guard: p.stream_loop_guard === true,
          ...baseUrlFields(p),
        });
        existing.total_models = Math.max(existing.total_models, modelCount);
      } else {
        grouped.set(key, {
          provider: p.provider,
          auth_type: p.auth_type,
          connections: [
            {
              id: p.id,
              label: p.label,
              ...display,
              priority: p.priority,
              connected_at: p.connected_at,
              reconnect_required_at: p.reconnect_required_at ?? null,
              reconnect_reason: p.reconnect_reason ?? null,
              models_fetched_at: p.models_fetched_at,
              cached_model_count: modelCount,
              is_active: p.is_active,
              stream_warmup_ms: p.stream_warmup_ms ?? null,
              stream_idle_timeout_ms: p.stream_idle_timeout_ms ?? null,
              stream_loop_guard: p.stream_loop_guard === true,
              ...baseUrlFields(p),
            },
          ],
          total_models: modelCount,
        });
      }
    }

    // Resolve custom provider display names (provider key = `custom:<uuid>`).
    const customNameById = new Map(customProviders.map((cp) => [cp.id, cp.name]));

    const result = Array.from(grouped.values()).map((g) => ({
      provider: g.provider,
      auth_type: g.auth_type,
      display_name: g.provider.startsWith('custom:')
        ? (customNameById.get(g.provider.slice('custom:'.length)) ?? null)
        : null,
      connection_count: g.connections.length,
      connections: g.connections,
      total_models: g.total_models,
    }));

    // Count models per provider from the global pricing cache (covers all providers, connected or not)
    const allPricing = this.pricingCache.getAll();
    const modelCountByProvider = new Map<string, number>();
    for (const entry of allPricing) {
      const prov = entry.provider?.toLowerCase();
      if (prov) {
        modelCountByProvider.set(prov, (modelCountByProvider.get(prov) ?? 0) + 1);
      }
    }

    return {
      providers: result,
      model_counts: Object.fromEntries(modelCountByProvider),
    };
  }
}
