import { Module } from '@nestjs/common';
import { RouteModelParamsModule } from './model-params/route-model-params.module';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ModelPricesModule } from '../model-prices/model-prices.module';
import { ModelDiscoveryModule } from '../model-discovery/model-discovery.module';
import { OtlpModule } from '../otlp/otlp.module';
import { RoutingCoreModule } from './routing-core/routing-core.module';
import { ClaudeCodeGatewayController } from './client-login/claude-code-gateway.controller';
import {
  ClientLoginController,
  ClientOAuthController,
} from './client-login/client-login.controller';
import { ClientLoginService } from './client-login/client-login.service';
import { HarnessLogin } from '../entities/harness-login.entity';
import { ProxyModule } from './proxy/proxy.module';
import { OAuthModule } from './oauth/oauth.module';
import { CustomProviderModule } from './custom-provider/custom-provider.module';
import { ResolveModule } from './resolve/resolve.module';
import { VirtualModelsModule } from './virtual-models/virtual-models.module';
import { ProviderController } from './provider.controller';
import { TierController } from './tier.controller';
import { ModelController } from './model.controller';
import { CopilotController } from './oauth/copilot/copilot.controller';
import { ModelParamsController } from './model-params.controller';
import { TenantProvidersController } from './tenant-providers.controller';
import { AgentEnabledProvidersController } from './agent-enabled-providers.controller';
import { OllamaSyncService } from '../database/ollama-sync.service';
import { NotificationsModule } from '../notifications/notifications.module';
import { OrganizationsModule } from '../organizations/organizations.module';
import { TenantProvider } from '../entities/tenant-provider.entity';
import { AgentEnabledProvider } from '../entities/agent-enabled-provider.entity';
import { Agent } from '../entities/agent.entity';
import { AgentMessage } from '../entities/agent-message.entity';
import { Tenant } from '../entities/tenant.entity';
import { TierAssignment } from '../entities/tier-assignment.entity';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      TenantProvider,
      AgentEnabledProvider,
      Agent,
      HarnessLogin,
      AgentMessage,
      Tenant,
      TierAssignment,
    ]),
    RoutingCoreModule,
    ModelPricesModule,
    ModelDiscoveryModule,
    NotificationsModule,
    OtlpModule,
    ProxyModule,
    OAuthModule,
    CustomProviderModule,
    ResolveModule,
    VirtualModelsModule,
    RouteModelParamsModule,
    OrganizationsModule,
  ],
  controllers: [
    ProviderController,
    TierController,
    ModelController,
    CopilotController,
    ModelParamsController,
    TenantProvidersController,
    AgentEnabledProvidersController,
    ClientLoginController,
    ClientOAuthController,
    ClaudeCodeGatewayController,
  ],
  providers: [OllamaSyncService, ClientLoginService],
  exports: [RoutingCoreModule, CustomProviderModule, OAuthModule],
})
export class RoutingModule {}
