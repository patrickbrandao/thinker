import { Audit } from '../../alerts/audit.decorator';
import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  Header,
  Logger,
  NotFoundException,
  Optional,
  Param,
  Patch,
  Post,
  Query,
  UseInterceptors,
} from '@nestjs/common';
import { QueryFailedError } from 'typeorm';
import { CacheTTL } from '@nestjs/cache-manager';
import { TimeseriesQueriesService } from '../services/timeseries-queries.service';
import { AgentLifecycleService } from '../services/agent-lifecycle.service';
import { AgentDuplicationService } from '../services/agent-duplication.service';
import { ApiKeyGeneratorService } from '../../otlp/services/api-key.service';
import { IngestEventBusService } from '../../common/services/ingest-event-bus.service';
import { TriggerSignalService } from '../../common/services/trigger-signal.service';
import { TenantCtx, TenantContext } from '../../common/decorators/tenant-context.decorator';
import { MinRole } from '../../common/decorators/roles.decorator';
import { CreateAgentDto } from '../../common/dto/create-agent.dto';
import { DuplicateAgentDto } from '../../common/dto/duplicate-agent.dto';
import { RenameAgentDto } from '../../common/dto/rename-agent.dto';
import { AgentListCacheInterceptor } from '../../common/interceptors/agent-list-cache.interceptor';
import { AGENT_LIST_CACHE_TTL_MS } from '../../common/constants/cache.constants';
import { AgentListCacheService } from '../../common/services/agent-list-cache.service';
import { slugify } from '../../common/utils/slugify';
import { PLAYGROUND_AGENT_SLUG } from '../../common/constants/playground.constants';
import { ProviderService } from '../../routing/routing-core/provider.service';

@Controller('api/v1')
export class AgentsController {
  private readonly logger = new Logger(AgentsController.name);

  constructor(
    private readonly timeseries: TimeseriesQueriesService,
    private readonly lifecycle: AgentLifecycleService,
    private readonly duplication: AgentDuplicationService,
    private readonly apiKeyGenerator: ApiKeyGeneratorService,
    private readonly eventBus: IngestEventBusService,
    private readonly providerService: ProviderService,
    private readonly agentListCache: AgentListCacheService,
    @Optional()
    private readonly triggerSignals?: TriggerSignalService,
  ) {}

  private signalHarness(
    tenantId: string | null,
    action: 'created' | 'deleted',
    agent: { id: string; name: string; displayName: string },
    userId: string | null,
  ): void {
    if (!tenantId) return;
    this.triggerSignals?.emit({
      kind: 'harness',
      tenantId,
      action,
      agentId: agent.id,
      agentName: agent.name,
      displayName: agent.displayName,
      userId,
    });
  }

  private async invalidateAgentListCache(tenantId: string | null): Promise<void> {
    // GET /agents has exactly two canonical cache entries per tenant (playground
    // agents included or not — see AgentListCacheService). Retire both so
    // neither the Workspace list nor the Messages filter goes stale after a
    // mutation. No tenant → nothing was ever cached.
    if (!tenantId) return;
    await this.agentListCache.invalidate(tenantId);
  }

  private emitAgentEvent(tenantId: string | null, userId: string | null): void {
    // The event bus is tenant-keyed; the user id rides along as attribution
    // only. No tenant → nobody can be subscribed to the change.
    if (tenantId) this.eventBus.emit(tenantId, 'agent', userId);
  }

  @Get('agents')
  @UseInterceptors(AgentListCacheInterceptor)
  @CacheTTL(AGENT_LIST_CACHE_TTL_MS)
  async getAgents(
    @TenantCtx() ctx: TenantContext,
    @Query('includePlayground') includePlayground?: string,
  ) {
    const agents = await this.timeseries.getAgentList(ctx.tenantId, includePlayground === 'true');
    return { agents };
  }

