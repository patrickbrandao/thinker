// Same UTC clock as main.ts (#58): first, before any Date exists.
import '../src/common/utils/pin-utc';
import { Test, TestingModule } from '@nestjs/testing';
import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  INestApplication,
  Injectable,
  ModuleMetadata,
  UnauthorizedException,
  ValidationPipe,
} from '@nestjs/common';
import { APP_GUARD, Reflector } from '@nestjs/core';
import { CacheModule } from '@nestjs/cache-manager';
import { ConfigModule } from '@nestjs/config';
import { TypeOrmModule, TypeOrmModuleOptions } from '@nestjs/typeorm';
import { ThrottlerModule } from '@nestjs/throttler';
import { DataSource } from 'typeorm';
import { RequestWithTenantContext } from '../src/common/decorators/tenant-context.decorator';
import { appConfig } from '../src/config/app.config';
import { IS_PUBLIC_KEY } from '../src/common/decorators/public.decorator';
import { hashKey, keyPrefix } from '../src/common/utils/hash.util';
import { INVALID_WHERE_VALUES_BEHAVIOR } from '../src/database/data-source-definitions';
import { pinSessionTimeZoneToUtc } from '../src/common/utils/utc-clock';
import { AgentMessage } from '../src/entities/agent-message.entity';
import { ProviderAttemptRecording } from '../src/entities/provider-attempt-recording.entity';
import { ThinkerRequest } from '../src/entities/request.entity';
import { ApiKey } from '../src/entities/api-key.entity';
import { Tenant } from '../src/entities/tenant.entity';
import { OrganizationMember, OrganizationRole } from '../src/entities/organization-member.entity';
import { RolesGuard } from '../src/common/guards/roles.guard';
import { OrganizationsModule } from '../src/organizations/organizations.module';
import { ConsoleModule } from '../src/console/console.module';
import { UserProfile } from '../src/entities/user-profile.entity';
import { Agent } from '../src/entities/agent.entity';
import { AgentApiKey } from '../src/entities/agent-api-key.entity';
import { NotificationRule } from '../src/entities/notification-rule.entity';
import { NotificationLog } from '../src/entities/notification-log.entity';
import { TenantProvider } from '../src/entities/tenant-provider.entity';
import { TierAssignment } from '../src/entities/tier-assignment.entity';
import { CustomProvider } from '../src/entities/custom-provider.entity';
import { EmailProviderConfig } from '../src/entities/email-provider-config.entity';
import { VirtualModel } from '../src/entities/virtual-model.entity';
import { GlobalVirtualModel } from '../src/entities/global-virtual-model.entity';
import { AgentModelParams } from '../src/entities/agent-model-params.entity';
import { PlaygroundRun } from '../src/entities/playground-run.entity';
import { PlaygroundColumn } from '../src/entities/playground-column.entity';
import { ReasoningContentCacheEntry } from '../src/entities/reasoning-content-cache-entry.entity';
import { AgentEnabledProvider } from '../src/entities/agent-enabled-provider.entity';
import { BackfillState } from '../src/entities/backfill-state.entity';
import { InstanceSetting } from '../src/entities/instance-setting.entity';
import { InvalidKeyRequest } from '../src/entities/invalid-key-request.entity';
import { CliAuthCode } from '../src/entities/cli-auth-code.entity';
import { StoredResponse } from '../src/entities/stored-response.entity';
import {
  GatewayConversation,
  GatewayConversationItem,
} from '../src/entities/gateway-conversation.entity';
import { GatewayFile } from '../src/entities/gateway-file.entity';
import { HarnessLogin } from '../src/entities/harness-login.entity';
import {
  AgentTrigger,
  Trigger,
  TriggerEvent,
  TriggerEventLog,
} from '../src/entities/trigger.entity';
import {
  ProxyAssignment,
  ProxyBinding,
  ProxyLog,
  ProxyProfile,
  ProxyProfileLine,
  ProxyServer,
  ProxyUsageDaily,
} from '../src/entities/proxy-server.entity';
import { AgentApiKeyIpPrefixList, IpPrefixList } from '../src/entities/ip-prefix-list.entity';
import { TopologyPosition } from '../src/entities/topology-position.entity';
import { AuthModule } from '../src/auth/auth.module';
import { HealthModule } from '../src/health/health.module';
import { AnalyticsModule } from '../src/analytics/analytics.module';
import { OtlpModule } from '../src/otlp/otlp.module';
import { NotificationsModule } from '../src/notifications/notifications.module';
import { ModelPricesModule } from '../src/model-prices/model-prices.module';
import { ModelPricingCacheService } from '../src/model-prices/model-pricing-cache.service';
import { RoutingModule } from '../src/routing/routing.module';
import { PlaygroundModule } from '../src/playground/playground.module';
import { CommonModule } from '../src/common/common.module';
import { SetupModule } from '../src/setup/setup.module';
import { ProviderModelFetcherService } from '../src/model-discovery/provider-model-fetcher.service';
import { resolveE2eDatabaseUrl } from './e2e-db-guard';
import { listenOnLoopback } from './loopback';

