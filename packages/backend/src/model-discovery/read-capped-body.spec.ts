import {
  MAX_MODELS_BODY_BYTES,
  ResponseBodyTooLargeError,
  readJsonCapped,
  readTextCapped,
} from './read-capped-body';
import { ProviderModelFetcherService } from './provider-model-fetcher.service';
import { DiscoveryRefreshService } from './discovery-refresh.service';
import type { TenantProvider } from '../entities/tenant-provider.entity';

function streamingResponse(
  chunks: Uint8Array[],
  opts: { headers?: Record<string, string>; onCancel?: () => void } = {},
): Response {
  let index = 0;
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (index < chunks.length) {
        controller.enqueue(chunks[index++]);
      } else {
        controller.close();
      }
    },
    cancel() {
      opts.onCancel?.();
    },
  });
  return new Response(stream, { status: 200, headers: opts.headers });
}

function stalledStreamResponse(onCancel?: () => void): Response {
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      // Send partial JSON opening so headers are flushed, then stall forever.
      controller.enqueue(new TextEncoder().encode('{"data":['));
    },
    cancel() {
      onCancel?.();
    },
  });
  return new Response(stream, { status: 200 });
}

describe('read-capped-body', () => {
  it('aborts a chunked stream that exceeds maxBytes and cancels the reader without buffering the rest', async () => {
    let chunksPulled = 0;
    let cancelled = false;
    const chunk = new Uint8Array(64 * 1024).fill(65); // 64 KiB
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        chunksPulled += 1;
        controller.enqueue(chunk);
      },
      cancel() {
        cancelled = true;
      },
    });
    const res = new Response(stream, { status: 200 });

    await expect(readJsonCapped(res, 256 * 1024)).rejects.toBeInstanceOf(ResponseBodyTooLargeError);
    expect(cancelled).toBe(true);
    // Should stop right after exceeding 256 KiB (5 chunks pulled, not unbounded).
    expect(chunksPulled).toBeLessThanOrEqual(6);
  });

  it('rejects immediately when Content-Length exceeds maxBytes', async () => {
    let cancelled = false;
    const res = streamingResponse([new TextEncoder().encode('{}')], {
      headers: { 'content-length': String(MAX_MODELS_BODY_BYTES + 1) },
      onCancel: () => {
        cancelled = true;
      },
    });

    await expect(readJsonCapped(res, MAX_MODELS_BODY_BYTES)).rejects.toBeInstanceOf(
      ResponseBodyTooLargeError,
    );
    expect(cancelled).toBe(true);
  });

  it('aborts a slow body stream when the signal fires after headers arrived', async () => {
    let cancelled = false;
    const res = stalledStreamResponse(() => {
      cancelled = true;
    });
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new Error('body timeout')), 40);

    try {
      const start = Date.now();
      await expect(readJsonCapped(res, MAX_MODELS_BODY_BYTES, controller.signal)).rejects.toThrow(
        /body timeout|aborted/i,
      );
      expect(Date.now() - start).toBeLessThan(1_000);
      expect(cancelled).toBe(true);
    } finally {
      clearTimeout(timer);
    }
  });

  it('truncates cleanly when truncate=true in readTextCapped', async () => {
    let cancelled = false;
    const res = streamingResponse(
      [
        new TextEncoder().encode('abcdefghij'),
        new TextEncoder().encode('klmnopqrst'),
        new TextEncoder().encode('uvwxyz0123'),
      ],
      {
        onCancel: () => {
          cancelled = true;
        },
      },
    );

    const text = await readTextCapped(res, 12, { truncate: true });
    expect(text).toBe('abcdefghijkl');
    expect(cancelled).toBe(true);
  });
});

class FastTimeoutFetcher extends ProviderModelFetcherService {
  protected override fetchTimeoutMs(): number {
    return 60;
  }
}

describe('ProviderModelFetcherService body cap and full-body timeout (033)', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it('aborts an oversized streaming /models response without OOM', async () => {
    let cancelled = false;
    let chunksPulled = 0;
    const chunk = new Uint8Array(1024 * 1024).fill(97); // 1 MiB
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        chunksPulled += 1;
        controller.enqueue(chunk);
      },
      cancel() {
        cancelled = true;
      },
    });
    global.fetch = jest.fn().mockResolvedValue(new Response(stream, { status: 200 }));

    const fetcher = new FastTimeoutFetcher();
    const models = await fetcher.fetch('openai', 'sk-test');
    expect(models).toEqual([]);
    expect(cancelled).toBe(true);
    expect(chunksPulled).toBeLessThanOrEqual(18);
  });

  it('enforces FETCH_TIMEOUT_MS across the full body read in requestModelsJson', async () => {
    let cancelled = false;
    global.fetch = jest.fn().mockResolvedValue(
      stalledStreamResponse(() => {
        cancelled = true;
      }),
    );

    const fetcher = new FastTimeoutFetcher();
    const start = Date.now();
    const models = await fetcher.fetch('openai', 'sk-test');
    expect(models).toEqual([]);
    expect(Date.now() - start).toBeLessThan(1_000);
    expect(cancelled).toBe(true);
  });

  it('enforces FETCH_TIMEOUT_MS across the full body read in fetchKiroModels', async () => {
    let cancelled = false;
    global.fetch = jest.fn().mockResolvedValue(
      stalledStreamResponse(() => {
        cancelled = true;
      }),
    );

    const fetcher = new FastTimeoutFetcher();
    const start = Date.now();
    const models = await fetcher.fetch('kiro', 'kiro-test-token');
    expect(models).toEqual([]);
    expect(Date.now() - start).toBeLessThan(1_000);
    expect(cancelled).toBe(true);
  });
});

class FastConnectionTimeoutRefresh extends DiscoveryRefreshService {
  protected override connectionTimeoutMs(): number {
    return 50;
  }
}

describe('DiscoveryRefreshService per-connection timeout (033)', () => {
  it('moves past a hung connection so subsequent connections still refresh', async () => {
    const hungProvider = { id: 'p-hung', provider: 'openai', is_active: true } as TenantProvider;
    const healthyProvider = {
      id: 'p-ok',
      provider: 'anthropic',
      is_active: true,
    } as TenantProvider;

    const providerRepo = {
      find: jest.fn().mockResolvedValue([hungProvider, healthyProvider]),
    };
    const seen: string[] = [];
    const discovery = {
      discoverModels: jest.fn((p: TenantProvider) => {
        seen.push(p.provider);
        if (p.id === 'p-hung') {
          return new Promise(() => {
            // intentionally never resolves
          });
        }
        return Promise.resolve([]);
      }),
    };

    const service = new FastConnectionTimeoutRefresh(providerRepo as never, discovery as never);

    const start = Date.now();
    await service.refreshAll();
    expect(Date.now() - start).toBeLessThan(1_000);
    expect(seen).toEqual(['openai', 'anthropic']);
  });
});