  @Audit({ entity: 'harness', action: 'created' })
  @Post('agents')
  async createAgent(@TenantCtx() ctx: TenantContext, @Body() body: CreateAgentDto) {
    const slug = slugify(body.name);
    if (!slug) {
      throw new BadRequestException('Agent name produces an empty slug');
    }
    if (slug === PLAYGROUND_AGENT_SLUG) {
      throw new BadRequestException('"Playground" is a reserved agent name');
    }
    const displayName = body.name.trim();
    let result: Awaited<ReturnType<ApiKeyGeneratorService['onboardAgent']>>;
    try {
      result = await this.apiKeyGenerator.onboardAgent({
        tenantId: ctx.tenantId,
        ownerUserId: ctx.userId,
        agentName: slug,
        displayName,
        agentCategory: body.agent_category,
        agentPlatform: body.agent_platform,
        recordMessages: body.record_messages,
        logRetentionDays: body.log_retention_days ?? null,
      });
    } catch (error) {
      if (error instanceof QueryFailedError && /unique|duplicate/i.test(error.message)) {
        throw new ConflictException(`Agent "${slug}" already exists`);
      }
      throw error;
    }
    // Providers are tenant-global + ON by default: a brand-new agent immediately
    // inherits access to every usable provider the tenant already connected.
    //
    // This runs OUTSIDE the onboarding transaction (onboardAgent commits before
    // returning and does not expose its EntityManager), so a failure here would
    // otherwise leave a routable agent with zero enabled providers. Compensate
    // by rolling the agent back (soft-delete + key deactivation) and surface
    // the original error so the client can retry cleanly.
    try {
      await this.providerService.enableAllProvidersForAgent(result.agentId, result.tenantId);
    } catch (error) {
      this.logger.error(
        `Failed to enable providers for new agent "${slug}" (${result.agentId}); rolling back agent creation`,
        error instanceof Error ? error.stack : String(error),
      );
      try {
        await this.lifecycle.deleteAgent(result.tenantId, slug);
      } catch (cleanupError) {
        this.logger.error(
          `Compensating cleanup failed for agent "${slug}" (${result.agentId}); it may be left without providers`,
          cleanupError instanceof Error ? cleanupError.stack : String(cleanupError),
        );
      }
      // The agent was committed (briefly visible) then rolled back, so drop the
      // cache entries that captured it — deleteAgent only clears the resolve +
      // routing caches.
      await this.invalidateAgentListCache(result.tenantId);
      throw error;
    }
    await this.invalidateAgentListCache(result.tenantId);
    this.emitAgentEvent(result.tenantId, ctx.userId);
    this.signalHarness(
      result.tenantId,
      'created',
      { id: result.agentId, name: slug, displayName },
      ctx.userId,
    );
    return {
      agent: {
        id: result.agentId,
        name: slug,
        display_name: displayName,
        agent_category: body.agent_category ?? null,
        agent_platform: body.agent_platform ?? null,
      },
      apiKey: result.apiKey,
    };
  }

  @Get('agents/:agentName/duplicate-preview')
  async getDuplicatePreview(
    @TenantCtx() ctx: TenantContext,
    @Param('agentName') agentName: string,
  ) {
    const [copied, suggested_name] = await Promise.all([
      this.duplication.getCopySummary(ctx.tenantId, agentName),
      this.duplication.suggestName(ctx.tenantId, agentName),
    ]);
    return { copied, suggested_name };
  }

  @Audit({ entity: 'harness', action: 'created' })
  @Post('agents/:agentName/duplicate')
  async duplicateAgent(
    @TenantCtx() ctx: TenantContext,
    @Param('agentName') sourceName: string,
    @Body() body: DuplicateAgentDto,
  ) {
    const slug = slugify(body.name);
    if (!slug) throw new BadRequestException('Agent name produces an empty slug');
    if (slug === PLAYGROUND_AGENT_SLUG) {
      throw new BadRequestException('"Playground" is a reserved agent name');
    }
    const displayName = body.name.trim();
    let result: Awaited<ReturnType<AgentDuplicationService['duplicate']>>;
    try {
      result = await this.duplication.duplicate(ctx.tenantId, sourceName, {
        name: slug,
        displayName,
      });
    } catch (error) {
      if (error instanceof QueryFailedError && /unique|duplicate/i.test(error.message)) {
        throw new ConflictException(`Agent "${slug}" already exists`);
      }
      throw error;
    }
    await this.invalidateAgentListCache(ctx.tenantId);
    this.emitAgentEvent(ctx.tenantId, ctx.userId);
    this.signalHarness(
      ctx.tenantId,
      'created',
      { id: result.agentId, name: result.agentName, displayName: result.displayName },
      ctx.userId,
    );
    return {
      agent: {
        id: result.agentId,
        name: result.agentName,
        display_name: result.displayName,
      },
      apiKey: result.apiKey,
      copied: result.copied,
    };
  }

