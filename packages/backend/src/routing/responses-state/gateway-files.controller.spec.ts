import { EventEmitter } from 'node:events';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { HttpStatus } from '@nestjs/common';
import { jest } from '@jest/globals';
import { ThinkerError } from '../../common/errors/thinker-error';
import { isRateLimitChecked, ProxyRateLimitGuard } from '../proxy/proxy-rate-limiter';
import {
  AsyncJobsService,
  MAX_ASYNC_JOBS_PER_TENANT,
  MAX_ASYNC_UPLOAD_BYTES,
} from './async-jobs.service';
import { GatewayFilesController } from './gateway-files.controller';
import { GatewayStateController, MAX_CONVERSATION_ITEM_BYTES } from './gateway-state.controller';
import type { ProxyRequest } from './responses-state.service';
import { MAX_CONVERSATION_ITEMS, ResponsesStoreService } from './responses-store.service';

function makeReq(overrides: Partial<ProxyRequest> = {}): ProxyRequest {
  return {
    ip: '203.0.113.10',
    headers: {},
    body: {},
    ingestionContext: {
      tenantId: 'tenant-1',
      agentId: 'agent-1',
      agentName: 'agent',
      userId: null,
    },
    ...overrides,
  } as unknown as ProxyRequest;
}

function makeRes() {
  const emitter = new EventEmitter();
  const headers: Record<string, string> = {};
  let statusCode = 200;
  let body: unknown;
  const state = { writableEnded: false, destroyed: false };
  const res = Object.assign(emitter, {
    get writableEnded() {
      return state.writableEnded;
    },
    get destroyed() {
      return state.destroyed;
    },
    status: jest.fn((code: number): unknown => {
      statusCode = code;
      return emitter;
    }),
    setHeader: jest.fn((name: string, value: string): void => {
      headers[name.toLowerCase()] = value;
    }),
    json: jest.fn((payload: unknown): unknown => {
      body = payload;
      state.writableEnded = true;
      return emitter;
    }),
    end: jest.fn((): void => {
      state.writableEnded = true;
    }),
    destroy: jest.fn((): void => {
      state.destroyed = true;
    }),
    write: jest.fn(() => true),
    getStatus: () => statusCode,
    getBody: () => body,
    getHeaders: () => headers,
  });
  return res;
}

