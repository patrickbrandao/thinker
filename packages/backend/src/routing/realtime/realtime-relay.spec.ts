import { EventEmitter } from 'node:events';
import type { AddressInfo } from 'node:net';
import { HttpStatus } from '@nestjs/common';
import { WebSocket, WebSocketServer } from 'ws';
import { ThinkerError } from '../../common/errors/thinker-error';
import type { Json } from '../responses-state/responses-items';
import { geminiUsage, openAiRealtime, openAiUsage, realtimeCost } from './realtime-dialects';
import { RealtimeRelayService } from './realtime-relay.service';

const USAGE = {
  input_tokens: 130,
  output_tokens: 60,
  input_token_details: {
    text_tokens: 30,
    audio_tokens: 100,
    cached_tokens: 50,
    cached_tokens_details: { text_tokens: 10, audio_tokens: 40 },
  },
  output_token_details: { text_tokens: 10, audio_tokens: 50 },
};

describe('realtime usage and cost', () => {
  it('splits tokens by modality and prices each', () => {
    const usage = openAiUsage(USAGE);
    expect(usage).toMatchObject({
      textIn: 20,
      audioIn: 60,
      cachedTextIn: 10,
      cachedAudioIn: 40,
      textOut: 10,
      audioOut: 50,
    });
    expect(realtimeCost('openai', 'gpt-realtime-2.1', usage)).toBeCloseTo(
      (20 * 4 + 60 * 32 + 10 * 0.4 + 40 * 0.4 + 10 * 24 + 50 * 64) / 1e6,
      10,
    );
  });

  it('bills xAI by the minute and Gemini by modality', () => {
    const turn = openAiRealtime.turn({
      type: 'response.done',
      response: { id: 'r', status: 'completed', usage: { input_tokens: 0, output_tokens: 0 } },
      usage: { output_audio_seconds: 30 },
    })!;
    expect(realtimeCost('xai', 'grok-voice-latest', turn.usage)).toBeCloseTo(0.04, 10);
    const gemini = geminiUsage({
      promptTokenCount: 58,
      responseTokenCount: 57,
      thoughtsTokenCount: 24,
      responseTokensDetails: [{ modality: 'AUDIO', tokenCount: 57 }],
    });
    expect(realtimeCost('google', 'gemini-4-live', gemini)).toBeCloseTo(
      (58 * 0.75 + 24 * 4.5 + 57 * 12) / 1e6,
      10,
    );
  });

  it('gives no cost for a model without a known price', () => {
    expect(realtimeCost('openai', 'gpt-unknown', openAiUsage(USAGE))).toBeNull();
  });
});