  @Get('agents/:agentName')
  async getAgentInfo(@TenantCtx() ctx: TenantContext, @Param('agentName') agentName: string) {
    const info = await this.lifecycle.findAgentInfo(ctx.tenantId, agentName);
    if (!info) return { agent: null };
    return { agent: info };
  }

  // The full key is a live inference credential: revealing it is a member
  // action (ADR 0006), like the MCP tool that needs the write scope.
  @MinRole('member', { includeReads: true })
  @Header('Cache-Control', 'no-store')
  @Get('agents/:agentName/key')
  async getAgentKey(@TenantCtx() ctx: TenantContext, @Param('agentName') agentName: string) {
    // Guard: playground agents cannot expose their API key through the user-facing
    // key endpoint (findAgentInfo filters is_playground = false and returns null for
    // the reserved "Playground" agent, same as for any missing agent).
    const info = await this.lifecycle.findAgentInfo(ctx.tenantId, agentName);
    if (!info || !ctx.tenantId) throw new NotFoundException(`Agent "${agentName}" not found`);
    const keyData = await this.apiKeyGenerator.getKeyForAgent(ctx.tenantId, agentName);
    const apiKey = keyData.fullKey ?? undefined;
    this.logger.log(
      `Harness key revealed: user=${ctx.userId ?? 'api-key'} tenant=${ctx.tenantId} agent=${agentName} key=primary`,
    );
    return {
      keyPrefix: keyData.keyPrefix,
      tenantId: ctx.tenantId,
      ...(apiKey ? { apiKey } : {}),
    };
  }

  @Audit({ entity: 'harness', action: 'updated', idParam: 'agentName', nameParams: ['agentName'] })
  @Post('agents/:agentName/rotate-key')
  async rotateAgentKey(@TenantCtx() ctx: TenantContext, @Param('agentName') agentName: string) {
    // Guard: playground agents cannot have their key rotated through the user-facing
    // endpoint (findAgentInfo filters is_playground = false and returns null for the
    // reserved "Playground" agent, same as for any missing agent).
    const info = await this.lifecycle.findAgentInfo(ctx.tenantId, agentName);
    if (!info || !ctx.tenantId) throw new NotFoundException(`Agent "${agentName}" not found`);
    const result = await this.apiKeyGenerator.rotateKey(ctx.tenantId, agentName);
    return { apiKey: result.apiKey, tenantId: ctx.tenantId };
  }

  /** Every key of the harness (no secrets): primary first. */
  @Get('agents/:agentName/keys')
  async listAgentKeys(@TenantCtx() ctx: TenantContext, @Param('agentName') agentName: string) {
    const info = await this.lifecycle.findAgentInfo(ctx.tenantId, agentName);
    if (!info || !ctx.tenantId) throw new NotFoundException(`Agent "${agentName}" not found`);
    return { keys: await this.apiKeyGenerator.listKeys(ctx.tenantId, agentName) };
  }

  /** Extra key with a mandatory expiry; the full key is returned only here. */
  @Audit({ entity: 'harness', action: 'updated', idParam: 'agentName', nameParams: ['agentName'] })
  @Post('agents/:agentName/keys')
  async createAgentKey(
    @TenantCtx() ctx: TenantContext,
    @Param('agentName') agentName: string,
    @Body() body: { name?: unknown; expiresAt?: unknown },
  ) {
    const info = await this.lifecycle.findAgentInfo(ctx.tenantId, agentName);
    if (!info || !ctx.tenantId) throw new NotFoundException(`Agent "${agentName}" not found`);
    return this.apiKeyGenerator.createKey(ctx.tenantId, agentName, body ?? {});
  }

  @Audit({ entity: 'harness', action: 'updated', idParam: 'agentName', nameParams: ['agentName'] })
  @Patch('agents/:agentName/keys/:keyId')
  async updateAgentKey(
    @TenantCtx() ctx: TenantContext,
    @Param('agentName') agentName: string,
    @Param('keyId') keyId: string,
    @Body() body: { name?: unknown; disabled?: unknown; expiresAt?: unknown },
  ) {
    const info = await this.lifecycle.findAgentInfo(ctx.tenantId, agentName);
    if (!info || !ctx.tenantId) throw new NotFoundException(`Agent "${agentName}" not found`);
    return {
      key: await this.apiKeyGenerator.updateKey(ctx.tenantId, agentName, keyId, body ?? {}),
    };
  }