describe('GatewayFilesController (task 177)', () => {
  let overrideServer: Server;
  let overrideUrl: string;
  let receivedPaths: string[];
  let receivedAuth: Array<string | undefined>;
  let receivedContentTypes: Array<string | undefined>;
  let receivedBodies: string[];
  let slowStreamAborted: Promise<boolean>;
  let resolveSlowAbort: (aborted: boolean) => void;

  beforeAll(async () => {
    receivedPaths = [];
    receivedAuth = [];
    receivedContentTypes = [];
    receivedBodies = [];
    overrideServer = createServer((req, res) => {
      receivedPaths.push(req.url ?? '');
      receivedAuth.push(req.headers.authorization);
      receivedContentTypes.push(req.headers['content-type']);
      if (req.url === '/v1/files' && req.method === 'POST') {
        const chunks: Buffer[] = [];
        req.on('data', (c: Buffer) => chunks.push(c));
        req.on('end', () => {
          receivedBodies.push(Buffer.concat(chunks).toString('utf8'));
          res.writeHead(200, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ id: 'file_custom_1', filename: 'hello.txt' }));
        });
        return;
      }
      if (req.url === '/v1/files/file_redirect' && req.method === 'GET') {
        res.writeHead(307, { location: 'https://evil.example/steal' });
        res.end();
        return;
      }
      if (req.url === '/v1/files/file_slow/content') {
        res.writeHead(200, { 'content-type': 'application/octet-stream' });
        res.write('chunk-1');
        req.on('close', () => {
          resolveSlowAbort?.(true);
        });
        return;
      }
      res.writeHead(404, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: { message: 'not found' } }));
    });
    await new Promise<void>((resolve) => overrideServer.listen(0, '127.0.0.1', resolve));
    const port = (overrideServer.address() as AddressInfo).port;
    overrideUrl = `http://127.0.0.1:${port}/v1`;
  });

  afterAll(async () => {
    overrideServer.closeAllConnections?.();
    await new Promise<void>((resolve) => overrideServer.close(() => resolve()));
  });

  beforeEach(() => {
    receivedPaths = [];
    receivedAuth = [];
    receivedContentTypes = [];
    receivedBodies = [];
    slowStreamAborted = new Promise<boolean>((resolve) => {
      resolveSlowAbort = resolve;
    });
  });

  it('streams real multipart/form-data to overridden providerBaseUrl (never [object FormData] or api.openai.com)', async () => {
    const filesStore = {
      add: jest.fn(async () => undefined),
      find: jest.fn(async () => []),
      list: jest.fn(async () => []),
      remove: jest.fn(async () => undefined),
    };
    const proxy = {
      resolveRouteCredentialsFor: jest.fn(async () => ({
        ok: true,
        apiKey: 'sk-custom-secret',
        keyLabel: 'corp',
        providerBaseUrl: overrideUrl,
        providerUrlOverrides: null,
        providerBaseUrlAllowsPrivate: true,
        providerRegion: null,
        egressScope: { mode: 'direct', hops: [] },
      })),
    };
    const rateLimiter = {
      checkLimit: jest.fn(),
      checkIpLimit: jest.fn(),
      acquireSlot: jest.fn(),
      releaseSlot: jest.fn(),
    };
    const controller = new GatewayFilesController(
      filesStore as never,
      proxy as never,
      rateLimiter as never,
    );
    const res = makeRes();

    await controller.upload(
      makeReq({ body: { provider: 'openai', purpose: 'assistants' } }),
      res as never,
      {
        buffer: Buffer.from('hello world'),
        originalname: 'hello.txt',
        mimetype: 'text/plain',
        size: 11,
      },
    );

    expect(receivedPaths).toEqual(['/v1/files']);
    expect(receivedAuth).toEqual(['Bearer sk-custom-secret']);
    expect(receivedContentTypes[0]).toMatch(/^multipart\/form-data; boundary=/);
    expect(receivedBodies[0]).toContain('hello world');
    expect(receivedBodies[0]).toContain('filename="hello.txt"');
    expect(receivedBodies[0]).not.toContain('[object FormData]');
    expect(res.getStatus()).toBe(200);
    expect(res.getBody()).toMatchObject({ id: 'file_custom_1' });
    expect(rateLimiter.checkLimit).toHaveBeenCalledWith('tenant-1');
    expect(rateLimiter.acquireSlot).toHaveBeenCalledWith('tenant-1');
    expect(rateLimiter.releaseSlot).toHaveBeenCalledWith('tenant-1');
  });

  it('respects providerUrlOverrides and refuses 307 redirects on overridden URLs', async () => {
    const filesStore = {
      find: jest.fn(async () => [{ id: 'file_redirect', provider: 'openai', key_label: 'corp' }]),
    };
    const proxy = {
      resolveRouteCredentialsFor: jest.fn(async () => ({
        ok: true,
        apiKey: 'sk-override',
        keyLabel: 'corp',
        providerBaseUrl: null,
        providerUrlOverrides: { inference: overrideUrl },
        providerBaseUrlAllowsPrivate: true,
        providerRegion: null,
        egressScope: { mode: 'direct', hops: [] },
      })),
    };
    const controller = new GatewayFilesController(filesStore as never, proxy as never);
    await expect(
      controller.retrieve(makeReq(), makeRes() as never, 'file_redirect'),
    ).rejects.toThrow();
    expect(receivedPaths).toEqual(['/v1/files/file_redirect']);
  });

  it('refuses private overridden providerBaseUrl when allowPrivate is false', async () => {
    const filesStore = {
      add: jest.fn(async () => undefined),
      find: jest.fn(async () => []),
      list: jest.fn(async () => []),
      remove: jest.fn(async () => undefined),
    };
    const proxy = {
      resolveRouteCredentialsFor: jest.fn(async () => ({
        ok: true,
        apiKey: 'sk-secret',
        keyLabel: 'corp',
        providerBaseUrl: overrideUrl,
        providerUrlOverrides: null,
        providerBaseUrlAllowsPrivate: false,
        providerRegion: null,
        egressScope: { mode: 'direct', hops: [] },
      })),
    };
    const controller = new GatewayFilesController(filesStore as never, proxy as never);
    const res = makeRes();

    await controller.upload(makeReq({ body: { provider: 'openai' } }), res as never, {
      buffer: Buffer.from('secret'),
      originalname: 'a.txt',
      mimetype: 'text/plain',
      size: 6,
    });

    expect(receivedPaths).toEqual([]);
    expect(res.getStatus()).toBe(400);
  });

  it('enforces ProxyRateLimiter and ProxyRateLimitGuard on /v1/files', async () => {
    const rateLimiter = {
      checkLimit: jest.fn(() => {
        throw new ThinkerError('M201', HttpStatus.TOO_MANY_REQUESTS);
      }),
      checkIpLimit: jest.fn(),
      acquireSlot: jest.fn(),
      releaseSlot: jest.fn(),
    };
    const guard = new ProxyRateLimitGuard(rateLimiter as never);
    const req = makeReq();
    expect(() =>
      guard.canActivate({
        switchToHttp: () => ({ getRequest: () => req }),
      } as never),
    ).toThrow(ThinkerError);

    const controller = new GatewayFilesController(
      { list: jest.fn() } as never,
      {} as never,
      rateLimiter as never,
    );
    await expect(controller.list(makeReq(), makeRes() as never, {})).rejects.toThrow(ThinkerError);
  });

  it('aborts upstream download and releases slot when client disconnects from /content', async () => {
    const filesStore = {
      find: jest.fn(async () => [{ id: 'file_slow', provider: 'openai', key_label: 'corp' }]),
    };
    const proxy = {
      resolveRouteCredentialsFor: jest.fn(async () => ({
        ok: true,
        apiKey: 'sk-custom',
        keyLabel: 'corp',
        providerBaseUrl: overrideUrl,
        providerUrlOverrides: null,
        providerBaseUrlAllowsPrivate: true,
        providerRegion: null,
        egressScope: { mode: 'direct', hops: [] },
      })),
    };
    const rateLimiter = {
      checkLimit: jest.fn(),
      checkIpLimit: jest.fn(),
      acquireSlot: jest.fn(),
      releaseSlot: jest.fn(),
    };
    const controller = new GatewayFilesController(
      filesStore as never,
      proxy as never,
      rateLimiter as never,
    );
    const res = makeRes();

    await controller.content(makeReq(), res as never, 'file_slow');
    expect(rateLimiter.acquireSlot).toHaveBeenCalledWith('tenant-1');
    res.emit('close');
    expect(rateLimiter.releaseSlot).toHaveBeenCalledWith('tenant-1');
    const aborted = await Promise.race([
      slowStreamAborted,
      new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 1000)),
    ]);
    expect(aborted).toBe(true);
  });
});