describe('RealtimeRelayService', () => {
  let provider: WebSocketServer;
  let gateway: WebSocketServer;
  let received: { url: string; auth?: string; messages: Json[] }[];
  let rows: Json[];
  let attempts: Json[];
  let limit: Json | null;
  let refuseModel: string | null;

  let urlSecurityOverride: { overridden: boolean; allowPrivate: boolean } | undefined;
  let apiRootOverride: string | undefined;

  const address = (server: WebSocketServer) =>
    `ws://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const hop = (model: string) => ({
    route: { provider: 'openai', authType: 'api_key', model },
    credentials: { ok: true, tenantProviderId: 'tp', keyLabel: 'Default' },
    target: {
      provider: 'openai',
      endpointKey: 'openai',
      authType: 'api_key',
      model,
      apiRoot: apiRootOverride ?? `${address(provider).replace('ws', 'http')}/v1`,
    },
    authHeaders: { Authorization: 'Bearer provider-key', 'Content-Type': 'application/json' },
    egress: null,
    urlSecurity: urlSecurityOverride,
  });

  beforeEach(async () => {
    received = [];
    rows = [];
    attempts = [];
    limit = null;
    refuseModel = null;
    urlSecurityOverride = undefined;
    apiRootOverride = undefined;
    provider = new WebSocketServer({ port: 0, host: '127.0.0.1' });
    provider.on('connection', (socket, req) => {
      const call = { url: req.url!, auth: req.headers.authorization, messages: [] as Json[] };
      received.push(call);
      if (refuseModel && req.url!.includes(refuseModel)) {
        socket.send(JSON.stringify({ type: 'error', error: { message: 'no such model' } }));
        socket.close(3003);
        return;
      }
      socket.send(JSON.stringify({ type: 'session.created', session: {} }));
      socket.on('message', (data) => {
        const event = JSON.parse(String(data)) as Json;
        call.messages.push(event);
        if (event.type !== 'response.create') return;
        socket.send(JSON.stringify({ type: 'response.created', response: { id: 'r1' } }));
        socket.send(
          JSON.stringify({
            type: 'response.done',
            response: { id: 'r1', status: 'completed', usage: USAGE },
          }),
        );
      });
    });
    gateway = new WebSocketServer({ port: 0, host: '127.0.0.1' });
    await Promise.all(
      [provider, gateway].map((s) => new Promise((resolve) => s.once('listening', resolve))),
    );

    const routes = new Map<string, (socket: WebSocket, req: unknown) => void>();
    const repo = (into: Json[]) => ({
      create: (row: Json) => row,
      save: (row: Json) => Promise.resolve(into.push(row)),
    });
    new RealtimeRelayService(
      { register: (path: string, route: never) => routes.set(path, route) } as never,
      {
        hops: (_agent: unknown, model: string) =>
          Promise.resolve({
            hops: model === 'nothing' ? [] : model.split(',').map(hop),
            virtualModel: null,
          }),
      } as never,
      repo(rows) as never,
      repo(attempts) as never,
      { checkLimits: () => Promise.resolve(limit) } as never,
    ).onModuleInit();
    gateway.on('connection', (socket, req) =>
      routes.get('/v1/realtime')!(
        socket,
        Object.assign(req, {
          ingestionContext: { tenantId: 't', agentId: 'a', agentName: 'n', userId: 'u' },
        }),
      ),
    );
  });

  afterEach(() => {
    for (const server of [provider, gateway]) {
      for (const client of server.clients) client.terminate();
      server.close();
    }
  });

  function connect(model: string) {
    const socket = new WebSocket(`${address(gateway)}/v1/realtime?model=${model}`);
    const seen = new EventEmitter();
    const events: Json[] = [];
    socket.on('message', (data) => {
      const event = JSON.parse(String(data)) as Json;
      events.push(event);
      seen.emit(String(event.type), event);
    });
    const wait = (type: string): Promise<Json> => {
      const found = events.find((event) => event.type === type);
      return found
        ? Promise.resolve(found)
        : new Promise((resolve) => seen.once(type, resolve as (value: unknown) => void));
    };
    return { socket, wait };
  }

  const recorded = async (list: Json[]) => {
    for (let i = 0; i < 100 && list.length === 0; i++) await new Promise((r) => setTimeout(r, 20));
    return list[0];
  };

  it('relays a session with the provider key and records each turn', async () => {
    const { socket, wait } = connect('gpt-realtime-2.1');
    // Sent before the provider accepted: held, then delivered in order.
    socket.once('open', () => {
      socket.send(
        JSON.stringify({ type: 'session.update', session: { model: 'voice', instructions: 'x' } }),
      );
      socket.send(JSON.stringify({ type: 'response.create' }));
    });
    await wait('session.created');
    await wait('response.done');

    expect(received[0]).toMatchObject({
      url: '/v1/realtime?model=gpt-realtime-2.1',
      auth: 'Bearer provider-key',
    });
    expect(received[0].messages).toEqual([
      { type: 'session.update', session: { instructions: 'x' } },
      { type: 'response.create' },
    ]);
    expect(await recorded(attempts)).toMatchObject({
      model: 'gpt-realtime-2.1',
      input_tokens: 130,
      output_tokens: 60,
      cache_read_tokens: 50,
      status: 'success',
      upstream_generation_id: 'r1',
    });
    expect(attempts[0].cost_usd).toBeGreaterThan(0);
    expect(rows[0]).toMatchObject({ api_mode: 'realtime', status: 'success' });
    socket.close();
  });

  it('tries the next route when one refuses the session', async () => {
    refuseModel = 'first';
    const { socket, wait } = connect('first,second');
    await wait('session.created');
    expect(received.map((call) => call.url)).toEqual([
      '/v1/realtime?model=first',
      '/v1/realtime?model=second',
    ]);
    socket.close();
  });

  it('reports the refusal when no route is left, and records it', async () => {
    refuseModel = 'first';
    const { wait } = connect('first');
    expect(await wait('error')).toMatchObject({ error: { message: 'no such model' } });
    expect(await recorded(rows)).toMatchObject({ status: 'failed', error_origin: 'provider' });
  });

  it('refuses unknown models and spent limits', async () => {
    expect(await connect('nothing').wait('error')).toMatchObject({ error: { code: 'M302' } });
    limit = { metricType: 'cost', actual: 2, threshold: 1, period: 'day' };
    expect(await connect('gpt-realtime').wait('error')).toMatchObject({ error: { code: 'M200' } });
    expect(received).toHaveLength(0);
  });

  it('blocks private and metadata overridden URLs and sanitizes upstream socket errors (task 171)', async () => {
    // 1. Overridden URL pointing to loopback with allowPrivate: false is blocked before connecting.
    urlSecurityOverride = { overridden: true, allowPrivate: false };
    const privateErr = (await connect('gpt-realtime').wait('error')) as {
      error: { message: string };
    };
    expect(privateErr.error.message).toContain('URL is not allowed');
    expect(privateErr.error.message).not.toContain('127.0.0.1');
    expect(received).toHaveLength(0);

    // 2. Cloud metadata address is blocked even when allowPrivate: true.
    urlSecurityOverride = { overridden: true, allowPrivate: true };
    apiRootOverride = 'http://169.254.169.254/v1';
    const metaErr = (await connect('gpt-realtime').wait('error')) as {
      error: { message: string };
    };
    expect(metaErr.error.message).toContain('URL is not allowed');
    expect(metaErr.error.message).not.toContain('169.254.169.254');
    expect(received).toHaveLength(0);

    // 3. Socket connection error does not leak internal IP/port or ECONNREFUSED details.
    urlSecurityOverride = undefined;
    apiRootOverride = 'http://127.0.0.1:1/v1';
    const connErr = (await connect('gpt-realtime').wait('error')) as {
      error: { message: string };
    };
    expect(connErr.error.message).toBe('Provider openai did not answer.');
    expect(connErr.error.message).not.toContain('127.0.0.1');
    expect(connErr.error.message).not.toContain('ECONNREFUSED');
  });

  it('enforces rate limiter (M201/M203), releases slots, revokes credentials on both sockets, and times out idle Gemini Live setup (task 176)', async () => {
    const savedRequests: Array<Record<string, unknown>> = [];
    const rateLimiter = {
      checkLimit: jest.fn<void, []>(() => {
        throw new ThinkerError('M201', HttpStatus.TOO_MANY_REQUESTS);
      }),
      checkIpLimit: jest.fn(),
      acquireSlot: jest.fn(),
      releaseSlot: jest.fn(),
    };
    const fakeSockets = { register: jest.fn() };
    const relay = new RealtimeRelayService(
      fakeSockets as never,
      { hops: async () => ({ hops: [], virtualModel: null }) } as never,
      {
        create: (x: Record<string, unknown>) => x,
        save: jest.fn(async (x: Record<string, unknown>) => {
          savedRequests.push(x);
        }),
      } as never,
      { create: (x: unknown) => x, save: jest.fn() } as never,
      undefined,
      rateLimiter as never,
      undefined,
    );

    // 1. Rate limit refusal (M201) on openAi records HTTP 429 and closes client with 1008
    const fakeClient = Object.assign(new EventEmitter(), {
      readyState: WebSocket.OPEN,
      send: jest.fn(),
      close: jest.fn(),
    });
    await (relay as unknown as { openAi: (c: WebSocket, r: unknown) => Promise<void> }).openAi(
      fakeClient as never,
      {
        url: '/v1/realtime?model=gpt-realtime',
        ip: '127.0.0.1',
        headers: {},
        ingestionContext: { tenantId: 't1', agentId: 'a1', agentName: 'bot', userId: null },
      },
    );
    expect(fakeClient.send).toHaveBeenCalledWith(expect.stringContaining('M201'));
    expect(fakeClient.close).toHaveBeenCalledWith(1008);
    expect(savedRequests[0]?.error_http_status).toBe(429);

    // 2. M203 concurrency refusal records HTTP 429; acquired slot is released when hops fail
    rateLimiter.checkLimit.mockImplementation(() => undefined);
    rateLimiter.acquireSlot.mockImplementationOnce(() => {
      throw new ThinkerError('M203', HttpStatus.TOO_MANY_REQUESTS);
    });
    const m203Client = Object.assign(new EventEmitter(), {
      readyState: WebSocket.OPEN,
      send: jest.fn(),
      close: jest.fn(),
    });
    await (relay as unknown as { openAi: (c: WebSocket, r: unknown) => Promise<void> }).openAi(
      m203Client as never,
      {
        url: '/v1/realtime?model=gpt-realtime',
        ip: '127.0.0.1',
        headers: {},
        ingestionContext: { tenantId: 't1', agentId: 'a1', agentName: 'bot', userId: null },
      },
    );
    expect(m203Client.send).toHaveBeenCalledWith(expect.stringContaining('M203'));
    expect(savedRequests[1]?.error_http_status).toBe(429);

    const noHopClient = Object.assign(new EventEmitter(), {
      readyState: WebSocket.OPEN,
      send: jest.fn(),
      close: jest.fn(),
    });
    await (relay as unknown as { openAi: (c: WebSocket, r: unknown) => Promise<void> }).openAi(
      noHopClient as never,
      {
        url: '/v1/realtime?model=gpt-realtime',
        ip: '127.0.0.1',
        headers: {},
        ingestionContext: { tenantId: 't1', agentId: 'a1', agentName: 'bot', userId: null },
      },
    );
    expect(rateLimiter.acquireSlot).toHaveBeenCalledWith('t1');
    expect(rateLimiter.releaseSlot).toHaveBeenCalledWith('t1');

    // 3. Per-turn credential revocation in follow() immediately closes BOTH client and upstream
    const revokedGuard = {
      authenticate: jest.fn().mockRejectedValue(new ThinkerError('M004', HttpStatus.UNAUTHORIZED)),
    };
    const relayWithGuard = new RealtimeRelayService(
      fakeSockets as never,
      { hops: async () => ({ hops: [], virtualModel: null }) } as never,
      { create: (x: unknown) => x, save: jest.fn() } as never,
      { create: (x: unknown) => x, save: jest.fn() } as never,
      undefined,
      undefined,
      revokedGuard as never,
    );
    const liveClient = Object.assign(new EventEmitter(), {
      readyState: WebSocket.OPEN,
      send: jest.fn(),
      close: jest.fn(),
    });
    const liveUpstream = Object.assign(new EventEmitter(), {
      readyState: WebSocket.OPEN,
      close: jest.fn(),
    });
    const fakeSession = {
      req: {
        ip: '127.0.0.1',
        headers: {},
        ingestionContext: { tenantId: 't1', agentId: 'a1', agentName: 'bot', userId: null },
      },
      client: liveClient,
      dialect: openAiRealtime,
      model: 'gpt-realtime',
      virtualModel: null,
      startedAt: Date.now(),
      transcriptionModel: null,
    };
    const fakeHop = {
      route: { provider: 'openai', model: 'gpt-realtime', authType: 'api_key' },
      target: { endpointKey: 'openai' },
      credentials: { tenantProviderId: 'tp-1', keyLabel: 'default' },
    };
    await (
      relayWithGuard as unknown as {
        follow: (s: unknown, h: unknown, d: Buffer, u: WebSocket) => Promise<void>;
      }
    ).follow(
      fakeSession,
      fakeHop,
      Buffer.from(
        JSON.stringify({
          type: 'response.done',
          response: {
            id: 'resp_1',
            status: 'completed',
            usage: { input_tokens: 1, output_tokens: 1 },
          },
        }),
      ),
      liveUpstream as never,
    );
    expect(liveUpstream.close).toHaveBeenCalled();
    expect(liveClient.close).toHaveBeenCalledWith(1008, 'Credential no longer valid');

    // 4. Gemini setup timeout closes idle client
    const idleClient = Object.assign(new EventEmitter(), {
      readyState: WebSocket.OPEN,
      send: jest.fn(),
      close: jest.fn(),
    });
    await (
      relay as unknown as { gemini: (c: WebSocket, r: unknown, t: number) => Promise<void> }
    ).gemini(
      idleClient as never,
      {
        url: '/ws/google',
        ip: '127.0.0.1',
        headers: {},
        ingestionContext: { tenantId: 't1', agentId: 'a1', agentName: 'bot', userId: null },
      },
      25,
    );
    expect(idleClient.close).toHaveBeenCalledWith(1008, expect.stringContaining('Timed out'));
  });
});
