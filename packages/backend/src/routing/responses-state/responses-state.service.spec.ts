import { HttpStatus } from '@nestjs/common';
import type { Response as ExpressResponse } from 'express';
import { ThinkerError } from '../../common/errors/thinker-error';
import {
  MAX_BACKGROUND_JOBS_PER_TENANT,
  MAX_JOB_EVENTS,
  ResponsesStateService,
  type ProxyRequest,
} from './responses-state.service';

function makeReq(body: Record<string, unknown>, tenantId = 't1'): ProxyRequest {
  return {
    headers: {},
    ip: '127.0.0.1',
    body,
    ingestionContext: { tenantId, agentId: 'a1', agentName: 'bot', userId: null },
  } as unknown as ProxyRequest;
}

interface MockRes {
  statusCode: number;
  body: unknown;
  status: jest.Mock<MockRes, [number]>;
  json: jest.Mock<MockRes, [unknown]>;
  setHeader: jest.Mock;
  flushHeaders: jest.Mock;
  write: jest.Mock;
  end: jest.Mock;
  once: jest.Mock;
}

function makeRes(): MockRes {
  const res: MockRes = {
    statusCode: 200,
    body: undefined,
    status: jest.fn((code: number): MockRes => {
      res.statusCode = code;
      return res;
    }),
    json: jest.fn((payload: unknown): MockRes => {
      res.body = payload;
      return res;
    }),
    setHeader: jest.fn(),
    flushHeaders: jest.fn(),
    write: jest.fn(),
    end: jest.fn(),
    once: jest.fn(),
  };
  return res;
}

describe('ResponsesStateService background job limits (task 174)', () => {
  const makeStore = () => ({
    save: jest.fn(async () => undefined),
    heartbeat: jest.fn(async () => undefined),
    chain: jest.fn(async () => []),
    conversationItems: jest.fn(async () => []),
    appendConversationItems: jest.fn(async () => undefined),
  });
  const makeWebhooks = () => ({ deliver: jest.fn() });

  it('enforces ProxyRateLimiter synchronously before creating a background job or writing to DB', async () => {
    const store = makeStore();
    const rateLimiter = {
      checkLimit: jest.fn(() => {
        throw new ThinkerError('M201', HttpStatus.TOO_MANY_REQUESTS);
      }),
      checkIpLimit: jest.fn(),
    };
    const service = new ResponsesStateService(
      store as never,
      makeWebhooks() as never,
      undefined,
      rateLimiter as never,
    );
    const res = makeRes();
    const run = jest.fn(async () => undefined);

    await expect(
      service.handle(
        makeReq({ model: 'gpt-4o', input: 'hi', background: true }),
        res as unknown as ExpressResponse,
        run,
      ),
    ).rejects.toThrow(ThinkerError);

    expect(res.json).not.toHaveBeenCalled();
    expect(store.save).not.toHaveBeenCalled();
    expect(run).not.toHaveBeenCalled();
  });

  it('caps active background jobs per tenant with 429 and removes failed jobs immediately', async () => {
    const store = makeStore();
    const rateLimiter = { checkLimit: jest.fn(), checkIpLimit: jest.fn() };
    const service = new ResponsesStateService(
      store as never,
      makeWebhooks() as never,
      undefined,
      rateLimiter as never,
    );

    // Fill tenant quota with hanging background jobs
    const resolvers: Array<() => void> = [];
    const hangingRun = () =>
      new Promise<void>((resolve) => {
        resolvers.push(resolve);
      });

    for (let i = 0; i < MAX_BACKGROUND_JOBS_PER_TENANT; i++) {
      const res = makeRes();
      await service.handle(
        makeReq({ model: 'gpt-4o', input: `job ${i}`, background: true }),
        res as unknown as ExpressResponse,
        hangingRun,
      );
      expect(res.statusCode).toBe(200);
    }

    // One more job for the same tenant is rejected synchronously with 429
    const overflowRes = makeRes();
    await service.handle(
      makeReq({ model: 'gpt-4o', input: 'overflow', background: true }),
      overflowRes as unknown as ExpressResponse,
      hangingRun,
    );
    expect(overflowRes.statusCode).toBe(429);

    // A failing job for another tenant does not linger in memory after failure
    const failRes = makeRes();
    const failRun = async (_req: ProxyRequest, detachedRes: ExpressResponse) => {
      detachedRes.status(400).end(JSON.stringify({ error: { message: 'bad model' } }));
    };
    await service.handle(
      makeReq({ model: 'bad', input: 'x', background: true }, 't2'),
      failRes as unknown as ExpressResponse,
      failRun,
    );
    await new Promise((r) => setImmediate(r));
    const failedId = (failRes.body as { id: string }).id;
    expect(service.cancel({ tenantId: 't2', agentId: 'a1' }, failedId)).toBeNull();

    // Clean up hanging jobs
    for (const resolve of resolvers) resolve();
  });

  it('caps retained events per job at MAX_JOB_EVENTS', async () => {
    const store = makeStore();
    const service = new ResponsesStateService(store as never, makeWebhooks() as never);
    const res = makeRes();
    let emitChunks!: (detachedRes: ExpressResponse) => void;
    const run = async (_req: ProxyRequest, detachedRes: ExpressResponse) => {
      emitChunks(detachedRes);
    };
    emitChunks = (detachedRes) => {
      detachedRes.status(200);
      for (let i = 0; i < MAX_JOB_EVENTS + 50; i++) {
        detachedRes.write(
          `event: response.output_text.delta\ndata: ${JSON.stringify({ type: 'response.output_text.delta', delta: 'x' })}\n\n`,
        );
      }
      detachedRes.write(
        `event: response.completed\ndata: ${JSON.stringify({ type: 'response.completed', response: { id: 'r', status: 'completed', output: [] } })}\n\n`,
      );
      detachedRes.end();
    };

    await service.handle(
      makeReq({ model: 'gpt-4o', input: 'stream many', background: true }),
      res as unknown as ExpressResponse,
      run,
    );
    await new Promise((r) => setImmediate(r));

    const id = (res.body as { id: string }).id;
    const streamRes = makeRes();
    expect(
      service.resumeStream({ tenantId: 't1', agentId: 'a1' }, id, streamRes as never, null),
    ).toBe(true);
    expect(streamRes.write.mock.calls.length).toBeLessThanOrEqual(MAX_JOB_EVENTS);
  });
});
