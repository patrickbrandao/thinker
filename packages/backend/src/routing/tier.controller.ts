import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Put,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { TIER_SLOTS } from 'thinker-shared';
import { TenantCtx, TenantContext } from '../common/decorators/tenant-context.decorator';
import { TierService } from './routing-core/tier.service';
import { ResolveAgentService } from './routing-core/resolve-agent.service';
import {
  AgentNameParamDto,
  SetOverrideDto,
  SetFallbacksDto,
  SetResponseModeDto,
  responseModeFromDto,
  UpdateRecordingDto,
  UpdateHostedToolsPolicyDto,
  UpdateClaudeCodeSettingsDto,
  MAX_CLAUDE_CODE_SETTINGS,
  UpdateModelListingDto,
} from './dto/routing.dto';
import { Agent } from '../entities/agent.entity';
import { AgentRecordingConfigService } from '../common/services/agent-recording-config.service';
import { MinRole } from '../common/decorators/roles.decorator';
import { RouteStatusService } from './route-status/route-status.service';

@MinRole('admin')
@Controller('api/v1/routing')
export class TierController {
  constructor(
    private readonly tierService: TierService,
    private readonly resolveAgentService: ResolveAgentService,
    private readonly routeStatus: RouteStatusService,
    @InjectRepository(Agent)
    private readonly agentRepo: Repository<Agent>,
    private readonly recordingConfig: AgentRecordingConfigService,
  ) {}

  @Get(':agentName/tiers')
  async getTiers(@TenantCtx() ctx: TenantContext, @Param() params: AgentNameParamDto) {
    const agent = await this.resolveAgentService.resolve(ctx.tenantId, params.agentName);
    const rows = await this.tierService.getTiers(agent.id, agent.tenant_id);
    return this.routeStatus.withStatus(agent.tenant_id, agent.id, rows);
  }

  @Put(':agentName/tiers/:tier')
  async setOverride(
    @TenantCtx() ctx: TenantContext,
    @Param('agentName') agentName: string,
    @Param('tier') tier: string,
    @Body() body: SetOverrideDto,
  ) {
    this.validateTier(tier);
    const agent = await this.resolveAgentService.resolve(ctx.tenantId, agentName);
    // Prefer the structured route when the client sent it, otherwise use the
    // flat fields. Either form is accepted — the service synthesizes the
    // missing one before persisting. `route.keyLabel` and the legacy flat
    // `providerKeyLabel` carry the same multi-key pin.
    const model = body.route?.model ?? body.model;
    const provider = body.route?.provider ?? body.provider;
    const authType = body.route?.authType ?? body.authType;
    const providerKeyLabel = body.route?.keyLabel ?? body.providerKeyLabel ?? undefined;
    const row = await this.tierService.setOverride(
      agent.id,
      agent.tenant_id,
      tier,
      model,
      provider,
      authType,
      providerKeyLabel,
    );
    return this.routeStatus.withStatusOne(agent.tenant_id, agent.id, row);
  }

  @Delete(':agentName/tiers/:tier')
  async clearOverride(
    @TenantCtx() ctx: TenantContext,
    @Param('agentName') agentName: string,
    @Param('tier') tier: string,
  ) {
    this.validateTier(tier);
    const agent = await this.resolveAgentService.resolve(ctx.tenantId, agentName);
    await this.tierService.clearOverride(agent.id, tier);
    return { ok: true };
  }

  @Patch(':agentName/tiers/:tier/response-mode')
  async setResponseMode(
    @TenantCtx() ctx: TenantContext,
    @Param('agentName') agentName: string,
    @Param('tier') tier: string,
    @Body() body: SetResponseModeDto,
  ) {
    this.validateTier(tier);
    const responseMode = responseModeFromDto(body);
    if (!responseMode) throw new BadRequestException('response_mode is required');
    const agent = await this.resolveAgentService.resolve(ctx.tenantId, agentName);
    const row = await this.tierService.setResponseMode(agent.id, tier, responseMode);
    // The dashboard swaps the row in place: keep the route status icons.
    return this.routeStatus.withStatusOne(agent.tenant_id, agent.id, row);
  }

  @Post(':agentName/tiers/reset-all')
  async resetAllOverrides(@TenantCtx() ctx: TenantContext, @Param() params: AgentNameParamDto) {
    const agent = await this.resolveAgentService.resolve(ctx.tenantId, params.agentName);
    await this.tierService.resetAllOverrides(agent.id);
    return { ok: true };
  }

  @Get(':agentName/tiers/:tier/fallbacks')
  async getFallbacks(
    @TenantCtx() ctx: TenantContext,
    @Param('agentName') agentName: string,
    @Param('tier') tier: string,
  ) {
    this.validateTier(tier);
    const agent = await this.resolveAgentService.resolve(ctx.tenantId, agentName);
    return this.tierService.getFallbacks(agent.id, tier);
  }

