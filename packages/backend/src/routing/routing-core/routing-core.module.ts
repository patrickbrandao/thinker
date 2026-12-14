import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { TenantProvider } from '../../entities/tenant-provider.entity';
import { AgentEnabledProvider } from '../../entities/agent-enabled-provider.entity';
import { TierAssignment } from '../../entities/tier-assignment.entity';
import { AgentModelParams } from '../../entities/agent-model-params.entity';
import { Agent } from '../../entities/agent.entity';
import { Tenant } from '../../entities/tenant.entity';
import { AgentMessage } from '../../entities/agent-message.entity';
import { CustomProvider } from '../../entities/custom-provider.entity';
import { VirtualModel } from '../../entities/virtual-model.entity';
import { ModelPricesModule } from '../../model-prices/model-prices.module';
import { ModelDiscoveryModule } from '../../model-discovery/model-discovery.module';
import { ProviderService } from './provider.service';
import { TierService } from './tier.service';
import { ProviderKeyService } from './provider-key.service';
import { RoutingCacheService } from './routing-cache.service';
import { RoutingInvalidationService } from './routing-invalidation.service';
import { ResolveAgentService } from './resolve-agent.service';
import { AgentModelParamsService } from './agent-model-params.service';
import { ProviderParamSpecService } from './provider-param-spec.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      TenantProvider,
      AgentEnabledProvider,
      TierAssignment,
      AgentModelParams,
      Agent,
      Tenant,
      AgentMessage,
      VirtualModel,
      CustomProvider,
    ]),
    ModelPricesModule,
    ModelDiscoveryModule,
  ],
  providers: [
    ProviderService,
    TierService,
    ProviderKeyService,
    RoutingCacheService,
    RoutingInvalidationService,
    ResolveAgentService,
    AgentModelParamsService,
    ProviderParamSpecService,
  ],
  exports: [
    TypeOrmModule,
    ProviderService,
    TierService,
    ProviderKeyService,
    RoutingCacheService,
    RoutingInvalidationService,
    ResolveAgentService,
    AgentModelParamsService,
    ProviderParamSpecService,
  ],
})
export class RoutingCoreModule {}