describe('GatewayStateController & ResponsesStoreService (task 177)', () => {
  it('enforces ProxyRateLimiter on GatewayStateController endpoints', async () => {
    const rateLimiter = {
      checkLimit: jest.fn(() => {
        throw new ThinkerError('M201', HttpStatus.TOO_MANY_REQUESTS);
      }),
      checkIpLimit: jest.fn(),
    };
    const controller = new GatewayStateController(
      {} as never,
      {} as never,
      {} as never,
      rateLimiter as never,
    );
    await expect(controller.createConversation(makeReq(), makeRes() as never)).rejects.toThrow(
      ThinkerError,
    );
    await expect(controller.listItems(makeReq(), makeRes() as never, 'conv_1', {})).rejects.toThrow(
      ThinkerError,
    );
  });

  it('paginates conversation items in SQL with LIMIT and fetches single item with LIMIT 1', async () => {
    const queries: Array<{ sql: string; params: unknown[] }> = [];
    const db = {
      query: jest.fn(async (sql: string, params: unknown[]) => {
        queries.push({ sql, params });
        if (sql.includes('SELECT seq FROM')) return [{ seq: 42 }];
        if (sql.includes('AND id = $2')) return [{ id: 'item_1', item: { type: 'message' } }];
        return [
          { id: 'item_3', item: { type: 'message' } },
          { id: 'item_2', item: { type: 'message' } },
          { id: 'item_1', item: { type: 'message' } },
        ];
      }),
    };
    const store = new ResponsesStoreService(db as never);
    const page = await store.listConversationItems('conv_1', { limit: 2, after: 'item_4' });
    expect(page.data).toHaveLength(2);
    expect(page.has_more).toBe(true);
    expect(queries.some((q) => q.sql.includes('LIMIT $3') && q.params[2] === 3)).toBe(true);

    const ascPage = await store.listConversationItems('conv_1', { limit: 2, order: 'asc' });
    expect(ascPage.data).toHaveLength(2);
    expect(queries[queries.length - 1]?.sql).toContain('ORDER BY seq ASC');

    const single = await store.conversationItem('conv_1', 'item_1');
    expect(single).toEqual({ type: 'message', id: 'item_1' });
    expect(queries[queries.length - 1]?.sql).toContain('LIMIT 1');
  });

  it('rejects oversized conversation items and conversations exceeding MAX_CONVERSATION_ITEMS', async () => {
    const store = {
      conversation: jest.fn(async () => ({ id: 'conv_1' })),
      conversationItemCount: jest.fn(async () => MAX_CONVERSATION_ITEMS),
      appendItems: jest.fn(),
    };
    const controller = new GatewayStateController(store as never, {} as never, {} as never);

    const resLarge = makeRes();
    await controller.createItems(
      makeReq({
        body: {
          items: [
            { type: 'message', role: 'user', content: 'x'.repeat(MAX_CONVERSATION_ITEM_BYTES) },
          ],
        },
      }),
      resLarge as never,
      'conv_1',
    );
    expect(resLarge.getStatus()).toBe(413);

    const resCap = makeRes();
    await controller.createItems(
      makeReq({ body: { items: [{ type: 'message', role: 'user', content: 'hi' }] } }),
      resCap as never,
      'conv_1',
    );
    expect(resCap.getStatus()).toBe(400);
    expect(store.appendItems).not.toHaveBeenCalled();
  });
});

