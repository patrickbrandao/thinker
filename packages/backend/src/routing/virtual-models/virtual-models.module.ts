import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { VirtualModel } from '../../entities/virtual-model.entity';
import { GlobalVirtualModel } from '../../entities/global-virtual-model.entity';
import { GlobalVirtualModelService } from './global-virtual-model.service';
import {
  GlobalVirtualModelController,
  GlobalVirtualModelLinkController,
} from './global-virtual-model.controller';
import { AgentModelParams } from '../../entities/agent-model-params.entity';
import { Agent } from '../../entities/agent.entity';
import { TenantProvider } from '../../entities/tenant-provider.entity';
import { ModelDiscoveryModule } from '../../model-discovery/model-discovery.module';
import { ModelPricesModule } from '../../model-prices/model-prices.module';
import { RoutingCoreModule } from '../routing-core/routing-core.module';
import { VirtualModelService } from './virtual-model.service';
import { VirtualModelController } from './virtual-model.controller';
import { ModelListRoutingService } from './model-list-routing.service';
import { ModelListController } from './model-list.controller';
import { RouteStatusService } from '../route-status/route-status.service';
import { RouteStatusController } from '../route-status/route-status.controller';
import { RouteImpactService } from '../route-status/route-impact.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      VirtualModel,
      GlobalVirtualModel,
      AgentModelParams,
      Agent,
      TenantProvider,
    ]),
    ModelDiscoveryModule,
    ModelPricesModule,
    RoutingCoreModule,
  ],
  providers: [
    VirtualModelService,
    GlobalVirtualModelService,
    ModelListRoutingService,
    RouteStatusService,
    RouteImpactService,
  ],
  controllers: [
    VirtualModelController,
    GlobalVirtualModelController,
    GlobalVirtualModelLinkController,
    ModelListController,
    RouteStatusController,
  ],
  exports: [
    VirtualModelService,
    GlobalVirtualModelService,
    ModelListRoutingService,
    RouteStatusService,
  ],
})
export class VirtualModelsModule {}
