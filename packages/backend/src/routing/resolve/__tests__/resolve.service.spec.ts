import type { ModelRoute } from 'thinker-shared';
import { ResolveService } from '../resolve.service';
import type { TierAssignment } from '../../../entities/tier-assignment.entity';
import type { TierService } from '../../routing-core/tier.service';
import type { ProviderKeyService } from '../../routing-core/provider-key.service';
import type { RoutingCacheService } from '../../routing-core/routing-cache.service';
import type { VirtualModelService } from '../../virtual-models/virtual-model.service';
import type { ModelDiscoveryService } from '../../../model-discovery/model-discovery.service';

const route = (provider: string, authType: ModelRoute['authType'], model: string): ModelRoute => ({
  provider,
  authType,
  model,
});

describe('ResolveService', () => {
  let tierService: jest.Mocked<Pick<TierService, 'getTiers'>>;
  let providerKeyService: jest.Mocked<
    Pick<
      ProviderKeyService,
      | 'isModelAvailable'
      | 'isRouteAvailable'
      | 'hasActiveProvider'
      | 'getAuthType'
      | 'getDefaultKeyLabel'
      | 'hasRouteCredentials'
    >
  >;
  let discoveryService: jest.Mocked<
    Pick<
      ModelDiscoveryService,
      | 'getModelForAgent'
      | 'getModelsForAgent'
      | 'invalidate'
      | 'invalidateTenant'
      | 'onLocalServerChanged'
    >
  >;
  let routingCache: {
    addInvalidationListener: jest.Mock;
    addTenantInvalidationListener: jest.Mock;
  };
  let svc: ResolveService;

  beforeEach(() => {
    jest.clearAllMocks();
    tierService = { getTiers: jest.fn().mockResolvedValue([]) };
    providerKeyService = {
      isModelAvailable: jest.fn().mockResolvedValue(true),
      isRouteAvailable: jest.fn().mockResolvedValue(true),
      hasActiveProvider: jest.fn().mockResolvedValue(true),
      getAuthType: jest.fn().mockResolvedValue('api_key'),
      // Default to undefined so resolved routes carry no `keyLabel` unless a
      // test explicitly sets one — keeps assertions on legacy route shapes
      // (no keyLabel) passing.
      getDefaultKeyLabel: jest.fn().mockResolvedValue(undefined),
      hasRouteCredentials: jest.fn().mockResolvedValue(true),
    };
    discoveryService = {
      getModelForAgent: jest.fn().mockResolvedValue(null),
      getModelsForAgent: jest.fn().mockResolvedValue([]),
      invalidate: jest.fn(),
      invalidateTenant: jest.fn(),
      onLocalServerChanged: jest.fn(),
    };
    routingCache = { addInvalidationListener: jest.fn(), addTenantInvalidationListener: jest.fn() };

    svc = new ResolveService(
      tierService as unknown as TierService,
      providerKeyService as unknown as ProviderKeyService,
      discoveryService as unknown as ModelDiscoveryService,
      routingCache as unknown as RoutingCacheService,
      { list: jest.fn().mockResolvedValue([]) } as unknown as VirtualModelService,
    );
  });

  describe('discovery cache invalidation bridge', () => {
    it('registers a routing-cache listener that invalidates the discovery cache', () => {
      expect(routingCache.addInvalidationListener).toHaveBeenCalledTimes(1);
      const listener = routingCache.addInvalidationListener.mock.calls[0][0] as (
        agentId: string,
      ) => void;

      listener('agent-42');

      expect(discoveryService.invalidate).toHaveBeenCalledWith('agent-42');
    });

    it('registers a tenant listener that drops the discovery cache tenant-wide', () => {
      expect(routingCache.addTenantInvalidationListener).toHaveBeenCalledTimes(1);
      const listener = routingCache.addTenantInvalidationListener.mock.calls[0][0] as (
        tenantId: string,
      ) => void;

      listener('tenant-42');

      expect(discoveryService.invalidateTenant).toHaveBeenCalledWith('tenant-42');
    });
  });

  describe('resolveAuto — Default tier', () => {
    it('returns the default tier route', async () => {
      tierService.getTiers.mockResolvedValue([
        {
          tier: 'default',
          override_route: route('openai', 'api_key', 'gpt-4o-mini'),
          auto_assigned_route: null,
          fallback_routes: null,
        } as TierAssignment,
      ]);

      const result = await svc.resolveAuto('agent-1', 'user-1');
      expect(result.tier).toBe('default');
      expect(result.reason).toBe('default');
      expect(result.route).toEqual(route('openai', 'api_key', 'gpt-4o-mini'));
    });

    // #2494: a legacy auto_assigned_route pointing at a provider the agent no
    // longer has connected must not resolve. The proxy would otherwise emit an
    // M100 naming that unconfigured provider; a null route yields the neutral
    // "no providers configured" (M101) instead.
    it('drops an unavailable auto_assigned_route so no route is returned', async () => {
      tierService.getTiers.mockResolvedValue([
        {
          tier: 'default',
          override_route: null,
          auto_assigned_route: route('opencode-go', 'api_key', 'glm-5.2'),
          fallback_routes: null,
        } as TierAssignment,
      ]);
      providerKeyService.hasRouteCredentials.mockResolvedValue(false);

      const result = await svc.resolveAuto('agent-1', 'user-1');
      expect(result.tier).toBe('default');
      expect(result.route).toBeNull();
      expect(result.fallback_routes).toBeNull();
      expect(providerKeyService.isRouteAvailable).not.toHaveBeenCalled();
    });

    // A pinned override whose model the connection no longer offers must name
    // itself so the proxy can return M302, not the neutral "no providers
    // configured" M101. The flag only applies while the connection still exists.
    it('flags the unavailable override model when its connection exists', async () => {
      const override = route('openai', 'subscription', 'gpt-6-astra');
      tierService.getTiers.mockResolvedValue([
        {
          tier: 'default',
          override_route: override,
          auto_assigned_route: null,
          fallback_routes: null,
        } as unknown as TierAssignment,
      ]);
      providerKeyService.isRouteAvailable.mockResolvedValue(false);
      providerKeyService.hasRouteCredentials.mockImplementation(
        async (_tenant, r: ModelRoute) => r === override,
      );

      const result = await svc.resolveAuto('agent-1', 'user-1');
      expect(result.route).toBeNull();
      expect(result.override_model_unavailable).toBe('gpt-6-astra');
    });

    it('keeps the neutral no-provider signal when the override connection is gone', async () => {
      tierService.getTiers.mockResolvedValue([
        {
          tier: 'default',
          override_route: route('openai', 'subscription', 'gpt-6-astra'),
          auto_assigned_route: null,
          fallback_routes: null,
        } as unknown as TierAssignment,
      ]);
      providerKeyService.isRouteAvailable.mockResolvedValue(false);
      providerKeyService.hasRouteCredentials.mockResolvedValue(false);

      const result = await svc.resolveAuto('agent-1', 'user-1');
      expect(result.route).toBeNull();
      expect(result.override_model_unavailable).toBeUndefined();
    });

    // A configured fallback provider stays eligible when the auto-assigned
    // route's provider is not connected.
    it('promotes an available fallback when the auto_assigned_route is unavailable', async () => {
      tierService.getTiers.mockResolvedValue([
        {
          tier: 'default',
          override_route: null,
          auto_assigned_route: route('opencode-go', 'api_key', 'glm-5.2'),
          fallback_routes: [route('anthropic', 'subscription', 'claude-opus-4-8')],
        } as unknown as TierAssignment,
      ]);
      providerKeyService.hasRouteCredentials.mockImplementation(
        async (_tenant, r: ModelRoute) => r.provider !== 'opencode-go',
      );

      const result = await svc.resolveAuto('agent-1', 'user-1');
      expect(result.route).toEqual(route('anthropic', 'subscription', 'claude-opus-4-8'));
      expect(result.fallback_routes).toBeNull();
    });

    it('keeps an available auto route without a model-discovery availability check', async () => {
      tierService.getTiers.mockResolvedValue([
        {
          tier: 'default',
          override_route: null,
          auto_assigned_route: route('openai', 'api_key', 'gpt-4o-mini'),
          fallback_routes: null,
        } as TierAssignment,
      ]);

      const result = await svc.resolveAuto('agent-1', 'user-1');

      expect(result.route).toEqual(route('openai', 'api_key', 'gpt-4o-mini'));
      expect(providerKeyService.hasRouteCredentials).toHaveBeenCalledTimes(1);
      expect(providerKeyService.isRouteAvailable).not.toHaveBeenCalled();
    });

    // No override and no auto-assigned route: an available configured fallback
    // is still promoted to primary.
    it('promotes an available fallback when there is no override or auto route', async () => {
      tierService.getTiers.mockResolvedValue([
        {
          tier: 'default',
          override_route: null,
          auto_assigned_route: null,
          fallback_routes: [route('openai', 'api_key', 'gpt-4o-mini')],
        } as unknown as TierAssignment,
      ]);

      const result = await svc.resolveAuto('agent-1', 'user-1');
      expect(result.route).toEqual(route('openai', 'api_key', 'gpt-4o-mini'));
      expect(result.fallback_routes).toBeNull();
    });

    it('uses the first fallback when the override is orphaned and auto is null', async () => {
      tierService.getTiers.mockResolvedValue([
        {
          tier: 'default',
          override_route: route('openai', 'api_key', 'orphaned'),
          auto_assigned_route: null,
          fallback_routes: [route('anthropic', 'api_key', 'fallback-1')],
        } as unknown as TierAssignment,
      ]);
      providerKeyService.isModelAvailable.mockResolvedValue(false);
      // Only the orphaned override is unavailable; the fallback is connected.
      providerKeyService.isRouteAvailable.mockImplementation(
        async (_tenant, r: ModelRoute) => r.model !== 'orphaned',
      );

      const result = await svc.resolveAuto('agent-1', 'user-1');
      expect(result.tier).toBe('default');
      expect(result.route).toEqual(route('anthropic', 'api_key', 'fallback-1'));
      expect(result.fallback_routes).toBeNull();
    });

    it('tries fallbacks before auto when the override is orphaned but auto is set', async () => {
      tierService.getTiers.mockResolvedValue([
        {
          tier: 'default',
          override_route: route('openai', 'api_key', 'orphaned'),
          auto_assigned_route: route('openai', 'api_key', 'auto'),
          fallback_routes: [
            route('anthropic', 'api_key', 'fallback-1'),
            route('google', 'api_key', 'fallback-2'),
          ],
        } as unknown as TierAssignment,
      ]);
      providerKeyService.isModelAvailable.mockResolvedValue(false);
      // Only the orphaned override is unavailable; the fallbacks are connected.
      providerKeyService.isRouteAvailable.mockImplementation(
        async (_tenant, r: ModelRoute) => r.model !== 'orphaned',
      );

      const result = await svc.resolveAuto('agent-1', 'user-1');
      expect(result.route).toEqual(route('anthropic', 'api_key', 'fallback-1'));
      expect(result.fallback_routes).toEqual([
        route('google', 'api_key', 'fallback-2'),
        route('openai', 'api_key', 'auto'),
      ]);
    });
  });

  describe('resolveForTier', () => {
    it('returns null route when tier assignment is missing', async () => {
      tierService.getTiers.mockResolvedValue([]);
      const result = await svc.resolveForTier('agent-1', 'user-1', 'default');
      expect(result.tier).toBe('default');
      expect(result.route).toBeNull();
      expect(result.fallback_routes).toBeNull();
      expect(result.confidence).toBe(1);
      expect(result.reason).toBe('default');
    });

    it('returns the override route when present', async () => {
      tierService.getTiers.mockResolvedValue([
        {
          tier: 'default',
          override_route: route('openai', 'api_key', 'gpt-4o-mini'),
          auto_assigned_route: null,
          fallback_routes: [route('anthropic', 'api_key', 'haiku')],
        } as unknown as TierAssignment,
      ]);
      const result = await svc.resolveForTier('agent-1', 'user-1', 'default');
      expect(result.route).toEqual(route('openai', 'api_key', 'gpt-4o-mini'));
      expect(result.fallback_routes).toEqual([route('anthropic', 'api_key', 'haiku')]);
      expect(result.reason).toBe('default');
    });

    it('uses the first stream-capable fallback as the effective route in stream mode', async () => {
      tierService.getTiers.mockResolvedValue([
        {
          tier: 'default',
          override_route: route('openai', 'api_key', 'gpt-image-1'),
          auto_assigned_route: null,
          fallback_routes: [
            route('openai', 'api_key', 'gpt-4o'),
            route('anthropic', 'api_key', 'claude-3-5-sonnet'),
          ],
          response_mode: 'stream',
        } as TierAssignment,
      ]);

      const result = await svc.resolveForTier('agent-1', 'user-1', 'default');

      expect(result.route).toEqual(route('openai', 'api_key', 'gpt-4o'));
      expect(result.fallback_routes).toEqual([route('anthropic', 'api_key', 'claude-3-5-sonnet')]);
    });

    it('filters non-stream fallbacks from the effective route chain in stream mode', async () => {
      tierService.getTiers.mockResolvedValue([
        {
          tier: 'default',
          override_route: route('openai', 'api_key', 'gpt-4o'),
          auto_assigned_route: null,
          fallback_routes: [route('openai', 'api_key', 'gpt-image-1')],
          response_mode: 'stream',
        } as TierAssignment,
      ]);

      const result = await svc.resolveForTier('agent-1', 'user-1', 'default');

      expect(result.route).toEqual(route('openai', 'api_key', 'gpt-4o'));
      expect(result.fallback_routes).toBeNull();
    });
  });

  /**
   * Shared with the proxy's explicit-model path: a request that names a
   * concrete model skips tier resolution, so this is the only place its route
   * can pick up the connection the operator pinned.
   */
  describe('pinRouteKeyLabel', () => {
    const defaultTier = (override: ModelRoute | null): TierAssignment =>
      ({
        tier: 'default',
        override_route: override,
        auto_assigned_route: null,
        fallback_routes: null,
      }) as TierAssignment;

    it('keeps a label the route already pins', async () => {
      const pinned = { ...route('openai', 'api_key', 'gpt-4o'), keyLabel: 'Explicit' };

      const result = await svc.pinRouteKeyLabel('agent-1', 'tenant-1', pinned);

      expect(result).toBe(pinned);
      expect(tierService.getTiers).not.toHaveBeenCalled();
    });

    it('adopts the default tier pin when provider and auth match', async () => {
      tierService.getTiers.mockResolvedValue([
        defaultTier({ ...route('OpenAI', 'api_key', 'gpt-4o-mini'), keyLabel: 'Work' }),
      ]);

      const result = await svc.pinRouteKeyLabel(
        'agent-1',
        'tenant-1',
        route('openai', 'api_key', 'gpt-4o'),
      );

      // Model differs on purpose: the pin follows the connection, not the model.
      expect(result).toEqual({ ...route('openai', 'api_key', 'gpt-4o'), keyLabel: 'Work' });
      expect(providerKeyService.getDefaultKeyLabel).not.toHaveBeenCalled();
    });

    it('ignores a default tier pin for a different provider', async () => {
      tierService.getTiers.mockResolvedValue([
        defaultTier({ ...route('anthropic', 'api_key', 'claude-sonnet-4-5'), keyLabel: 'Work' }),
      ]);
      providerKeyService.getDefaultKeyLabel.mockResolvedValue('Default');

      const result = await svc.pinRouteKeyLabel(
        'agent-1',
        'tenant-1',
        route('openai', 'api_key', 'gpt-4o'),
      );

      expect(result).toEqual({ ...route('openai', 'api_key', 'gpt-4o'), keyLabel: 'Default' });
    });

    it('ignores a default tier pin for a different auth type', async () => {
      tierService.getTiers.mockResolvedValue([
        defaultTier({ ...route('openai', 'subscription', 'gpt-5.5'), keyLabel: 'Work' }),
      ]);
      providerKeyService.getDefaultKeyLabel.mockResolvedValue('Default');

      const result = await svc.pinRouteKeyLabel(
        'agent-1',
        'tenant-1',
        route('openai', 'api_key', 'gpt-4o'),
      );

      expect(result).toEqual({ ...route('openai', 'api_key', 'gpt-4o'), keyLabel: 'Default' });
    });

    it('falls back to the default connection label when the default tier pins nothing', async () => {
      tierService.getTiers.mockResolvedValue([
        defaultTier(route('openai', 'api_key', 'gpt-4o-mini')),
      ]);
      providerKeyService.getDefaultKeyLabel.mockResolvedValue('Default');

      const result = await svc.pinRouteKeyLabel(
        'agent-1',
        'tenant-1',
        route('openai', 'api_key', 'gpt-4o'),
      );

      expect(result).toEqual({ ...route('openai', 'api_key', 'gpt-4o'), keyLabel: 'Default' });
    });

    it('falls back to the default connection label when there is no default tier row', async () => {
      tierService.getTiers.mockResolvedValue([]);
      providerKeyService.getDefaultKeyLabel.mockResolvedValue('Only');

      const result = await svc.pinRouteKeyLabel(
        'agent-1',
        'tenant-1',
        route('openai', 'api_key', 'gpt-4o'),
      );

      expect(result).toEqual({ ...route('openai', 'api_key', 'gpt-4o'), keyLabel: 'Only' });
    });

    it('leaves the route unlabelled when no connection resolves at all', async () => {
      tierService.getTiers.mockResolvedValue([defaultTier(null)]);
      providerKeyService.getDefaultKeyLabel.mockResolvedValue(undefined);

      const result = await svc.pinRouteKeyLabel(
        'agent-1',
        'tenant-1',
        route('openai', 'api_key', 'gpt-4o'),
      );

      expect(result).toEqual(route('openai', 'api_key', 'gpt-4o'));
    });
  });

  describe('no route detail', () => {
    const tierRow = (tier: string, override: ModelRoute | null) =>
      ({
        tier,
        override_route: override,
        auto_assigned_route: null,
        fallback_routes: null,
      }) as unknown as TierAssignment;

    it('says the default tier has no model set when it is empty', async () => {
      tierService.getTiers.mockResolvedValue([tierRow('default', null)]);

      const result = await svc.resolveAuto('agent-1', 'user-1');

      expect(result.route).toBeNull();
      expect(result.tier).toBe('default');
      expect(result.no_route_detail).toBe('"auto" uses the default tier, which has no model set.');
    });

    it('names the default model when its provider is unavailable', async () => {
      tierService.getTiers.mockResolvedValue([
        tierRow('default', route('openai', 'api_key', 'gpt-4o')),
      ]);
      providerKeyService.isRouteAvailable.mockResolvedValue(false);
      providerKeyService.hasRouteCredentials.mockResolvedValue(false);

      const result = await svc.resolveAuto('agent-1', 'user-1');

      expect(result.route).toBeNull();
      expect(result.no_route_detail).toContain('The default tier points at "gpt-4o"');
    });
  });
});