export const TEST_USER_ID = 'test-user-001';
export const TEST_API_KEY = 'test-api-key-001';
export const TEST_TENANT_ID = 'test-tenant-001';
export const TEST_AGENT_ID = 'test-agent-001';
export const TEST_OTLP_KEY = 'thk_test-otlp-key-001';

const entities = [
  OrganizationMember,
  UserProfile,
  AgentMessage,
  ThinkerRequest,
  ProviderAttemptRecording,
  ApiKey,
  Tenant,
  Agent,
  AgentApiKey,
  NotificationRule,
  NotificationLog,
  TenantProvider,
  TierAssignment,
  CustomProvider,
  EmailProviderConfig,
  VirtualModel,
  GlobalVirtualModel,
  AgentModelParams,
  PlaygroundRun,
  PlaygroundColumn,
  ReasoningContentCacheEntry,
  AgentEnabledProvider,
  BackfillState,
  InstanceSetting,
  InvalidKeyRequest,
  CliAuthCode,
  Trigger,
  AgentTrigger,
  TriggerEvent,
  TriggerEventLog,
  StoredResponse,
  GatewayConversation,
  GatewayConversationItem,
  GatewayFile,
  HarnessLogin,
  ProxyServer,
  ProxyBinding,
  ProxyProfile,
  ProxyProfileLine,
  ProxyAssignment,
  ProxyLog,
  ProxyUsageDaily,
  TopologyPosition,
  IpPrefixList,
  AgentApiKeyIpPrefixList,
];
const OPENROUTER_MODELS_URL = 'https://openrouter.ai/api/v1/models';
const MODELS_DEV_URL = 'https://models.dev/api.json';
const OPENROUTER_MODELS_FIXTURE = {
  data: [
    {
      id: 'openai/gpt-4o',
      name: 'OpenAI: GPT-4o',
      context_length: 128000,
      architecture: {
        input_modalities: ['text'],
        output_modalities: ['text'],
      },
      pricing: {
        prompt: '0.0000025',
        completion: '0.00001',
      },
    },
    {
      id: 'openai/gpt-4o-mini',
      name: 'OpenAI: GPT-4o Mini',
      context_length: 128000,
      architecture: {
        input_modalities: ['text'],
        output_modalities: ['text'],
      },
      pricing: {
        prompt: '0.00000015',
        completion: '0.0000006',
      },
    },
    {
      id: 'anthropic/claude-opus-4-6',
      name: 'Anthropic: Claude Opus 4.6',
      context_length: 200000,
      architecture: {
        input_modalities: ['text'],
        output_modalities: ['text'],
      },
      pricing: {
        prompt: '0.000015',
        completion: '0.000075',
      },
    },
    {
      id: 'z-ai/glm-5',
      name: 'Z.ai: GLM-5',
      context_length: 128000,
      architecture: {
        input_modalities: ['text'],
        output_modalities: ['text'],
      },
      pricing: {
        prompt: '0.000002',
        completion: '0.000008',
      },
    },
  ],
} as const;

export interface CreateTestAppOptions {
  /** Extra modules mounted next to the default set (e.g. a module the helper does not import). */
  extraImports?: NonNullable<ModuleMetadata['imports']>;
  configureApp?: (app: INestApplication) => void;
  dropSchema?: boolean;
  seed?: boolean;
}

function buildTypeOrmConfig(options: CreateTestAppOptions): TypeOrmModuleOptions {
  return {
    type: 'postgres' as const,
    url: resolveE2eDatabaseUrl(),
    entities,
    synchronize: true,
    dropSchema: options.dropSchema ?? true,
    logging: false,
    invalidWhereValuesBehavior: INVALID_WHERE_VALUES_BEHAVIOR,
    // Sessions in UTC, like database.module (#58).
    extra: { onConnect: pinSessionTimeZoneToUtc },
  };
}

/**
 * Mimics the production SessionGuard contract: authenticates the request and
 * attaches both `request.user` and the tenant context that @TenantCtx()
 * controllers read. The tenant is resolved through `tenants.owner_user_id` —
 * the same (and only) user→tenant link production resolution uses.
 *
 * Tests exercising multiple users can impersonate another user by setting the
 * `x-test-user-id` header alongside `x-api-key`.
 */
