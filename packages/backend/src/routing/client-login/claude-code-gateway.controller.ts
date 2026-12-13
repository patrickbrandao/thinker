import { createHash } from 'node:crypto';
import { Controller, Get, HttpCode, Post, Req, Res, UseGuards } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Request, Response } from 'express';
import type { Repository } from 'typeorm';
import { Public } from '../../common/decorators/public.decorator';
import { getDashboardBaseUrl } from '../../common/utils/dashboard-url';
import { Agent } from '../../entities/agent.entity';
import { ModelDiscoveryService } from '../../model-discovery/model-discovery.service';
import { AgentKeyAuthGuard } from '../../otlp/guards/agent-key-auth.guard';
import type { IngestionContext } from '../../otlp/interfaces/ingestion-context.interface';
import { ModelListRoutingService } from '../virtual-models/model-list-routing.service';
import { claudeCodeSettings } from './claude-code-settings';

/**
 * Claude Code's gateway protocol, under the base URL `/claude-code` (the rest
 * of it, `/claude-code/v1/*`, is an alias of `/v1/*`: `proxy-path-aliases.ts`).
 * Reference: `GET /protocol` of Anthropic's own gateway.
 */
@Public()
@Controller('claude-code')
export class ClaudeCodeGatewayController {
  constructor(
    @InjectRepository(Agent) private readonly agents: Repository<Agent>,
    private readonly models: ModelDiscoveryService,
    private readonly modelList: ModelListRoutingService,
  ) {}

  @Get('.well-known/oauth-authorization-server')
  metadata() {
    const origin = getDashboardBaseUrl();
    return {
      issuer: `${origin}/claude-code`,
      device_authorization_endpoint: `${origin}/connect/oauth/device_authorization`,
      token_endpoint: `${origin}/connect/oauth/token`,
      revocation_endpoint: `${origin}/connect/oauth/revoke`,
      grant_types_supported: ['urn:ietf:params:oauth:grant-type:device_code'],
    };
  }

  @Get('managed/settings')
  @UseGuards(AgentKeyAuthGuard)
  async settings(
    @Req() req: Request & { ingestionContext: IngestionContext },
    @Res() res: Response,
  ) {
    const { agentId, tenantId } = req.ingestionContext;
    const agent = await this.agents.findOne({
      where: { id: agentId },
      select: { id: true, claude_code_settings: true },
    });
    const models = await this.models.getModelsForAgent(tenantId, agentId);
    const { autoContextLength } = await this.modelList.forAgent(agentId, tenantId, models);
    const settings = claudeCodeSettings(autoContextLength, agent?.claude_code_settings);
    const digest = createHash('sha256').update(JSON.stringify(settings)).digest('hex');
    const checksum = `sha256:${digest}`;
    res.setHeader('ETag', `"${checksum}"`);
    if (req.headers['if-none-match'] === `"${checksum}"`) {
      res.status(304).end();
      return;
    }
    res.json({ uuid: checksum, checksum, settings });
  }

  /** Accepted and discarded: Thinker measures the requests themselves. */
  @Post(['v1/metrics', 'v1/logs', 'v1/traces'])
  @HttpCode(200)
  @UseGuards(AgentKeyAuthGuard)
  telemetry() {
    return {};
  }
}
