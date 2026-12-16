import { RerankProxyService } from '../rerank/rerank-proxy.service';
import { ServiceProxyService } from '../services/service-proxy.service';
import { PassthroughController } from '../passthrough/passthrough.controller';
import { PassthroughService } from '../passthrough/passthrough.service';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Agent } from '../../entities/agent.entity';
import { AgentMessage } from '../../entities/agent-message.entity';
import { CustomProvider } from '../../entities/custom-provider.entity';
import { ReasoningContentCacheEntry } from '../../entities/reasoning-content-cache-entry.entity';
import { ThinkerRequest } from '../../entities/request.entity';
import { VirtualModel } from '../../entities/virtual-model.entity';
import { RoutingCoreModule } from '../routing-core/routing-core.module';
import { ModelPricesModule } from '../../model-prices/model-prices.module';
import { ModelDiscoveryModule } from '../../model-discovery/model-discovery.module';
import { NotificationsModule } from '../../notifications/notifications.module';
import { OtlpModule } from '../../otlp/otlp.module';
import { OAuthModule } from '../oauth/oauth.module';
import { ResolveModule } from '../resolve/resolve.module';
import { CustomProviderModule } from '../custom-provider/custom-provider.module';
import { VirtualModelsModule } from '../virtual-models/virtual-models.module';
import { ProxyController } from './proxy.controller';
import { ProxyService } from './proxy.service';
import { ProxyFallbackService } from './proxy-fallback.service';
import { ProviderClient } from './provider-client';
import { ProxyRateLimiter, ProxyRateLimitGuard } from './proxy-rate-limiter';
import { ProxyMessageRecorder } from './proxy-message-recorder';
import { CopilotTokenService } from './copilot-token.service';
import { ThoughtSignatureCache } from './thought-signature-cache';
import { ThinkingBlockCache } from './thinking-block-cache';
import { ReasoningContentCache } from './reasoning-content-cache';
import { ModelsDevReasoningCatalog } from './reasoning-model-catalog';
import { CodexSessionAffinity } from './codex-session-affinity';
import { ProxyExceptionFilter } from './proxy-exception.filter';
import { AttemptRecordingService } from './attempt-recording.service';
import { ModelFactsService } from './model-facts.service';
import { RouteWireFitService } from './route-wire-fit.service';
import { LiveSessionModule } from '../../live-session/live-session.module';
import { DecisionsController } from '../decisions/decisions.controller';
import { DecisionProxyService } from '../decisions/decision-proxy.service';
import { RealtimeRelayService } from '../realtime/realtime-relay.service';
import { AsyncJobsService } from '../responses-state/async-jobs.service';
import { GatewayFilesController } from '../responses-state/gateway-files.controller';
import { GatewayFilesStore } from '../responses-state/gateway-files.store';
import { GatewayStateController } from '../responses-state/gateway-state.controller';
import { JobWebhookService } from '../responses-state/job-webhook.service';
import { ResponsesSocketService } from '../responses-state/responses-socket.service';
import { ResponsesStateService } from '../responses-state/responses-state.service';
import { ResponsesStoreService } from '../responses-state/responses-store.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Agent,
      AgentMessage,
      CustomProvider,
      ReasoningContentCacheEntry,
      ThinkerRequest,
      VirtualModel,
    ]),
    RoutingCoreModule,
    ModelPricesModule,
    ModelDiscoveryModule,
    NotificationsModule,
    OtlpModule,
    OAuthModule,
    ResolveModule,
    CustomProviderModule,
    VirtualModelsModule,
    LiveSessionModule,
  ],
  controllers: [
    ProxyController,
    GatewayStateController,
    GatewayFilesController,
    DecisionsController,
    PassthroughController,
  ],
  providers: [
    ProxyService,
    ProxyFallbackService,
    ProviderClient,
    ProxyRateLimiter,
    ProxyRateLimitGuard,
    ProxyMessageRecorder,
    CopilotTokenService,
    ThoughtSignatureCache,
    ThinkingBlockCache,
    ReasoningContentCache,
    ModelsDevReasoningCatalog,
    CodexSessionAffinity,
    ProxyExceptionFilter,
    AttemptRecordingService,
    ModelFactsService,
    RouteWireFitService,
    DecisionProxyService,
    RerankProxyService,
    ServiceProxyService,
    ResponsesStoreService,
    GatewayFilesStore,
    ResponsesStateService,
    JobWebhookService,
    AsyncJobsService,
    ResponsesSocketService,
    RealtimeRelayService,
    PassthroughService,
  ],
  exports: [ProviderClient, DecisionProxyService],
})
export class ProxyModule {}
