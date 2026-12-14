import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { ModelRoute } from 'thinker-shared';
import { Repository } from 'typeorm';
import { ThinkerError } from '../../common/errors/thinker-error';
import { Agent } from '../../entities/agent.entity';
import { CustomProvider } from '../../entities/custom-provider.entity';
import { CustomProviderService } from '../custom-provider/custom-provider.service';
import { hostedToolTypes } from './client-tools';
import { resolveForwardEndpoint } from './forward-endpoint-resolver';
import { hasAudioInput } from './media-parts';
import { ProviderClient } from './provider-client';
import type { ProxyApiMode } from './proxy-types';
import { formatTakesAudio, keepsHostedTools, type EndpointFormat } from './translated-request';

export interface WireFitPlan {
  routes: ModelRoute[];
  skipped: ModelRoute[];
}

/**
 * Orders a resolved chain by what each route's wire format can carry: hosted
 * tools only run where the request goes untranslated, and some formats have
 * no audio input. Requests with neither pass without a lookup.
 */
@Injectable()
export class RouteWireFitService {
  private readonly logger = new Logger(RouteWireFitService.name);

  constructor(
    private readonly providerClient: ProviderClient,
    @InjectRepository(CustomProvider)
    private readonly customProviderRepo: Repository<CustomProvider>,
    @InjectRepository(Agent)
    private readonly agentRepo: Repository<Agent>,
  ) {}

  async plan(req: {
    agentId: string;
    tenantId: string;
    apiMode: ProxyApiMode;
    body: Record<string, unknown>;
    chain: ModelRoute[];
  }): Promise<WireFitPlan> {
    const { agentId, tenantId, apiMode, body, chain } = req;
    const hosted = hostedToolTypes(body, apiMode);
    const audio = hasAudioInput(body);
    if (hosted.length === 0 && !audio) return { routes: chain, skipped: [] };

    const formats = new Map<ModelRoute, EndpointFormat | null>(
      await Promise.all(
        chain.map(
          async (route) =>
            [route, await this.formatOf(route, tenantId, apiMode, body)] as [
              ModelRoute,
              EndpointFormat | null,
            ],
        ),
      ),
    );
    let routes = chain;
    if (audio) {
      routes = routes.filter((route) => {
        const format = formats.get(route);
        return !format || formatTakesAudio(format);
      });
      if (routes.length === 0) throw new ThinkerError('M311', HttpStatus.BAD_REQUEST);
    }
    if (hosted.length > 0) {
      const isNative = (route: ModelRoute) => {
        const format = formats.get(route);
        return !!format && keepsHostedTools(apiMode, format);
      };
      const native = routes.filter(isNative);
      const agent = await this.agentRepo.findOne({
        where: { id: agentId, tenant_id: tenantId },
        select: { id: true, hosted_tools_policy: true },
      });
      if (agent?.hosted_tools_policy === 'strict') {
        if (native.length === 0) {
          throw new ThinkerError('M310', HttpStatus.BAD_REQUEST, { tools: hosted.join(', ') });
        }
        routes = native;
      } else if (native.length > 0) {
        routes = [...native, ...routes.filter((route) => !native.includes(route))];
      }
    }
    return { routes, skipped: chain.filter((route) => !routes.includes(route)) };
  }

  /** The wire format a route is called with; null when it cannot be told. */
  private async formatOf(
    route: ModelRoute,
    tenantId: string,
    apiMode: ProxyApiMode,
    body: Record<string, unknown>,
  ): Promise<EndpointFormat | null> {
    const { provider, authType, model } = route;
    try {
      const customProvider = CustomProviderService.isCustom(provider)
        ? await this.customProviderRepo.findOne({
            where: { id: CustomProviderService.extractId(provider), tenant_id: tenantId },
          })
        : null;
      const { customEndpoint, forwardModel } = resolveForwardEndpoint({
        provider,
        authType,
        model,
        customProvider,
        apiMode,
      });
      return await this.providerClient.resolveWireFormat(
        { customEndpoint, provider, authType, model: forwardModel },
        apiMode,
        body,
      );
    } catch (error) {
      this.logger.debug(`No wire format for ${provider}/${model}: ${String(error)}`);
      return null;
    }
  }
}