  /** Full secret of one key (member action, like GET .../key); absent when not recoverable. */
  @MinRole('member', { includeReads: true })
  @Header('Cache-Control', 'no-store')
  @Get('agents/:agentName/keys/:keyId/secret')
  async getAgentKeySecret(
    @TenantCtx() ctx: TenantContext,
    @Param('agentName') agentName: string,
    @Param('keyId') keyId: string,
  ) {
    const info = await this.lifecycle.findAgentInfo(ctx.tenantId, agentName);
    if (!info || !ctx.tenantId) throw new NotFoundException(`Agent "${agentName}" not found`);
    const secret = await this.apiKeyGenerator.getKeySecret(ctx.tenantId, agentName, keyId);
    this.logger.log(
      `Harness key revealed: user=${ctx.userId ?? 'api-key'} tenant=${ctx.tenantId} agent=${agentName} key=${keyId}`,
    );
    return secret;
  }

  /** New secret for one key (primary or extra); everything else is kept. */
  @Audit({ entity: 'harness', action: 'updated', idParam: 'agentName', nameParams: ['agentName'] })
  @Post('agents/:agentName/keys/:keyId/rotate')
  async rotateOneAgentKey(
    @TenantCtx() ctx: TenantContext,
    @Param('agentName') agentName: string,
    @Param('keyId') keyId: string,
  ) {
    const info = await this.lifecycle.findAgentInfo(ctx.tenantId, agentName);
    if (!info || !ctx.tenantId) throw new NotFoundException(`Agent "${agentName}" not found`);
    return this.apiKeyGenerator.rotateOneKey(ctx.tenantId, agentName, keyId);
  }

  /** Revokes an extra key for good (it stays listed as revoked). */
  @Audit({ entity: 'harness', action: 'updated', idParam: 'agentName', nameParams: ['agentName'] })
  @Delete('agents/:agentName/keys/:keyId')
  async revokeAgentKey(
    @TenantCtx() ctx: TenantContext,
    @Param('agentName') agentName: string,
    @Param('keyId') keyId: string,
  ) {
    const info = await this.lifecycle.findAgentInfo(ctx.tenantId, agentName);
    if (!info || !ctx.tenantId) throw new NotFoundException(`Agent "${agentName}" not found`);
    return { key: await this.apiKeyGenerator.revokeKey(ctx.tenantId, agentName, keyId) };
  }

  @Audit({ entity: 'harness', action: 'updated', idParam: 'agentName', nameParams: ['agentName'] })
  @Patch('agents/:agentName')
  async updateAgent(
    @TenantCtx() ctx: TenantContext,
    @Param('agentName') agentName: string,
    @Body() body: RenameAgentDto,
  ) {
    const result: Record<string, unknown> = {};

    if (body.name) {
      const slug = slugify(body.name);
      if (!slug) throw new BadRequestException('Agent name produces an empty slug');
      if (slug === PLAYGROUND_AGENT_SLUG) {
        throw new BadRequestException('"Playground" is a reserved agent name');
      }
      const displayName = body.name.trim();
      await this.lifecycle.renameAgent(ctx.tenantId, agentName, slug, displayName);
      result['renamed'] = true;
      result['name'] = slug;
      result['display_name'] = displayName;
    }

    if (body.agent_category !== undefined || body.agent_platform !== undefined) {
      await this.lifecycle.updateAgentType(
        ctx.tenantId,
        body.name ? slugify(body.name)! : agentName,
        {
          agent_category: body.agent_category,
          agent_platform: body.agent_platform,
        },
      );
      if (body.agent_category !== undefined) result['agent_category'] = body.agent_category;
      if (body.agent_platform !== undefined) result['agent_platform'] = body.agent_platform;
    }

    await this.invalidateAgentListCache(ctx.tenantId);
    this.emitAgentEvent(ctx.tenantId, ctx.userId);
    return result;
  }

  @Audit({ entity: 'harness', action: 'deleted', idParam: 'agentName', nameParams: ['agentName'] })
  @Delete('agents/:agentName')
  async deleteAgent(@TenantCtx() ctx: TenantContext, @Param('agentName') agentName: string) {
    const deleted = await this.lifecycle.deleteAgent(ctx.tenantId, agentName);
    await this.invalidateAgentListCache(ctx.tenantId);
    this.emitAgentEvent(ctx.tenantId, ctx.userId);
    if (deleted) this.signalHarness(ctx.tenantId, 'deleted', deleted, ctx.userId);
    return { deleted: true };
  }
}
