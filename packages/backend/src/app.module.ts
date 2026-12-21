import { Module } from '@nestjs/common';
import { AlertsModule } from './alerts/alerts.module';
import { APP_GUARD } from '@nestjs/core';
import { RolesGuard } from './common/guards/roles.guard';
import { OrganizationsModule } from './organizations/organizations.module';
import { ConsoleModule } from './console/console.module';
import { CacheModule } from '@nestjs/cache-manager';
import { ConfigModule } from '@nestjs/config';
import { ServeStaticModule } from '@nestjs/serve-static';
import { ThrottlerModule, ThrottlerGuard } from '@nestjs/throttler';
import { TypeOrmModule } from '@nestjs/typeorm';
import { appConfig } from './config/app.config';
import { resolveFrontendDir } from './common/utils/frontend-path';
import { DASHBOARD_CACHE_TTL_MS } from './common/constants/cache.constants';
import { buildDashboardCacheStore } from './common/cache/dashboard-cache.factory';
import { ApiKeyGuard } from './common/guards/api-key.guard';
import { ApiKey } from './entities/api-key.entity';
import { SessionGuard } from './auth/session.guard';
import { DatabaseModule } from './database/database.module';
import { BackfillModule } from './database/backfills/backfill.module';
import { QuotaModule } from './quota/quota.module';
import { InstanceSettingsModule } from './instance-settings/instance-settings.module';
import { AuthModule } from './auth/auth.module';
import { HealthModule } from './health/health.module';
import { MetricsModule } from './metrics/metrics.module';
import { AnalyticsModule } from './analytics/analytics.module';
import { OtlpModule } from './otlp/otlp.module';
import { ModelPricesModule } from './model-prices/model-prices.module';
import { NotificationsModule } from './notifications/notifications.module';
import { RoutingModule } from './routing/routing.module';
import { PlaygroundModule } from './playground/playground.module';
import { CommonModule } from './common/common.module';
import { SseModule } from './sse/sse.module';
import { LiveSessionModule } from './live-session/live-session.module';
import { SetupModule } from './setup/setup.module';
import { McpModule } from './mcp/mcp.module';
import { TriggersModule } from './triggers/triggers.module';
import { ProxyServersModule } from './proxy-servers/proxy-servers.module';
import { IpPrefixesModule } from './ip-prefixes/ip-prefixes.module';
import { mcpAvailability } from './auth/mcp-availability';

const frontendPath = resolveFrontendDir();
const ONE_YEAR_S = 365 * 24 * 60 * 60;
const serveStaticImports = frontendPath
  ? [
      ServeStaticModule.forRoot({
        rootPath: frontendPath,
        renderPath: '/__serve_static_never_match',
        exclude: ['/api/{*path}', '/v1/{*path}'],
        serveStaticOptions: {
          maxAge: ONE_YEAR_S * 1000,
          immutable: true,
          setHeaders: (res: { setHeader: (name: string, value: string) => void }, path: string) => {
            // index.html must never be cached (SPA entry point)
            if (path.endsWith('.html') || path.endsWith('/index.html')) {
              res.setHeader('Cache-Control', 'no-cache');
            }
          },
        },
      }),
    ]
  : [];

// The remote MCP server is off on installs whose origin cannot carry an MCP
// resource, and on installs that set MCP_ENABLED=false. Leaving the module
// unregistered means `/api/v1/mcp` does not exist rather than answering an
// unauthenticated 401 that no client could ever satisfy — the OAuth
// authorization server behind it is not running either.
const mcpImports = mcpAvailability().enabled ? [McpModule] : [];

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, load: [appConfig] }),
    CacheModule.register({
      isGlobal: true,
      ttl: DASHBOARD_CACHE_TTL_MS,
      stores: [buildDashboardCacheStore()],
    }),
    ...serveStaticImports,
    ThrottlerModule.forRoot([
      {
        ttl: Number(process.env['THROTTLE_TTL'] ?? 60000),
        limit: Number(process.env['THROTTLE_LIMIT'] ?? 100),
      },
    ]),
    CommonModule,
    DatabaseModule,
    TypeOrmModule.forFeature([ApiKey]),
    AuthModule,
    HealthModule,
    MetricsModule,
    AnalyticsModule,
    OtlpModule,
    ModelPricesModule,
    NotificationsModule,
    ProxyServersModule,
    IpPrefixesModule,
    TriggersModule,
    RoutingModule,
    PlaygroundModule,
    SseModule,
    LiveSessionModule,
    SetupModule,
    OrganizationsModule,
    ConsoleModule,
    AlertsModule,
    BackfillModule,
    QuotaModule,
    InstanceSettingsModule,
    ...mcpImports,
  ],
  providers: [
    { provide: APP_GUARD, useClass: SessionGuard },
    { provide: APP_GUARD, useClass: ApiKeyGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
    { provide: APP_GUARD, useClass: ThrottlerGuard },
  ],
})
export class AppModule {}
