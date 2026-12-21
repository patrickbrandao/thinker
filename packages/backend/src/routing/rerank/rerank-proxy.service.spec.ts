import { jest } from '@jest/globals';
import {
  currentOutboundScope,
  ProviderProxyFailedError,
  type OutboundScope,
} from '../../common/outbound/outbound-proxy';
import { VirtualModel } from '../../entities/virtual-model.entity';
import { VirtualModelService } from '../virtual-models/virtual-model.service';
import { RerankProxyService } from './rerank-proxy.service';

jest.mock('../../common/outbound/outbound-proxy', () => {
  const actual = jest.requireActual<typeof import('../../common/outbound/outbound-proxy')>(
    '../../common/outbound/outbound-proxy',
  );
  return {
    ...actual,
    outboundFetch: jest.fn(),
  };
});

const { outboundFetch } = jest.requireMock('../../common/outbound/outbound-proxy') as {
  outboundFetch: jest.Mock;
};

describe('RerankProxyService', () => {
  beforeEach(() => {
    outboundFetch.mockReset();
  });

  it('resolves overlaid global virtual models and ignores disabled globals (task 181)', async () => {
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
      undefined,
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

  it('persists egress/egress_hops and maps ProviderProxyFailedError to HTTP 502 provider_proxy_failed (task 179)', async () => {
    const messageRepo = {
      create: (x: unknown) => x,
      save: jest.fn(async (x: unknown) => x),
      update: jest.fn(async () => undefined),
    };
    const baseScope: OutboundScope = {
      tenantId: 'tenant-1',
      sourceType: 'connection',
      sourceId: 'tp-coh',
      sourceLabel: 'cohere',
      chain: [],
      hops: [],
    };
    const proxyService = {
      resolveExplicitModelRoute: jest.fn(async () => ({
        provider: 'cohere',
        authType: 'api_key',
        model: 'rerank-v3.5',
      })),
      resolveRouteCredentialsFor: jest.fn(async () => ({
        ok: true,
        apiKey: 'sk-cohere',
        tenantProviderId: 'tp-coh',
        keyLabel: 'default',
        egressScope: baseScope,
      })),
    };
    const service = new RerankProxyService(
      {
        create: (x: unknown) => x,
        save: jest.fn(async (x: unknown) => x),
        update: jest.fn(),
      } as never,
      messageRepo as never,
      { findOne: jest.fn(async () => null) } as never,
      { list: jest.fn(async () => []) } as never,
      { hasRouteCredentials: jest.fn(async () => true) } as never,
      proxyService as never,
      { getByModel: jest.fn(() => null) } as never,
      undefined,
    );

    // 1. Success records egress + egress_hops
    outboundFetch.mockImplementationOnce(async () => {
      currentOutboundScope()?.hops.push({
        kind: 'proxy',
        proxy_id: 'px-rr',
        name: 'Rerank-Proxy',
        position: 1,
        result: 'ok',
        ms: 11,
        tunnel_ms: 3,
        status: 200,
      });
      return new Response(
        JSON.stringify({
          id: 'rr_1',
          results: [{ index: 0, relevance_score: 0.99 }],
          meta: { billed_units: { search_units: 1 } },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    });
    const okOut = await service.execute({
      tenantId: 'tenant-1',
      agentId: 'agent-1',
      agentName: 'bot',
      userId: null,
      body: { model: 'rerank-v3.5', query: 'capital of france', documents: ['Paris'] },
    });
    expect(okOut.status).toBe(200);
    expect(messageRepo.update).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        status: 'success',
        egress: { kind: 'proxy', proxy_id: 'px-rr', name: 'Rerank-Proxy' },
        egress_hops: [expect.objectContaining({ proxy_id: 'px-rr', result: 'ok' })],
      }),
    );

    // 2. ProviderProxyFailedError maps to 502 with error.code === 'provider_proxy_failed'
    messageRepo.update.mockClear();
    outboundFetch.mockImplementationOnce(async () => {
      currentOutboundScope()?.hops.push({
        kind: 'proxy',
        proxy_id: 'px-rr-dead',
        name: 'Dead-Rerank-Proxy',
        position: 1,
        result: 'refused',
        ms: 3,
        tunnel_ms: null,
        status: null,
      });
      throw new ProviderProxyFailedError('Proxy Dead-Rerank-Proxy failed', []);
    });
    const failOut = await service.execute({
      tenantId: 'tenant-1',
      agentId: 'agent-1',
      agentName: 'bot',
      userId: null,
      body: { model: 'rerank-v3.5', query: 'capital of france', documents: ['Paris'] },
    });
    expect(failOut.status).toBe(502);
    expect(failOut.body).toMatchObject({
      error: { code: 'provider_proxy_failed', type: 'provider_proxy_failed' },
    });
    expect(messageRepo.update).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        status: 'failed',
        egress: { kind: 'proxy', proxy_id: 'px-rr-dead', name: 'Dead-Rerank-Proxy' },
        egress_hops: [expect.objectContaining({ proxy_id: 'px-rr-dead', result: 'refused' })],
      }),
    );
  });
});
