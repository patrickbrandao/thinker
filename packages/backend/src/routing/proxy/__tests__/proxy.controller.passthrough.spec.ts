import 'reflect-metadata';
import { EventEmitter } from 'events';

const seenScopes: unknown[] = [];
const seenSignals: Array<AbortSignal | undefined> = [];
const seenOutboundUrls: string[] = [];
const seenProviderUrls: Array<{ url: string; resolved: unknown }> = [];

jest.mock('../../../common/outbound/outbound-proxy', () => {
  const actual = jest.requireActual('../../../common/outbound/outbound-proxy');
  return {
    ...actual,
    outboundFetch: jest.fn(async (url: string, init: RequestInit) => {
      seenOutboundUrls.push(url);
      seenScopes.push(actual.currentOutboundScope());
      seenSignals.push(init.signal ?? undefined);
      return new Response(JSON.stringify({ input_tokens: 42 }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }),
  };
});

jest.mock('../../provider-urls/provider-urls', () => {
  const actual = jest.requireActual('../../provider-urls/provider-urls');
  return {
    ...actual,
    fetchProviderUrl: jest.fn(async (resolved: unknown, init: RequestInit, url: string) => {
      seenProviderUrls.push({ url, resolved });
      const proxyActual = jest.requireActual('../../../common/outbound/outbound-proxy');
      seenScopes.push(proxyActual.currentOutboundScope());
      seenSignals.push(init.signal ?? undefined);
      return new Response(JSON.stringify({ input_tokens: 99 }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }),
  };
});

import { ProxyController } from '../proxy.controller';

function fakeRes() {
  const res = new EventEmitter() as EventEmitter & Record<string, unknown>;
  res.headersSent = false;
  res.writableEnded = false;
  res.writableFinished = false;
  res.status = jest.fn(() => res);
  res.type = jest.fn(() => res);
  res.send = jest.fn(() => res);
  res.json = jest.fn(() => res);
  return res;
}

function build() {
  const egressScope = { tenantId: 't1', sourceType: 'provider', chain: [], hops: [] };
  const rateLimiter = {
    checkLimit: jest.fn(),
    checkIpLimit: jest.fn(),
    acquireSlot: jest.fn(),
    releaseSlot: jest.fn(),
  };
  const proxyService = {
    resolvePassthroughCredentials: jest
      .fn()
      .mockResolvedValue({ apiKey: 'sk-test', authType: 'api_key', egressScope }),
  };
  const recorder = {
    recordPassthroughCall: jest.fn().mockResolvedValue(undefined),
  };
  const controller = Object.create(ProxyController.prototype) as ProxyController;
  Object.assign(controller, {
    proxyService,
    rateLimiter,
    recorder,
    modelDiscovery: { getModelsForAgent: jest.fn().mockResolvedValue([]) },
    logger: { warn: jest.fn(), log: jest.fn(), debug: jest.fn() },
  });
  const req = {
    body: { model: 'openai/text-embedding-3-small', input: 'hi' },
    ip: '10.0.0.1',
    ingestionContext: { agentId: 'a1', tenantId: 't1' },
  };
  return { controller, rateLimiter, recorder, egressScope, req };
}

describe('ProxyController passthrough routes', () => {
  beforeEach(() => {
    seenScopes.length = 0;
    seenSignals.length = 0;
    seenOutboundUrls.length = 0;
    seenProviderUrls.length = 0;
  });

  it('embeddings run on the service engine, under the rate limits, with an abort signal', async () => {
    const { controller, rateLimiter, req } = build();
    const execute = jest.fn().mockResolvedValue(undefined);
    Object.assign(controller, { serviceProxy: { execute } });
    await controller.embeddings({ ...req, headers: {} } as never, fakeRes() as never);
    expect(execute).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: 't1',
        agentId: 'a1',
        def: expect.objectContaining({ kind: 'embeddings' }),
        signal: expect.any(AbortSignal),
      }),
      expect.anything(),
    );
    expect(rateLimiter.checkLimit).toHaveBeenCalledWith('t1');
    expect(rateLimiter.checkIpLimit).toHaveBeenCalledWith('10.0.0.1');
    expect(rateLimiter.acquireSlot).toHaveBeenCalledWith('t1');
    expect(rateLimiter.releaseSlot).toHaveBeenCalledWith('t1');
  });

  it('count_tokens to Anthropic also uses the egress scope and records provider/model/status', async () => {
    const { controller, recorder, egressScope, req } = build();
    req.body = { model: 'anthropic/claude-sonnet-4-5', messages: [] } as never;
    const res = fakeRes();
    await controller.countTokens(req as never, res as never);
    expect(seenScopes).toEqual([expect.objectContaining({ tenantId: egressScope.tenantId })]);
    expect(seenSignals[0]).toBeInstanceOf(AbortSignal);
    expect(recorder.recordPassthroughCall).toHaveBeenCalledWith(
      req.ingestionContext,
      expect.objectContaining({
        kind: 'count_tokens',
        provider: 'anthropic',
        model: 'claude-sonnet-4-5',
        status: 'ok',
      }),
    );
  });

  it('count_tokens honours the account URL override via fetchProviderUrl instead of the default host', async () => {
    const { controller, egressScope, req } = build();
    (
      controller as unknown as { proxyService: { resolvePassthroughCredentials: jest.Mock } }
    ).proxyService.resolvePassthroughCredentials.mockResolvedValue({
      apiKey: 'sk-ant-custom',
      authType: 'api_key',
      providerUrlOverrides: { inference: 'https://corp-gw.example.com' },
      providerBaseUrlAllowsPrivate: false,
      egressScope,
    });
    req.body = { model: 'anthropic/claude-sonnet-4-5', messages: [] } as never;
    const res = fakeRes();
    await controller.countTokens(req as never, res as never);
    expect(seenOutboundUrls).toEqual([]);
    expect(seenProviderUrls).toEqual([
      {
        url: 'https://corp-gw.example.com/v1/messages/count_tokens',
        resolved: expect.objectContaining({ overridden: true, allowPrivate: false }),
      },
    ]);
    expect(seenScopes).toEqual([expect.objectContaining({ tenantId: egressScope.tenantId })]);
  });

  it('input_tokens never sends an OpenAI subscription token to the API-key host', async () => {
    const { controller, egressScope, req } = build();
    (
      controller as unknown as { proxyService: { resolvePassthroughCredentials: jest.Mock } }
    ).proxyService.resolvePassthroughCredentials.mockResolvedValue({
      apiKey: 'chatgpt-oauth-token',
      authType: 'subscription',
      egressScope,
    });
    req.body = { model: 'openai/gpt-5', input: 'hello world' } as never;
    const res = fakeRes();
    await controller.responsesInputTokens(req as never, res as never);
    expect(seenOutboundUrls).toEqual([]);
    expect(seenProviderUrls).toEqual([]);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({ input_tokens: expect.any(Number) }),
    );
  });
});
