import { EventEmitter } from 'node:events';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { HttpStatus } from '@nestjs/common';
import { WebSocket } from 'ws';
import { ThinkerError } from '../../common/errors/thinker-error';
import { AgentKeyAuthGuard } from '../../otlp/guards/agent-key-auth.guard';
import { ProxyController } from '../proxy/proxy.controller';
import { isRateLimitChecked, ProxyRateLimiter } from '../proxy/proxy-rate-limiter';
import {
  BoundedConnectionMemory,
  keepAlive,
  MAX_WS_CONNECTIONS_PER_TENANT,
  MAX_WS_PENDING_TURNS,
  MAX_WS_REMEMBERED_ENTRIES,
  ResponsesSocketService,
} from './responses-socket.service';

describe('BoundedConnectionMemory (task 175)', () => {
  it('enforces entry count and total byte budget via LRU eviction', () => {
    const mem = new BoundedConnectionMemory(4, 200);
    for (let i = 0; i < 10; i++) {
      mem.set(`r${i}`, [{ role: 'user', content: `msg-${i}` }]);
    }
    expect(mem.size).toBeLessThanOrEqual(4);
    expect(mem.bytes).toBeLessThanOrEqual(200);

    // Oversized single entry is refused rather than bypassing the byte budget
    expect(() => mem.set('huge', [{ role: 'user', content: 'x'.repeat(500) }])).toThrow(RangeError);
    expect(mem.has('huge')).toBe(false);
  });
});

