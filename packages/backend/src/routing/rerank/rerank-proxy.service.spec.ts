import { jest } from '@jest/globals';
import { VirtualModel } from '../../entities/virtual-model.entity';
import { VirtualModelService } from '../virtual-models/virtual-model.service';
import { RerankProxyService } from './rerank-proxy.service';

describe('RerankProxyService global virtual models (task 181)', () => {
  it('resolves overlaid global virtual models and ignores disabled globals', async () => {
    const repo = {
      find: jest.fn(async () => [
        Object.assign(new VirtualModel(), {
          id: 'vm-rerank-link',
          tenant_id: 'tenant-1',
          agent_id: 'agent-1',
          name: 'global-rerank',
          global_id: 'g-r1',
          enabled: true,
          override_route: null,
          fallback_routes: null,
          sort_order: 0,
        }),
        Object.assign(new VirtualModel(), {
          id: 'vm-rerank-disabled',
          tenant_id: 'tenant-1',
          agent_id: 'agent-1',
          name: 'disabled-rerank',
          global_id: 'g-r2',
          enabled: true,
          override_route: null,
          fallback_routes: null,
          sort_order: 1,
        }),
      ]),
      manager: { query: jest.fn(async () => []) },
    };
    const globalRepo = {
      find: jest.fn(async () => [
        {
          id: 'g-r1',
          name: 'global-rerank',
          enabled: true,
          override_route: { provider: 'cohere', authType: 'api_key', model: 'rerank-v3.5' },
          fallback_routes: [],
          output_modality: 'text',
          continue_on_default: false,
          response_mode: 'default',
          capability_mode: 'auto',
          effort_fit: 'down',
          decision_emulation_enabled: false,
          decision_escalation_policy: null,
        },
        {
          id: 'g-r2',
          name: 'disabled-rerank',
          enabled: false,
          override_route: { provider: 'cohere', authType: 'api_key', model: 'rerank-v3.5' },
          fallback_routes: [],
          output_modality: 'text',
          continue_on_default: false,
          response_mode: 'default',
          capability_mode: 'auto',
          effort_fit: 'down',
          decision_emulation_enabled: false,
          decision_escalation_policy: null,
        },
      ]),
    };
    const routingCache = {
      getVirtualModels: jest.fn(() => undefined),
      setVirtualModels: jest.fn(),
    };
    const virtualModelService = new VirtualModelService(
      repo as never,
      routingCache as never,
      undefined as never,
      undefined as never,
      undefined as never,
      globalRepo as never,
    );

    const providerKeyService = {
      hasRouteCredentials: jest.fn(async () => true),
    };
    const proxyService = {
      resolveExplicitModelRoute: jest.fn(async () => null),
    };
    const service = new RerankProxyService(
      { create: (x: unknown) => x, save: jest.fn(), update: jest.fn() } as never,
      { create: (x: unknown) => x, save: jest.fn(), update: jest.fn() } as never,
      { findOne: jest.fn(async () => null) } as never,
      virtualModelService,
      providerKeyService as never,
      proxyService as never,
      { getByModel: jest.fn(() => null) } as never,
      null,
    );

    const resolveRoutes = (
      service as unknown as {
        resolveRoutes: (
          input: { tenantId: string; agentId: string },
          model: string,
        ) => Promise<{ routes: unknown[]; virtualModel: { id: string; name: string } | null }>;
      }
    ).resolveRoutes.bind(service);

    const active = await resolveRoutes(
      { tenantId: 'tenant-1', agentId: 'agent-1' },
      'global-rerank',
    );
    expect(active.virtualModel).toEqual({ id: 'vm-rerank-link', name: 'global-rerank' });
    expect(active.routes).toEqual([
      { provider: 'cohere', authType: 'api_key', model: 'rerank-v3.5' },
    ]);

    const disabled = await resolveRoutes(
      { tenantId: 'tenant-1', agentId: 'agent-1' },
      'disabled-rerank',
    );
    expect(disabled.virtualModel).toBeNull();
    expect(disabled.routes).toEqual([]);
  });
});
