import express from 'express';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'http';
import type { AddressInfo } from 'net';
import { PassthroughController } from './passthrough.controller';
import { PassthroughService } from './passthrough.service';

/** The controller and service over real sockets, with a local stand-in for the provider. */
describe('passthrough end to end', () => {
  const ID = '00000000-0000-4000-8000-000000000001';
  let upstream: Server;
  let gateway: Server;
  let gatewayUrl: string;
  let answer: (req: IncomingMessage, body: Buffer, res: ServerResponse) => void;
  let seen: { url: string; headers: IncomingMessage['headers']; body: Buffer } | null;
  let limit: unknown;
  let credentials: Record<string, unknown>;
  const requests = { save: jest.fn(), create: (x: unknown) => x, update: jest.fn() };
  const messages = { save: jest.fn(), create: (x: unknown) => x, update: jest.fn() };
  const resolveRouteCredentialsFor = jest.fn(async () => credentials);
  const getByModel = jest.fn(() => ({
    input_price_per_token: 0.001,
    output_price_per_token: 0.002,
  }));

  const listen = (server: Server) =>
    new Promise<string>((resolve) =>
      server.listen(0, '127.0.0.1', () =>
        resolve(`http://127.0.0.1:${(server.address() as AddressInfo).port}`),
      ),
    );

  beforeAll(async () => {
    upstream = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c: Buffer) => chunks.push(c));
      req.on('end', () => {
        const body = Buffer.concat(chunks);
        seen = { url: req.url!, headers: req.headers, body };
        answer(req, body, res);
      });
    });
    const base = await listen(upstream);
    const custom = {
      id: ID,
      alias: 'acme',
      base_url: `${base}/prefix/v1`,
      api_kind: 'openai',
      auth_header: null,
      local_type: null,
      models: [],
    };
    const localCustom = {
      id: '00000000-0000-4000-8000-000000000002',
      name: 'Local Ollama',
      alias: 'my-ollama',
      base_url: `${base}/v1`,
      api_kind: 'openai',
      auth_header: null,
      local_type: 'ollama',
      allow_private_destination: true,
      models: [],
    };
    const legacyLocalCustom = {
      id: '00000000-0000-4000-8000-000000000003',
      name: 'Ollama',
      alias: 'legacy-ollama',
      base_url: `${base}/v1`,
      api_kind: 'openai',
      auth_header: null,
      local_type: null,
      allow_private_destination: true,
      models: [],
    };
    const deniedPrivateCustom = {
      id: '00000000-0000-4000-8000-000000000004',
      name: 'Private Blocked',
      alias: 'blocked-local',
      base_url: `${base}/v1`,
      api_kind: 'openai',
      auth_header: null,
      local_type: 'ollama',
      allow_private_destination: false,
      models: [],
    };
    const service = new PassthroughService(
      requests as never,
      messages as never,
      { find: async () => [custom, localCustom, legacyLocalCustom, deniedPrivateCustom] } as never,
      { resolveRouteCredentialsFor } as never,
      { getByModel } as never,
      { checkLimits: async () => limit } as never,
    );
    const controller = new PassthroughController(service, {
      checkLimit: jest.fn(),
      checkIpLimit: jest.fn(),
      acquireSlot: jest.fn(),
      releaseSlot: jest.fn(),
    } as never);
    const app = express();
    app.use((req, res, next) => {
      Object.assign(req, {
        ingestionContext: { tenantId: 't', agentId: 'a', agentName: 'bot', userId: null },
      });
      controller.forward(req as never, res).catch(next);
    });
    gateway = createServer(app);
    gatewayUrl = await listen(gateway);
  });

  afterAll(async () => {
    await new Promise((r) => upstream.close(r));
    await new Promise((r) => gateway.close(r));
  });

  beforeEach(() => {
    jest.clearAllMocks();
    seen = null;
    limit = null;
    credentials = { ok: true, apiKey: 'real-key', tenantProviderId: 'tp', keyLabel: 'Default' };
    answer = (_req, _body, res) => res.end();
  });

  /** The records are closed right after the answer ends. */
  const recorded = async () => {
    for (let i = 0; i < 200 && requests.update.mock.calls.length === 0; i++) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  };
  const lastMessage = () => messages.update.mock.calls.at(-1)![1];
  const lastRequest = () => requests.update.mock.calls.at(-1)![1];

  it('relays a JSON call with the connection key and records usage and cost', async () => {
    answer = (_req, _body, res) => {
      res.setHeader('content-type', 'application/json');
      res.setHeader('set-cookie', 'a=b');
      res.end('{"id":"x","model":"m1","usage":{"prompt_tokens":10,"completion_tokens":5}}');
    };
    const res = await fetch(`${gatewayUrl}/passthrough/acme/v1/things?x=1`, {
      method: 'POST',
      headers: { authorization: 'Bearer thk_caller', 'content-type': 'application/json' },
      body: '{"a":1}',
    });
    expect(res.status).toBe(200);
    expect(await res.text()).toBe(
      '{"id":"x","model":"m1","usage":{"prompt_tokens":10,"completion_tokens":5}}',
    );
    expect(res.headers.get('set-cookie')).toBeNull();
    expect(seen!.url).toBe('/prefix/v1/things?x=1');
    expect(seen!.headers.authorization).toBe('Bearer real-key');
    expect(JSON.stringify(seen!.headers)).not.toContain('thk_');
    expect(seen!.body.toString()).toBe('{"a":1}');
    await recorded();
    expect(requests.save.mock.calls[0][0]).toMatchObject({
      api_mode: 'passthrough',
      request_params: { method: 'POST', path: '/v1/things' },
    });
    expect(lastMessage()).toMatchObject({
      status: 'success',
      model: 'm1',
      input_tokens: 10,
      output_tokens: 5,
    });
    expect(lastMessage().cost_usd).toBeCloseTo(0.02);
    expect(resolveRouteCredentialsFor).toHaveBeenCalledWith('a', 't', {
      provider: `custom:${ID}`,
      authType: 'api_key',
      model: '',
    });
  });

  it('streams a large binary body with its length, and a binary answer back', async () => {
    const payload = Buffer.alloc(3 * 1024 * 1024, 7);
    answer = (_req, body, res) => {
      res.setHeader('content-type', 'application/octet-stream');
      res.end(body);
    };
    const res = await fetch(`${gatewayUrl}/passthrough/acme/v1/files`, {
      method: 'POST',
      headers: { 'content-type': 'application/octet-stream' },
      body: payload,
    });
    expect(Buffer.from(await res.arrayBuffer()).equals(payload)).toBe(true);
    expect(seen!.headers['content-length']).toBe(String(payload.length));
    expect(seen!.headers['content-type']).toBe('application/octet-stream');
  });

  it('relays events as they arrive', async () => {
    let finish!: () => void;
    answer = (_req, _body, res) => {
      res.setHeader('content-type', 'text/event-stream');
      res.write('data: {"model":"m1","choices":[]}\n\n');
      finish = () =>
        res.end(
          'data: {"model":"m1","usage":{"prompt_tokens":1,"completion_tokens":2}}\n\ndata: [DONE]\n\n',
        );
    };
    const res = await fetch(`${gatewayUrl}/passthrough/acme/v1/chat/completions`, {
      method: 'POST',
      body: '{}',
    });
    const reader = res.body!.getReader();
    const first = await reader.read();
    expect(Buffer.from(first.value!).toString()).toBe('data: {"model":"m1","choices":[]}\n\n');
    finish();
    let rest = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      rest += Buffer.from(value).toString();
    }
    expect(rest.endsWith('data: [DONE]\n\n')).toBe(true);
    await recorded();
    expect(lastMessage()).toMatchObject({ input_tokens: 1, output_tokens: 2 });
  });

  it('does not bill a stored answer read again', async () => {
    answer = (_req, _body, res) => {
      res.setHeader('content-type', 'application/json');
      res.end('{"object":"batch","model":"m1","usage":{"input_tokens":10,"output_tokens":5}}');
    };
    await (await fetch(`${gatewayUrl}/passthrough/acme/v1/batches/b`)).text();
    await recorded();
    expect(lastMessage()).toMatchObject({ status: 'success' });
    expect(lastMessage().cost_usd).toBeUndefined();
  });

  it("answers the provider's own error and records it", async () => {
    answer = (_req, _body, res) => {
      res.statusCode = 422;
      res.setHeader('content-type', 'application/json');
      res.end('{"detail":"bad field"}');
    };
    const res = await fetch(`${gatewayUrl}/passthrough/acme/v1/x`, { method: 'POST', body: '{}' });
    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({ detail: 'bad field' });
    await recorded();
    expect(lastRequest()).toMatchObject({
      status: 'failed',
      error_message: 'bad field',
      error_http_status: 422,
      error_origin: 'provider',
    });
  });

  it('never follows a redirect', async () => {
    answer = (_req, _body, res) => {
      res.statusCode = 302;
      res.setHeader('location', 'http://169.254.169.254/');
      res.end();
    };
    const res = await fetch(`${gatewayUrl}/passthrough/acme/v1/x`);
    expect(res.status).toBe(502);
  });

  it('refuses admin paths, unknown providers, missing keys and spent limits before calling', async () => {
    const status = async (path: string, init?: RequestInit) =>
      (await fetch(`${gatewayUrl}${path}`, init)).status;
    expect(await status('/passthrough/acme/v1/organization/users')).toBe(403);
    expect(await status('/passthrough/nope/v1/models')).toBe(404);
    expect(await status('/passthrough/acme/v1/models', { method: 'OPTIONS' })).toBe(405);
    credentials = { ok: false, reason: 'no_provider_key', tenantProviderId: null };
    expect(await status('/passthrough/openai/v1/models')).toBe(401);
    expect(resolveRouteCredentialsFor).toHaveBeenLastCalledWith('a', 't', {
      provider: 'openai',
      authType: 'api_key',
      model: '',
    });
    credentials = { ok: true, apiKey: 'sk-ant-oat01-x', tenantProviderId: 'tp', keyLabel: 'D' };
    expect(await status('/passthrough/anthropic/v1/models')).toBe(403);
    limit = { metricType: 'cost', actual: 2, threshold: 1, period: 'day' };
    expect(await status('/passthrough/acme/v1/models')).toBe(429);
    expect(lastRequest()).toMatchObject({ status: 'failed', error_code: 'M200' });
    expect(seen).toBeNull();
  });

  it('refuses built-in local-only provider names (ollama/lmstudio/llamacpp) and enforces local admin & private-URL rules', async () => {
    // Built-in localOnly providers must not resolve synthetically to OLLAMA_HOST / local defaults.
    for (const name of ['ollama', 'lmstudio', 'llamacpp']) {
      const res = await fetch(`${gatewayUrl}/passthrough/${name}/api/pull`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{"name":"llama3"}',
      });
      expect(res.status).toBe(404);
    }
    expect(resolveRouteCredentialsFor).not.toHaveBeenCalled();
    expect(seen).toBeNull();

    // A registered local server enforces LOCAL_ADMIN_SEGMENTS (blocks /api/pull, /api/create, etc.).
    const regPull = await fetch(`${gatewayUrl}/passthrough/my-ollama/api/pull`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{"name":"llama3"}',
    });
    expect(regPull.status).toBe(403);
    expect(seen).toBeNull();

    // Legacy local custom provider (local_type: null, name: 'Ollama') also enforces isLocal: true.
    const legacyPull = await fetch(`${gatewayUrl}/passthrough/legacy-ollama/api/pull`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{"name":"llama3"}',
    });
    expect(legacyPull.status).toBe(403);
    expect(seen).toBeNull();

    // A local server with allow_private_destination: false refuses loopback/private destinations.
    const blocked = await fetch(`${gatewayUrl}/passthrough/blocked-local/api/tags`);
    expect(blocked.status).toBe(502);
    expect(seen).toBeNull();

    // Non-admin route on the registered local server works when credentials are active.
    answer = (_req, _body, res) => {
      res.setHeader('content-type', 'application/json');
      res.end('{"models":[]}');
    };
    const tags = await fetch(`${gatewayUrl}/passthrough/my-ollama/api/tags`);
    expect(tags.status).toBe(200);
    expect(resolveRouteCredentialsFor).toHaveBeenLastCalledWith('a', 't', {
      provider: 'custom:00000000-0000-4000-8000-000000000002',
      authType: 'local',
      model: '',
    });
  });
});
