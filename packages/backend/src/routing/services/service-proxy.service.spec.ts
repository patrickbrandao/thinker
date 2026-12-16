import { jest } from '@jest/globals';
import { VirtualModel } from '../../entities/virtual-model.entity';
import { VirtualModelService } from '../virtual-models/virtual-model.service';
import { ServiceProxyService } from './service-proxy.service';

describe('ServiceProxyService global virtual models (task 181)', () => {
  function makeVirtualModelService(
    links: Array<Partial<VirtualModel>>,
    globals: Array<Record<string, unknown>>,
  ) {
    const repo = {
      find: jest.fn(async () => links.map((l) => Object.assign(new VirtualModel(), l))),
      manager: { query: jest.fn(async () => []) },
    };
    const globalRepo = {
      find: jest.fn(async () => globals),
    };
    const routingCache = {
      getVirtualModels: jest.fn(() => undefined),
      setVirtualModels: jest.fn(),
    };
    return new VirtualModelService(
      repo as never,
      routingCache as never,
      undefined as never,
      undefined as never,
      undefined as never,
      globalRepo as never,
    );
  }

  it('resolves overlaid global virtual model routes via hops() and excludes disabled globals', async () => {
    const linkRow: Partial<VirtualModel> = {
      id: 'vm-link-1',
      tenant_id: 'tenant-1',
      agent_id: 'agent-1',
      name: 'shared-realtime',
      global_id: 'g-1',
      enabled: true,
      override_route: null, // stored null on link row per ADR 0019
      fallback_routes: null,
      output_modality: 'text',
      sort_order: 0,
    };
    const disabledLinkRow: Partial<VirtualModel> = {
      id: 'vm-link-2',
      tenant_id: 'tenant-1',
      agent_id: 'agent-1',
      name: 'off-global',
      global_id: 'g-2',
      enabled: true, // link enabled, but global disabled
      override_route: null,
      fallback_routes: null,
      output_modality: 'text',
      sort_order: 1,
    };
    const virtualModelService = makeVirtualModelService(
      [linkRow, disabledLinkRow],
      [
        {
          id: 'g-1',
          name: 'shared-realtime',
          enabled: true,
          override_route: { provider: 'openai', authType: 'api_key', model: 'gpt-realtime' },
          fallback_routes: [],
          output_modality: 'audio',
          continue_on_default: false,
          response_mode: 'default',
          capability_mode: 'auto',
          effort_fit: 'down',
          decision_emulation_enabled: false,
          decision_escalation_policy: null,
        },
        {
          id: 'g-2',
          name: 'off-global',
          enabled: false,
          override_route: { provider: 'openai', authType: 'api_key', model: 'gpt-realtime' },
          fallback_routes: [],
          output_modality: 'audio',
          continue_on_default: false,
          response_mode: 'default',
          capability_mode: 'auto',
          effort_fit: 'down',
          decision_emulation_enabled: false,
          decision_escalation_policy: null,
        },
      ],
    );

    const providerKeyService = {
      hasRouteCredentials: jest.fn(async () => true),
    };
    const proxyService = {
      resolveExplicitModelRoute: jest.fn(async () => null),
      resolveRouteCredentialsFor: jest.fn(async () => ({
        ok: true,
        apiKey: 'sk-test',
        tenantProviderId: 'tp-1',
        keyLabel: 'default',
        egressScope: { mode: 'direct', hops: [] },
      })),
    };
    const service = new ServiceProxyService(
      { create: (x: unknown) => x, save: jest.fn(), update: jest.fn() } as never,
      { create: (x: unknown) => x, save: jest.fn(), update: jest.fn() } as never,
      { findOne: jest.fn(async () => null) } as never,
      virtualModelService,
      providerKeyService as never,
      proxyService as never,
      { getByModel: jest.fn(() => null) } as never,
      null,
    );

    const active = await service.hops(
      { tenantId: 'tenant-1', agentId: 'agent-1' },
      'shared-realtime',
    );
    expect(active.virtualModel).toEqual({ id: 'vm-link-1', name: 'shared-realtime' });
    expect(active.hops).toHaveLength(1);
    expect(active.hops[0]?.route).toEqual({
      provider: 'openai',
      authType: 'api_key',
      model: 'gpt-realtime',
    });

    const disabled = await service.hops({ tenantId: 'tenant-1', agentId: 'agent-1' }, 'off-global');
    expect(disabled.virtualModel).toBeNull();
    expect(disabled.hops).toHaveLength(0);
  });
});