  @Put(':agentName/tiers/:tier/fallbacks')
  async setFallbacks(
    @TenantCtx() ctx: TenantContext,
    @Param('agentName') agentName: string,
    @Param('tier') tier: string,
    @Body() body: SetFallbacksDto,
  ) {
    this.validateTier(tier);
    const agent = await this.resolveAgentService.resolve(ctx.tenantId, agentName);
    return this.tierService.setFallbacks(agent.id, agent.tenant_id, tier, body.models, body.routes);
  }

  @Delete(':agentName/tiers/:tier/fallbacks')
  async clearFallbacks(
    @TenantCtx() ctx: TenantContext,
    @Param('agentName') agentName: string,
    @Param('tier') tier: string,
  ) {
    this.validateTier(tier);
    const agent = await this.resolveAgentService.resolve(ctx.tenantId, agentName);
    await this.tierService.clearFallbacks(agent.id, tier);
    return { ok: true };
  }

  @Get(':agentName/recording')
  async getRecording(@TenantCtx() ctx: TenantContext, @Param('agentName') agentName: string) {
    const agent = await this.resolveAgentService.resolve(ctx.tenantId, agentName);
    return this.recordingConfig.logSettings(agent.id);
  }

  @Patch(':agentName/recording')
  async updateRecording(
    @TenantCtx() ctx: TenantContext,
    @Param('agentName') agentName: string,
    @Body() body: UpdateRecordingDto,
  ) {
    const agent = await this.resolveAgentService.resolve(ctx.tenantId, agentName);
    const patch: Partial<Agent> = {};
    if (typeof body.enabled === 'boolean') patch.record_messages = body.enabled;
    if (body.retention_days !== undefined) patch.log_retention_days = body.retention_days;
    if (body.compaction_model !== undefined) {
      patch.compaction_model = body.compaction_model?.trim() || null;
    }
    if (Object.keys(patch).length > 0) {
      await this.agentRepo.update(agent.id, patch);
      this.resolveAgentService.invalidate(agent.tenant_id, agentName);
    }
    return this.recordingConfig.logSettings(agent.id);
  }

  @Get(':agentName/model-listing')
  async getModelListing(@TenantCtx() ctx: TenantContext, @Param('agentName') agentName: string) {
    const agent = await this.resolveAgentService.resolve(ctx.tenantId, agentName);
    const row = await this.agentRepo.findOne({
      where: { id: agent.id },
      select: { id: true, model_listing: true },
    });
    return { mode: row?.model_listing ?? 'open' };
  }

  @Patch(':agentName/model-listing')
  async updateModelListing(
    @TenantCtx() ctx: TenantContext,
    @Param('agentName') agentName: string,
    @Body() body: UpdateModelListingDto,
  ) {
    const agent = await this.resolveAgentService.resolve(ctx.tenantId, agentName);
    await this.agentRepo.update(agent.id, { model_listing: body.mode });
    return { mode: body.mode };
  }

  @Get(':agentName/hosted-tools')
  async getHostedToolsPolicy(
    @TenantCtx() ctx: TenantContext,
    @Param('agentName') agentName: string,
  ) {
    const agent = await this.resolveAgentService.resolve(ctx.tenantId, agentName);
    const row = await this.agentRepo.findOne({
      where: { id: agent.id },
      select: { id: true, hosted_tools_policy: true },
    });
    return { policy: row?.hosted_tools_policy ?? 'drop' };
  }

  @Patch(':agentName/hosted-tools')
  async updateHostedToolsPolicy(
    @TenantCtx() ctx: TenantContext,
    @Param('agentName') agentName: string,
    @Body() body: UpdateHostedToolsPolicyDto,
  ) {
    const agent = await this.resolveAgentService.resolve(ctx.tenantId, agentName);
    await this.agentRepo.update(agent.id, { hosted_tools_policy: body.policy });
    return { policy: body.policy };
  }

  @Get(':agentName/claude-code-settings')
  async getClaudeCodeSettings(
    @TenantCtx() ctx: TenantContext,
    @Param('agentName') agentName: string,
  ) {
    const agent = await this.resolveAgentService.resolve(ctx.tenantId, agentName);
    const row = await this.agentRepo.findOne({
      where: { id: agent.id },
      select: { id: true, claude_code_settings: true },
    });
    return { settings: row?.claude_code_settings ?? null };
  }

  @Patch(':agentName/claude-code-settings')
  async updateClaudeCodeSettings(
    @TenantCtx() ctx: TenantContext,
    @Param('agentName') agentName: string,
    @Body() body: UpdateClaudeCodeSettingsDto,
  ) {
    const settings = body.settings ?? null;
    if (JSON.stringify(settings).length > MAX_CLAUDE_CODE_SETTINGS) {
      throw new BadRequestException('The settings are too large');
    }
    const agent = await this.resolveAgentService.resolve(ctx.tenantId, agentName);
    await this.agentRepo.update(agent.id, { claude_code_settings: settings as never });
    return { settings };
  }

  private validateTier(tier: string): void {
    if (!(TIER_SLOTS as readonly string[]).includes(tier)) {
      throw new BadRequestException(
        `Invalid tier: ${tier}. Must be one of: ${TIER_SLOTS.join(', ')}`,
      );
    }
  }
}
