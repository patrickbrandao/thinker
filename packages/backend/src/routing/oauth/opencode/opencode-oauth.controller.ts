import {
  Body,
  Controller,
  Get,
  HttpException,
  HttpStatus,
  NotFoundException,
  Optional,
  Post,
  Query,
} from '@nestjs/common';
import { ProxyEgressService } from '../../../proxy-servers/proxy-egress.service';
import { TenantCtx, TenantContext } from '../../../common/decorators/tenant-context.decorator';
import { OpencodeOauthService, type OpencodeConsoleProvider } from './opencode-oauth.service';
import { ResolveAgentService } from '../../routing-core/resolve-agent.service';
import { ProviderService } from '../../routing-core/provider.service';
import { ProviderKeyService } from '../../routing-core/provider-key.service';
import { optionalTrimmedStringQuery } from '../core/query-params';
import { MinRole } from '../../../common/decorators/roles.decorator';
import { PROVIDER_CONNECTION_SCOPE } from '../../routing-core/resolve-agent.service';
import { flowUrlConnection } from '../../provider-urls/provider-urls';

@MinRole('admin', { includeReads: true })
@Controller('api/v1/oauth/opencode')
export class OpencodeOauthController {
  constructor(
    private readonly oauthService: OpencodeOauthService,
    private readonly resolveAgent: ResolveAgentService,
    private readonly providerService: ProviderService,
    private readonly providerKeys: ProviderKeyService,
    @Optional() private readonly egress?: ProxyEgressService,
  ) {}

  @Post('start')
  async start(
    @Query('agentName') agentName: string,
    @Query('provider') provider: string | undefined,
    @TenantCtx() ctx: TenantContext,
    /** Slot id → URL (ADR 0012), for this login and its account. */
    @Body('urlOverrides') urlOverrides?: unknown,
  ) {
    if (!agentName) {
      throw new HttpException('agentName query parameter is required', HttpStatus.BAD_REQUEST);
    }
    const agent = await this.resolveAgent.resolve(
      ctx.tenantId,
      agentName,
      PROVIDER_CONNECTION_SCOPE,
    );
    const consoleKind = consoleProvider(provider);
    const urls = await flowUrlConnection(consoleKind, null, urlOverrides, ctx);
    const runStart = () =>
      this.oauthService.startAuthorization(
        agent.id,
        agent.tenant_id,
        ctx.userId,
        consoleKind,
        urls,
      );
    try {
      return this.egress
        ? await this.egress.runForConnection(
            agent.tenant_id,
            consoleKind,
            null,
            runStart,
            'subscription',
          )
        : await runStart();
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to start OpenCode login';
      throw new HttpException(message, HttpStatus.SERVICE_UNAVAILABLE);
    }
  }

  @Get('poll')
  async poll(@Query('flowId') flowId: string, @TenantCtx() ctx: TenantContext) {
    if (!flowId) {
      throw new HttpException('flowId query parameter is required', HttpStatus.BAD_REQUEST);
    }
    if (!ctx.tenantId) {
      throw new NotFoundException('Tenant not found');
    }
    const tenantId = ctx.tenantId;
    const flowProvider = this.oauthService.getFlowProvider?.(flowId, tenantId) ?? 'opencode-go';
    const runPoll = () => this.oauthService.pollAuthorization(flowId, tenantId);
    try {
      return this.egress
        ? await this.egress.runForConnection(tenantId, flowProvider, null, runPoll, 'subscription')
        : await runPoll();
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to poll OpenCode login';
      throw new HttpException(message, HttpStatus.SERVICE_UNAVAILABLE);
    }
  }

  @Post('revoke')
  async revoke(
    @Query('agentName') agentName: string,
    @Query('label') label: string | string[] | undefined,
    @Query('provider') provider: string | undefined,
    @TenantCtx() ctx: TenantContext,
  ) {
    if (!agentName) {
      throw new HttpException('agentName query parameter is required', HttpStatus.BAD_REQUEST);
    }
    const keyLabel = optionalTrimmedStringQuery(label, 'label');
    const agent = await this.resolveAgent.resolve(
      ctx.tenantId,
      agentName,
      PROVIDER_CONNECTION_SCOPE,
    );
    const { notifications } = await this.providerService.removeProvider(
      agent.id,
      agent.tenant_id,
      consoleProvider(provider),
      'subscription',
      keyLabel,
    );
    return { ok: true, notifications };
  }
}

/** The provider a Console login connects; OpenCode Go when unspecified. */
function consoleProvider(provider: string | undefined): OpencodeConsoleProvider {
  if (provider === undefined || provider === 'opencode-go') return 'opencode-go';
  if (provider === 'opencode') return 'opencode';
  throw new HttpException('provider must be opencode or opencode-go', HttpStatus.BAD_REQUEST);
}
