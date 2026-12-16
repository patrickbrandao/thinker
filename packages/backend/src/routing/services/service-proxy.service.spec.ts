import { jest } from '@jest/globals';
import {
  currentOutboundScope,
  ProviderProxyFailedError,
  type OutboundScope,
} from '../../common/outbound/outbound-proxy';
import { VirtualModel } from '../../entities/virtual-model.entity';
import { embeddingsService, parseEmbeddingsRequest } from './embedding-services';
import { parseSpeechRequest, speechService } from './speech-services';
import { VirtualModelService } from '../virtual-models/virtual-model.service';
import { ServiceProxyService } from './service-proxy.service';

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
  outboundFetch: jest.Mock<(...args: unknown[]) => Promise<unknown>>;
};

describe('ServiceProxyService', () => {
  beforeEach(() => {
    outboundFetch.mockReset();
  });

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

  it('resolves overlaid global virtual model routes via hops() and excludes disabled globals (task 181)', async () => {
    const linkRow: Partial<VirtualModel> = {
      id: 'vm-link-1',
      tenant_id: 'tenant-1',
      agent_id: 'agent-1',
      name: 'shared-realtime',
      global_id: 'g-1',
      enabled: true,
      override_route: null,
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
      enabled: true,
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
      undefined,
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

  it('persists egress/egress_hops and maps ProviderProxyFailedError to HTTP 502 provider_proxy_failed (task 179)', async () => {
    const messageRepo = {
      create: (x: unknown) => x,
      save: jest.fn(async (x: unknown) => x),
      update: jest.fn(async () => undefined),
    };
    const baseScope: OutboundScope = {
      tenantId: 'tenant-1',
      sourceType: 'connection',
      sourceId: 'tp-1',
      sourceLabel: 'openai',
      chain: [],
      hops: [],
    };
    const proxyService = {
      resolveExplicitModelRoute: jest.fn(async () => ({
        provider: 'openai',
        authType: 'api_key',
        model: 'text-embedding-3-small',
      })),
      resolveRouteCredentialsFor: jest.fn(async () => ({
        ok: true,
        apiKey: 'sk-test',
        tenantProviderId: 'tp-1',
        keyLabel: 'default',
        egressScope: baseScope,
      })),
    };
    const service = new ServiceProxyService(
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

    const parsed = parseEmbeddingsRequest({ model: 'text-embedding-3-small', input: 'hello' });
    if (!parsed.ok) throw new Error('expected valid embeddings request');

    // 1. Success records egress + egress_hops
    outboundFetch.mockImplementationOnce(async () => {
      currentOutboundScope()?.hops.push({
        kind: 'proxy',
        proxy_id: 'px-emb',
        name: 'Emb-Proxy',
        position: 1,
        result: 'ok',
        ms: 9,
        tunnel_ms: 3,
        status: 200,
      });
      return new Response(
        JSON.stringify({
          object: 'list',
          data: [{ object: 'embedding', index: 0, embedding: [0.1, 0.2] }],
          model: 'text-embedding-3-small',
          usage: { prompt_tokens: 2, total_tokens: 2 },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    });
    const resOk = {
      headersSent: false,
      writableEnded: false,
      setHeader: jest.fn(),
      status: jest.fn().mockReturnThis(),
      type: jest.fn().mockReturnThis(),
      json: jest.fn(),
      send: jest.fn(),
    };
    await service.execute(
      {
        tenantId: 'tenant-1',
        agentId: 'agent-1',
        agentName: 'bot',
        userId: null,
        def: embeddingsService,
        request: parsed.request,
      },
      resOk as never,
    );
    expect(messageRepo.update).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        status: 'success',
        egress: { kind: 'proxy', proxy_id: 'px-emb', name: 'Emb-Proxy' },
        egress_hops: [expect.objectContaining({ proxy_id: 'px-emb', result: 'ok' })],
      }),
    );

    // 2. ProviderProxyFailedError maps to HTTP 502 with error.code === 'provider_proxy_failed'
    messageRepo.update.mockClear();
    outboundFetch.mockImplementationOnce(async () => {
      currentOutboundScope()?.hops.push({
        kind: 'proxy',
        proxy_id: 'px-dead',
        name: 'Dead-Proxy',
        position: 1,
        result: 'refused',
        ms: 4,
        tunnel_ms: null,
        status: null,
      });
      throw new ProviderProxyFailedError('Proxy Dead-Proxy failed', []);
    });
    const resFail = {
      headersSent: false,
      writableEnded: false,
      setHeader: jest.fn(),
      status: jest.fn().mockReturnThis(),
      json: jest.fn(),
    };
    await service.execute(
      {
        tenantId: 'tenant-1',
        agentId: 'agent-1',
        agentName: 'bot',
        userId: null,
        def: embeddingsService,
        request: parsed.request,
      },
      resFail as never,
    );
    expect(resFail.status).toHaveBeenCalledWith(502);
    expect(resFail.json).toHaveBeenCalledWith(
      expect.objectContaining({
        error: expect.objectContaining({
          code: 'provider_proxy_failed',
          type: 'provider_proxy_failed',
        }),
      }),
    );
    expect(messageRepo.update).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        status: 'failed',
        egress: { kind: 'proxy', proxy_id: 'px-dead', name: 'Dead-Proxy' },
        egress_hops: [expect.objectContaining({ proxy_id: 'px-dead', result: 'refused' })],
      }),
    );
  });

  it('closes attempt 1 as failed and falls back to route 2 when response.text() throws, and marks interrupted binary streams failed without billing (task 187)', async () => {
    const requestRepo = {
      create: (x: unknown) => x,
      save: jest.fn(async (x: unknown) => x),
      update: jest.fn(async () => undefined),
    };
    const messageRepo = {
      create: (x: unknown) => x,
      save: jest.fn(async (x: unknown) => x),
      update: jest.fn(async () => undefined),
    };
    const virtualModelService = {
      list: jest.fn(async () => [
        {
          id: 'vm-emb',
          tenant_id: 'tenant-1',
          agent_id: 'agent-1',
          name: 'emb-fallback',
          enabled: true,
          override_route: {
            provider: 'openai',
            authType: 'api_key',
            model: 'text-embedding-3-small',
          },
          fallback_routes: [{ provider: 'mistral', authType: 'api_key', model: 'mistral-embed' }],
        },
      ]),
    };
    const proxyService = {
      resolveExplicitModelRoute: jest.fn(async () => ({
        provider: 'openai',
        authType: 'api_key',
        model: 'tts-1',
      })),
      resolveRouteCredentialsFor: jest.fn(async () => ({
        ok: true,
        apiKey: 'sk-test',
        tenantProviderId: 'tp-1',
        keyLabel: 'default',
        egressScope: {
          tenantId: 'tenant-1',
          sourceType: 'connection',
          sourceId: 'tp-1',
          sourceLabel: 'openai',
          chain: [],
          hops: [],
        },
      })),
    };
    const service = new ServiceProxyService(
      requestRepo as never,
      messageRepo as never,
      { findOne: jest.fn(async () => null) } as never,
      virtualModelService as never,
      { hasRouteCredentials: jest.fn(async () => true) } as never,
      proxyService as never,
      { getByModel: jest.fn(() => null) } as never,
      undefined,
    );

    // 1. Route 1 response.text() throws mid-body -> attempt 1 marked failed (not left pending), fallback route 2 succeeds
    const brokenJsonResponse = {
      status: 200,
      headers: new Headers({ 'content-type': 'application/json' }),
      text: jest.fn(async () => {
        throw new Error('ECONNRESET mid-body');
      }),
    };
    outboundFetch.mockResolvedValueOnce(brokenJsonResponse).mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          object: 'list',
          data: [{ object: 'embedding', index: 0, embedding: [0.5] }],
          model: 'mistral-embed',
          usage: { prompt_tokens: 3, total_tokens: 3 },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    );
    const embParsed = parseEmbeddingsRequest({ model: 'emb-fallback', input: 'hello' });
    if (!embParsed.ok) throw new Error('expected valid embeddings');
    const resFallback = {
      headersSent: false,
      writableEnded: false,
      setHeader: jest.fn(),
      status: jest.fn().mockReturnThis(),
      type: jest.fn().mockReturnThis(),
      json: jest.fn(),
      send: jest.fn(),
    };
    await service.execute(
      {
        tenantId: 'tenant-1',
        agentId: 'agent-1',
        agentName: 'bot',
        userId: null,
        def: embeddingsService,
        request: embParsed.request,
      },
      resFallback as never,
    );
    expect(outboundFetch).toHaveBeenCalledTimes(2);
    expect(messageRepo.update).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ status: 'failed', error_http_status: 502 }),
    );
    expect(messageRepo.update).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ status: 'success' }),
    );
    expect(requestRepo.update).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ status: 'success' }),
    );

    // 2. Interrupted binary stream (TTS) with client still connected -> failed in both agent_messages and requests (never success or billed)
    messageRepo.update.mockClear();
    requestRepo.update.mockClear();
    const brokenStream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array([1, 2, 3]));
        controller.error(new Error('upstream TCP reset'));
      },
    });
    outboundFetch.mockResolvedValueOnce(
      new Response(brokenStream, {
        status: 200,
        headers: { 'content-type': 'audio/mpeg' },
      }),
    );
    const ttsParsed = parseSpeechRequest({ model: 'tts-1', input: 'hello world', voice: 'alloy' });
    if (!ttsParsed.ok) throw new Error('expected valid speech');
    const resBinary = {
      headersSent: true,
      writableEnded: false,
      destroyed: false,
      setHeader: jest.fn(),
      status: jest.fn().mockReturnThis(),
      write: jest.fn(() => true),
      end: jest.fn(),
      json: jest.fn(),
    };
    await service.execute(
      {
        tenantId: 'tenant-1',
        agentId: 'agent-1',
        agentName: 'bot',
        userId: null,
        def: speechService,
        request: ttsParsed.request,
      },
      resBinary as never,
    );
    expect(messageRepo.update).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ status: 'failed', error_origin: 'provider' }),
    );
    expect(messageRepo.update).not.toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ status: 'success' }),
    );
    expect(requestRepo.update).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ status: 'failed', error_origin: 'provider' }),
    );
  });

  it('never sends a separate-endpoint subscription token to the API-key host', async () => {
    const requestRepo = {
      create: jest.fn((v: unknown) => v),
      save: jest.fn(async () => undefined),
      update: jest.fn(async () => undefined),
    };
    const messageRepo = {
      create: jest.fn((v: unknown) => v),
      save: jest.fn(async () => undefined),
      update: jest.fn(async () => undefined),
    };
    const proxyService = {
      resolveExplicitModelRoute: jest.fn(async () => ({
        provider: 'openai',
        authType: 'subscription',
        model: 'text-embedding-3-small',
      })),
      resolveRouteCredentialsFor: jest.fn(async () => ({
        ok: true,
        apiKey: 'chatgpt-oauth-secret',
        tenantProviderId: 'tp-sub',
        keyLabel: 'ChatGPT',
      })),
    };
    const service = new ServiceProxyService(
      requestRepo as never,
      messageRepo as never,
      { findOne: jest.fn(async () => null) } as never,
      { list: jest.fn(async () => []) } as never,
      { hasRouteCredentials: jest.fn(async () => true) } as never,
      proxyService as never,
      { getByModel: jest.fn(() => null) } as never,
      undefined,
    );
    const res = {
      headersSent: false,
      writableEnded: false,
      setHeader: jest.fn(),
      status: jest.fn().mockReturnThis(),
      json: jest.fn(),
    };
    const parsed = parseEmbeddingsRequest({ model: 'text-embedding-3-small', input: 'hi' });
    if (!parsed.ok) throw new Error('expected valid embeddings');
    await service.execute(
      {
        tenantId: 'tenant-1',
        agentId: 'agent-1',
        agentName: 'bot',
        userId: null,
        def: embeddingsService,
        request: parsed.request,
      },
      res as never,
    );
    expect(outboundFetch).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(400);
  });
});
