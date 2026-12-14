import type { ModelRoute } from 'thinker-shared';
import { ResolveService } from '../resolve.service';
import type { TierAssignment } from '../../../entities/tier-assignment.entity';
import type { TierService } from '../../routing-core/tier.service';
import type { ProviderKeyService } from '../../routing-core/provider-key.service';
import type { RoutingCacheService } from '../../routing-core/routing-cache.service';
import type { VirtualModelService } from '../../virtual-models/virtual-model.service';
import type { ModelDiscoveryService } from '../../../model-discovery/model-discovery.service';
import { Logger } from '@nestjs/common';

/**
 * Edge-case tests for ResolveService. Mirrors resolve.service.spec.ts mocking.
 * Covers: logger output for orphaned overrides.
 */
const route = (provider: string, authType: ModelRoute['authType'], model: string): ModelRoute => ({
  provider,
  authType,
  model,
});

describe('ResolveService — edge cases', () => {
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
    Pick<ModelDiscoveryService, 'getModelForAgent' | 'getModelsForAgent' | 'onLocalServerChanged'>
  >;
  let svc: ResolveService;

  beforeEach(() => {
    jest.clearAllMocks();
    tierService = { getTiers: jest.fn().mockResolvedValue([]) };
    providerKeyService = {
      isModelAvailable: jest.fn().mockResolvedValue(true),
      isRouteAvailable: jest.fn().mockResolvedValue(true),
      hasActiveProvider: jest.fn().mockResolvedValue(true),
      getAuthType: jest.fn().mockResolvedValue('api_key'),
      getDefaultKeyLabel: jest.fn().mockResolvedValue(undefined),
      hasRouteCredentials: jest.fn().mockResolvedValue(true),
    };
    discoveryService = {
      getModelForAgent: jest.fn().mockResolvedValue(null),
      getModelsForAgent: jest.fn().mockResolvedValue([]),
      onLocalServerChanged: jest.fn(),
    };
    svc = new ResolveService(
      tierService as unknown as TierService,
      providerKeyService as unknown as ProviderKeyService,
      discoveryService as unknown as ModelDiscoveryService,
      {
        addInvalidationListener: jest.fn(),
        addTenantInvalidationListener: jest.fn(),
      } as unknown as RoutingCacheService,
      { list: jest.fn().mockResolvedValue([]) } as unknown as VirtualModelService,
    );
  });

  describe('logger diagnostics', () => {
    let warnSpy: jest.SpyInstance;

    beforeEach(() => {
      warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    });

    afterEach(() => {
      warnSpy.mockRestore();
    });

    /**
     * Assert that at least one call to the given spy passed a first-argument
     * string containing `needle`. Using mock.calls (not toHaveBeenCalledWith)
     * because NestJS Logger.warn is variadic and the matcher would otherwise
     * need to model every optional param.
     */
    const expectMessageLogged = (spy: jest.SpyInstance, needle: string): void => {
      const logged = spy.mock.calls.map((call) => String(call[0]));
      const matched = logged.some((msg) => msg.includes(needle));
      expect(matched).toBe(true);
    };

    it('emits a warn log when a tier override points to an unavailable model', async () => {
      tierService.getTiers.mockResolvedValue([
        {
          tier: 'default',
          override_route: route('openai', 'api_key', 'orphaned'),
          auto_assigned_route: route('openai', 'api_key', 'auto'),
          fallback_routes: null,
        } as unknown as TierAssignment,
      ]);
      providerKeyService.isModelAvailable.mockResolvedValue(false);
      providerKeyService.isRouteAvailable.mockResolvedValue(false);

      await svc.resolveAuto('agent-1', 'user-1');

      expectMessageLogged(warnSpy, 'Override orphaned unavailable for agent=agent-1');
    });
  });
});