@Injectable()
class MockSessionGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly dataSource: DataSource,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const request = context.switchToHttp().getRequest();
    const apiKey = request.headers['x-api-key'];
    if (!apiKey) {
      throw new UnauthorizedException('Authentication required');
    }

    const userId =
      typeof request.headers['x-test-user-id'] === 'string'
        ? (request.headers['x-test-user-id'] as string)
        : TEST_USER_ID;

    request.user = { id: userId, email: 'test@test.com', name: 'Test' };
    request.session = { id: 'test-session', userId };
    // Production's SessionGuard/ApiKeyGuard stamp how the caller authenticated;
    // session-only endpoints read it. Tests impersonate API-key auth with the
    // `x-test-auth-method` header.
    request.authMethod =
      typeof request.headers['x-test-auth-method'] === 'string'
        ? request.headers['x-test-auth-method']
        : 'session';

    // Same resolution as TenantCacheService.resolveAccess (ADR 0006), without
    // its cache: tests create organizations on the fly. Fixtures that only set
    // tenants.owner_user_id still resolve, as that tenant's owner.
    const header = request.headers['x-thinker-organization'];
    const requested = typeof header === 'string' && header ? header : null;
    const memberships: Array<{ tenant_id: string; role: OrganizationRole }> =
      await this.dataSource.query(
        `SELECT m.tenant_id, m.role FROM organization_members m
           JOIN tenants t ON t.id = m.tenant_id AND t.is_active
          WHERE m.user_id = $1 ORDER BY m.created_at ASC`,
        [userId],
      );
    const legacy: Array<{ id: string }> = await this.dataSource.query(
      `SELECT id FROM tenants WHERE owner_user_id = $1 AND is_active LIMIT 1`,
      [userId],
    );
    if (legacy[0] && !memberships.some((m) => m.tenant_id === legacy[0].id)) {
      memberships.push({ tenant_id: legacy[0].id, role: 'owner' });
    }
    const [profile]: Array<{
      is_instance_admin: boolean;
      must_change_password: boolean;
      active_tenant_id: string | null;
    }> = await this.dataSource.query(`SELECT * FROM user_profiles WHERE user_id = $1`, [userId]);
    const isInstanceAdmin = profile?.is_instance_admin ?? false;
    const wanted = requested ?? profile?.active_tenant_id ?? null;
    let chosen = memberships.find((m) => m.tenant_id === wanted);
    if (!chosen && wanted && isInstanceAdmin) chosen = { tenant_id: wanted, role: 'owner' };
    if (!chosen && requested) {
      throw new ForbiddenException({ message: 'Not a member', code: 'not_a_member' });
    }
    chosen ??= memberships[0];
    (request as RequestWithTenantContext).tenantContext = {
      tenantId: chosen?.tenant_id ?? null,
      userId,
      role: chosen?.role ?? null,
      isInstanceAdmin,
      mustChangePassword: profile?.must_change_password ?? false,
    };
    const path = String(request.originalUrl ?? request.url ?? '').split('?')[0];
    if (profile?.must_change_password && !/^\/api\/v1\/me(\/password)?\/?$/.test(path)) {
      throw new ForbiddenException({
        message: 'Change your temporary password before continuing.',
        code: 'password_change_required',
      });
    }
    return true;
  }
}