describe('AsyncJobsService (task 177)', () => {
  it('enforces ProxyRateLimiter before 202, marks detached view, caps jobs and multipart upload bytes, and preserves HttpException status', async () => {
    const saved: Array<Record<string, unknown>> = [];
    const store = {
      save: jest.fn(async (_owner: unknown, input: Record<string, unknown>) => {
        saved.push(input);
      }),
      heartbeat: jest.fn(async () => undefined),
    };
    const webhooks = { deliver: jest.fn() };
    const rateLimiter = {
      checkLimit: jest.fn(),
      checkIpLimit: jest.fn(),
    };
    const service = new AsyncJobsService(store as never, webhooks as never, rateLimiter as never);

    // Rate limit rejection happens before 202
    rateLimiter.checkLimit.mockImplementationOnce(() => {
      throw new ThinkerError('M201', HttpStatus.TOO_MANY_REQUESTS);
    });
    expect(() =>
      service.start(makeReq(), makeRes() as never, 'responses', async () => undefined),
    ).toThrow(ThinkerError);

    // Oversized multipart upload is rejected with 413
    const hugeRes = makeRes();
    service.start(
      makeReq({ body: { model: 'whisper-1' } }),
      hugeRes as never,
      'audio/transcriptions',
      async () => undefined,
      MAX_ASYNC_UPLOAD_BYTES + 1,
    );
    expect(hugeRes.getStatus()).toBe(413);

    // HttpException thrown inside detached runner keeps its HTTP status (429, not 500)
    const errRes = makeRes();
    service.start(makeReq({ body: { model: 'gpt-4o' } }), errRes as never, 'rerank', async () => {
      throw new ThinkerError('M203', HttpStatus.TOO_MANY_REQUESTS);
    });
    expect(errRes.getStatus()).toBe(202);
    await new Promise((r) => setTimeout(r, 20));
    const failedSave = saved.find(
      (entry) => (entry.response as Record<string, unknown>)?.status_code === 429,
    );
    expect(failedSave).toBeDefined();

    // Fill per-tenant cap and confirm view has rateLimitChecked marked
    const seenChecked: boolean[] = [];
    for (let i = 0; i < MAX_ASYNC_JOBS_PER_TENANT; i++) {
      const res = makeRes();
      service.start(
        makeReq({ body: { model: 'gpt-4o' } }),
        res as never,
        'responses',
        async (rq) => {
          seenChecked.push(isRateLimitChecked(rq));
          await new Promise(() => undefined);
        },
      );
      expect(res.getStatus()).toBe(202);
    }
    expect(seenChecked.every(Boolean)).toBe(true);

    // Next job exceeds per-tenant cap and gets 429
    const overflowRes = makeRes();
    service.start(
      makeReq({ body: { model: 'gpt-4o' } }),
      overflowRes as never,
      'responses',
      async () => undefined,
    );
    expect(overflowRes.getStatus()).toBe(429);
  });
});