describe('ResponsesSocketService limits (task 175)', () => {
  let server: Server;
  let port: number;
  let service: ResponsesSocketService;
  let rateLimiter: { checkLimit: jest.Mock; checkIpLimit: jest.Mock };
  let runResponses: jest.Mock;
  let guard: { authenticate: jest.Mock };

  beforeEach(async () => {
    server = createServer();
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    port = (server.address() as AddressInfo).port;
    rateLimiter = { checkLimit: jest.fn(), checkIpLimit: jest.fn() };
    runResponses = jest.fn(async (_req, res) => {
      res.status(200).end('data: {"type":"response.completed","response":{"id":"r"}}\n\n');
    });

    guard = {
      authenticate: jest.fn(async (req: Record<string, unknown>) => {
        req.ingestionContext = { tenantId: 't1', agentId: 'a1', agentName: 'bot', userId: null };
        return true;
      }),
    };
    const modules = {
      get: jest.fn((token: unknown) => {
        if (token === AgentKeyAuthGuard) return guard;
        if (token === ProxyController) return { runResponses };
        if (token === ProxyRateLimiter) return rateLimiter;
        return null;
      }),
    };
    const adapter = { httpAdapter: { getHttpServer: () => server } };
    service = new ResponsesSocketService(adapter as never, modules as never);
    service.onApplicationBootstrap();
  });

  afterEach(async () => {
    service.onApplicationShutdown();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  function openClient(): Promise<{
    ws: WebSocket;
    nextMessage: () => Promise<Record<string, unknown>>;
  }> {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/v1/responses`, {
        headers: { authorization: 'Bearer thk_test' },
      });
      const queue: Record<string, unknown>[] = [];
      const waiters: Array<(msg: Record<string, unknown>) => void> = [];
      ws.on('message', (data) => {
        const parsed = JSON.parse(String(data)) as Record<string, unknown>;
        const w = waiters.shift();
        if (w) w(parsed);
        else queue.push(parsed);
      });
      const nextMessage = () =>
        queue.length > 0
          ? Promise.resolve(queue.shift()!)
          : new Promise<Record<string, unknown>>((r) => waiters.push(r));
      ws.once('open', () => resolve({ ws, nextMessage }));
      ws.once('error', reject);
    });
  }

  it('bounds warmUp (generate: false) memory to MAX_WS_REMEMBERED_ENTRIES and enforces rate limit', async () => {
    const { ws, nextMessage } = await openClient();
    try {
      let lastId: string | undefined;
      for (let i = 0; i < MAX_WS_REMEMBERED_ENTRIES + 4; i++) {
        ws.send(
          JSON.stringify({
            type: 'response.create',
            generate: false,
            previous_response_id: lastId,
            input: `step-${i}`,
          }),
        );
        const created = await nextMessage();
        const completed = await nextMessage();
        expect(created.type).toBe('response.created');
        expect(completed.type).toBe('response.completed');
        lastId = (completed.response as { id: string }).id;
      }
      expect(rateLimiter.checkLimit).toHaveBeenCalledTimes(1 + MAX_WS_REMEMBERED_ENTRIES + 4);

      // Rate limit error returns 429 error frame
      rateLimiter.checkLimit.mockImplementationOnce(() => {
        throw new ThinkerError('M201', HttpStatus.TOO_MANY_REQUESTS);
      });
      ws.send(JSON.stringify({ type: 'response.create', generate: false, input: 'blocked' }));
      const errMsg = await nextMessage();
      expect(errMsg).toMatchObject({ type: 'error', status: 429 });
    } finally {
      ws.close();
    }
  });

  it('rejects messages exceeding the per-connection queue depth with 429', async () => {
    const gate = new EventEmitter();
    runResponses.mockImplementation(
      () => new Promise<void>((resolve) => gate.once('release', resolve)),
    );
    const { ws, nextMessage } = await openClient();
    try {
      // Send 1 active + MAX_WS_PENDING_TURNS queued + 1 overflow
      for (let i = 0; i < 1 + MAX_WS_PENDING_TURNS + 1; i++) {
        ws.send(JSON.stringify({ type: 'response.create', model: 'gpt-4o', input: `m${i}` }));
      }
      const errMsg = await nextMessage();
      expect(errMsg).toMatchObject({
        type: 'error',
        status: 429,
        error: { code: 'too_many_pending_messages' },
      });
    } finally {
      gate.emit('release');
      ws.close();
    }
  });

  it('caps concurrent WebSocket connections per tenant with HTTP 429 on upgrade', async () => {
    const opened: WebSocket[] = [];
    try {
      for (let i = 0; i < MAX_WS_CONNECTIONS_PER_TENANT; i++) {
        const { ws } = await openClient();
        opened.push(ws);
      }

      const status = await new Promise<number>((resolve, reject) => {
        const extra = new WebSocket(`ws://127.0.0.1:${port}/v1/responses`, {
          headers: { authorization: 'Bearer thk_test' },
        });
        extra.once('unexpected-response', (_req, res) => {
          resolve(res.statusCode ?? 0);
          extra.terminate();
        });
        extra.once('open', () => {
          extra.close();
          resolve(101);
        });
        extra.once('error', (err) => {
          if (!/429/.test(err.message)) reject(err);
        });
      });
      expect(status).toBe(429);

      // Closing one connection frees its slot immediately
      const closed = opened.pop()!;
      await new Promise<void>((resolve) => {
        closed.once('close', () => resolve());
        closed.close();
      });
      await new Promise((r) => setTimeout(r, 30));
      const { ws: reopened } = await openClient();
      opened.push(reopened);
    } finally {
      for (const ws of opened) ws.close();
    }
  });

  it('re-validates agent key on every turn and closes socket immediately when revoked (task 176)', async () => {
    const { ws, nextMessage } = await openClient();
    const closed = new Promise<number>((resolve) => ws.once('close', (code) => resolve(code)));
    // Revoke key after upgrade
    guard.authenticate.mockRejectedValueOnce(new ThinkerError('M004', HttpStatus.UNAUTHORIZED));

    ws.send(JSON.stringify({ type: 'response.create', model: 'gpt-4o', input: 'after-revoke' }));
    const errMsg = await nextMessage();
    expect(errMsg).toMatchObject({ type: 'error', status: 401 });
    expect(await closed).toBe(1008);
    expect(runResponses).not.toHaveBeenCalled();
  });

  it('does not leak upgrade markRateLimitChecked onto per-turn detachedRequest views (task 176)', async () => {
    let seenChecked: boolean | null = null;
    runResponses.mockImplementationOnce(async (view: object, res: { end: () => void }) => {
      seenChecked = isRateLimitChecked(view);
      res.end();
    });
    const { ws } = await openClient();
    ws.send(JSON.stringify({ type: 'response.create', model: 'gpt-4o', input: 'turn-1' }));
    await new Promise((r) => setTimeout(r, 80));
    expect(seenChecked).toBe(false);
    ws.close();
  });

  it('rejects WebSocket upgrade with HTTP 429 when ProxyRateLimiter denies the upgrade (task 176)', async () => {
    rateLimiter.checkLimit.mockImplementationOnce(() => {
      throw new ThinkerError('M201', HttpStatus.TOO_MANY_REQUESTS);
    });
    const status = await new Promise<number>((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/v1/responses`, {
        headers: { authorization: 'Bearer thk_test' },
      });
      ws.on('unexpected-response', (_req, res) => resolve(res.statusCode ?? 0));
      ws.on('open', () => {
        ws.close();
        reject(new Error('Expected 429 refusal on upgrade'));
      });
    });
    expect(status).toBe(429);
  });

  it('terminates half-open WebSockets that miss pong and keeps responsive ones alive (task 176)', async () => {
    const deadSocket = Object.assign(new EventEmitter(), {
      readyState: WebSocket.OPEN,
      ping: jest.fn(),
      terminate: jest.fn(),
    });
    keepAlive(deadSocket as never, 20);
    await new Promise((r) => setTimeout(r, 70));
    expect(deadSocket.ping).toHaveBeenCalled();
    expect(deadSocket.terminate).toHaveBeenCalled();
    deadSocket.emit('close');

    const liveEmitter = new EventEmitter();
    const liveSocket = Object.assign(liveEmitter, {
      readyState: WebSocket.OPEN,
      ping: jest.fn((): void => {
        liveEmitter.emit('pong');
      }),
      terminate: jest.fn(),
    });
    keepAlive(liveSocket as never, 20);
    await new Promise((r) => setTimeout(r, 70));
    expect(liveSocket.ping).toHaveBeenCalled();
    expect(liveSocket.terminate).not.toHaveBeenCalled();
    liveSocket.emit('close');
  });
});