export async function createTestApp(options: CreateTestAppOptions = {}): Promise<INestApplication> {
  process.env['API_KEY'] = TEST_API_KEY;
  process.env['NODE_ENV'] = 'test';
  process.env['BETTER_AUTH_SECRET'] =
    process.env['BETTER_AUTH_SECRET'] ?? 'test-secret-for-e2e-at-least-32chars!!';
  const restoreFetch = stubCatalogFetch();

  try {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, load: [appConfig] }),
        CacheModule.register({ isGlobal: true, ttl: 5000 }),
        ThrottlerModule.forRoot([{ ttl: 60000, limit: 1000 }]),
        TypeOrmModule.forRoot(buildTypeOrmConfig(options)),
        TypeOrmModule.forFeature(entities),
        CommonModule,
        AuthModule,
        HealthModule,
        AnalyticsModule,
        OtlpModule,
        NotificationsModule,
        ModelPricesModule,
        RoutingModule,
        PlaygroundModule,
        SetupModule,
        OrganizationsModule,
        ConsoleModule,
        ...(options.extraImports ?? []),
      ],
      providers: [
        { provide: APP_GUARD, useClass: MockSessionGuard },
        { provide: APP_GUARD, useClass: RolesGuard },
      ],
    })
      // Provider-connect tests use fake credentials. Keep model discovery
      // deterministic instead of waiting on live provider APIs to reject them.
      .overrideProvider(ProviderModelFetcherService)
      .useValue({ fetch: async () => [] })
      .compile();

    const app = moduleFixture.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        transform: true,
        whitelist: true,
        // Mirror the global pipe in main.ts so E2E exercises the real
        // strict-DTO behavior (unknown fields → 400, not silently stripped).
        forbidNonWhitelisted: true,
      }),
    );
    options.configureApp?.(app);
    // Listen on 127.0.0.1 up front instead of letting supertest re-listen on
    // the wildcard address per request: on macOS that port can belong to
    // another process's 127.0.0.1 listener, which then answers (#62). See
    // test/loopback.ts.
    await listenOnLoopback(app);

    const ds = app.get(DataSource);
    const now = new Date().toISOString().replace('T', ' ').replace('Z', '').slice(0, 19);

    if (options.seed !== false) {
      // Seed test tenant (owner_user_id is the ONLY user→tenant link), agent,
      // API key and OTLP key (hashed)
      await ds.query(
        `INSERT INTO tenants (id, name, owner_user_id, organization_name, is_active, created_at, updated_at) VALUES ($1,$2,$3,$4,true,$5,$6)`,
        [TEST_TENANT_ID, TEST_USER_ID, TEST_USER_ID, 'Test Org', now, now],
      );
      await ds.query(
        `INSERT INTO api_keys (id, key, key_hash, key_prefix, tenant_id, created_by_user_id, name, created_at) VALUES ($1, NULL, $2, $3, $4, $5, $6, $7)`,
        [
          'test-key-id',
          hashKey(TEST_API_KEY),
          keyPrefix(TEST_API_KEY),
          TEST_TENANT_ID,
          TEST_USER_ID,
          'Test Key',
          now,
        ],
      );
      await ds.query(
        `INSERT INTO agents (id, name, display_name, description, is_active, tenant_id, created_at, updated_at) VALUES ($1,$2,$3,$4,true,$5,$6,$7)`,
        [TEST_AGENT_ID, 'test-agent', 'Test Agent', 'Test agent', TEST_TENANT_ID, now, now],
      );
      await ds.query(
        `INSERT INTO agent_api_keys (id, key, key_hash, key_prefix, label, tenant_id, agent_id, is_active, is_primary, created_at) VALUES ($1, NULL, $2, $3, $4, $5, $6, true, true, $7)`,
        [
          'test-otlp-key-id',
          hashKey(TEST_OTLP_KEY),
          keyPrefix(TEST_OTLP_KEY),
          'Test OTLP Key',
          TEST_TENANT_ID,
          TEST_AGENT_ID,
          now,
        ],
      );
    }

    // Reload pricing cache from deterministic fixture data to keep e2e startup fast.
    const pricingCache = app.get(ModelPricingCacheService);
    await pricingCache.reload();

    return app;
  } finally {
    restoreFetch();
  }
}

/**
 * Persistent stub for provider model-discovery calls. Provider connects run
 * live discovery against the provider's real /models API with the spec's fake
 * key; on a healthy network that is an instant 401, but a degraded network
 * turns every connect into a multi-second hang and times the suite out.
 * Answering the 401 locally keeps the exact same code path (discovery falls
 * back to the OpenRouter fixture) while making it deterministic.
 *
 * Install after createTestApp() and restore in afterAll.
 */
export function stubProviderDiscoveryFetch(): () => void {
  const originalFetch = global.fetch;
  const DISCOVERY_HOSTS = ['api.openai.com', 'api.anthropic.com'];

  global.fetch = (async (
    input: Parameters<typeof fetch>[0],
    init?: Parameters<typeof fetch>[1],
  ): Promise<Response> => {
    const url = getFetchUrl(input);
    if (DISCOVERY_HOSTS.some((host) => url.includes(host))) {
      return new Response(
        JSON.stringify({
          error: { message: 'Incorrect API key provided', type: 'invalid_request_error' },
        }),
        { status: 401, headers: { 'Content-Type': 'application/json' } },
      );
    }
    return originalFetch(input, init);
  }) as typeof fetch;

  return () => {
    global.fetch = originalFetch;
  };
}

/**
 * Answers the ADR 0003 catalog fetches the app makes at boot (OpenRouter
 * pricing, models.dev) from fixtures, so no e2e touches the internet (#114).
 * models.dev gets an empty catalog: that is the offline state every spec
 * already works with; a spec that needs entries stubs its own.
 */
function stubCatalogFetch(): () => void {
  const originalFetch = global.fetch;

  global.fetch = (async (
    input: Parameters<typeof fetch>[0],
    init?: Parameters<typeof fetch>[1],
  ): Promise<Response> => {
    const url = getFetchUrl(input);
    if (url === OPENROUTER_MODELS_URL) {
      return new Response(JSON.stringify(OPENROUTER_MODELS_FIXTURE), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url === MODELS_DEV_URL) {
      return new Response('{}', {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return originalFetch(input, init);
  }) as typeof fetch;

  return () => {
    global.fetch = originalFetch;
  };
}

function getFetchUrl(input: Parameters<typeof fetch>[0]): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.toString();
  return input.url;
}
