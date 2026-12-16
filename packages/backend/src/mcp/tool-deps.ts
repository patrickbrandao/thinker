import { DataSource, Repository } from 'typeorm';
import { TenantProvider } from '../entities/tenant-provider.entity';
import { AgentEnabledProvider } from '../entities/agent-enabled-provider.entity';
import { Agent } from '../entities/agent.entity';
import { TenantCacheService } from '../common/services/tenant-cache.service';
import { AgentListCacheService } from '../common/services/agent-list-cache.service';
import { IngestEventBusService } from '../common/services/ingest-event-bus.service';
import { AgentRecordingConfigService } from '../common/services/agent-recording-config.service';
import { TimeseriesQueriesService } from '../analytics/services/timeseries-queries.service';
import { AgentLifecycleService } from '../analytics/services/agent-lifecycle.service';
import { MessagesQueryService } from '../analytics/services/messages-query.service';
import { ApiKeyGeneratorService } from '../otlp/services/api-key.service';
import { ProviderService } from '../routing/routing-core/provider.service';
import { TierService } from '../routing/routing-core/tier.service';
import { ResolveAgentService } from '../routing/routing-core/resolve-agent.service';
import { CustomProviderService } from '../routing/custom-provider/custom-provider.service';
import { RouteModelParamsService } from '../routing/model-params/route-model-params.service';
import { VirtualModelService } from '../routing/virtual-models/virtual-model.service';
import { GlobalVirtualModelService } from '../routing/virtual-models/global-virtual-model.service';
import { ModelDiscoveryService } from '../model-discovery/model-discovery.service';
import { PricingSyncService } from '../database/pricing-sync.service';
import { ModelPricesService } from '../model-prices/model-prices.service';
import { SystemEventsService } from '../common/services/system-events.service';
import { TriggerSignalService } from '../common/services/trigger-signal.service';

/**
 * The Thinker services the MCP tools call. Injected once and closed over by the
 * per-request server, so a tool reaches the exact behaviour the dashboard and
 * CLI do — this is the mutualization seam, and it is why no tool speaks HTTP.
 */
export interface McpToolDeps {
  dataSource: DataSource;
  tenantCache: TenantCacheService;
  agentListCache: AgentListCacheService;
  eventBus: IngestEventBusService;
  recording: AgentRecordingConfigService;
  timeseries: TimeseriesQueriesService;
  lifecycle: AgentLifecycleService;
  apiKeys: ApiKeyGeneratorService;
  messages: MessagesQueryService;
  providers: ProviderService;
  tiers: TierService;
  resolveAgent: ResolveAgentService;
  virtualModels: VirtualModelService;
  globalVirtualModels: GlobalVirtualModelService;
  customProviders: CustomProviderService;
  routeModelParams: RouteModelParamsService;
  modelDiscovery: ModelDiscoveryService;
  pricingSync: PricingSyncService;
  modelPrices: ModelPricesService;
  tenantProviderRepo: Repository<TenantProvider>;
  agentEnabledProviderRepo: Repository<AgentEnabledProvider>;
  agentRepo: Repository<Agent>;
  systemEvents?: SystemEventsService;
  triggerSignals?: TriggerSignalService;
}
