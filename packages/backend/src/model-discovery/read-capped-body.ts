/** Default byte limit for model-catalog responses (16 MiB). */
export const MAX_MODELS_BODY_BYTES = 16 * 1024 * 1024;

/** Byte limit when reading a non-2xx refusal body for log diagnostics (64 KiB). */
export const MAX_REFUSAL_BODY_BYTES = 64 * 1024;

export class ResponseBodyTooLargeError extends Error {
  constructor(readonly maxBytes: number) {
    super(`Response body exceeded ${maxBytes} bytes`);
    this.name = 'ResponseBodyTooLargeError';
  }
}

function abortError(signal: AbortSignal): Error {
  const reason: unknown = signal.reason;
  if (reason instanceof Error) return reason;
  const err = new Error(
    typeof reason === 'string' && reason ? reason : 'The operation was aborted',
  );
  err.name = 'AbortError';
  return err;
}

function parseContentLength(res: Response): number | null {
  const raw = res.headers?.get?.('content-length');
  if (!raw) return null;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

function raceWithSignal<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) {
    // Prevent unhandled rejection if the underlying promise rejects later.
    void promise.catch(() => undefined);
    return Promise.reject(abortError(signal));
  }
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(abortError(signal));
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (err) => {
        signal.removeEventListener('abort', onAbort);
        reject(err);
      },
    );
  });
}

export interface ReadTextCappedOptions {
  signal?: AbortSignal;
  /** When true, stops reading at `maxBytes` and returns the prefix instead of throwing. */
  truncate?: boolean;
}

/**
 * Reads a `Response` body as UTF-8 text while enforcing a strict byte ceiling
 * and honoring an optional `AbortSignal` throughout the body stream.
 */
export async function readTextCapped(
  res: Response,
  maxBytes: number,
  options: ReadTextCappedOptions = {},
): Promise<string> {
  const { signal, truncate = false } = options;

  if (signal?.aborted) {
    void res.body?.cancel?.().catch(() => undefined);
    throw abortError(signal);
  }

  const contentLength = parseContentLength(res);
  if (!truncate && contentLength !== null && contentLength > maxBytes) {
    void res.body?.cancel?.().catch(() => undefined);
    throw new ResponseBodyTooLargeError(maxBytes);
  }

  if (res.body && typeof res.body.getReader === 'function') {
    const reader = res.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let text = '';
    let totalBytes = 0;

    const onAbort = () => {
      void reader.cancel(abortError(signal!)).catch(() => undefined);
    };
    signal?.addEventListener('abort', onAbort, { once: true });

    try {
      while (true) {
        if (signal?.aborted) {
          void reader.cancel(abortError(signal)).catch(() => undefined);
          throw abortError(signal);
        }
        const { done, value } = await raceWithSignal(reader.read(), signal);
        if (signal?.aborted) {
          void reader.cancel(abortError(signal)).catch(() => undefined);
          throw abortError(signal);
        }
        if (done) break;
        if (!value || value.byteLength === 0) continue;

        if (totalBytes + value.byteLength > maxBytes) {
          if (truncate) {
            const remaining = maxBytes - totalBytes;
            if (remaining > 0) {
              text += decoder.decode(value.subarray(0, remaining), { stream: true });
            }
            await reader.cancel().catch(() => undefined);
            break;
          }
          await reader.cancel().catch(() => undefined);
          throw new ResponseBodyTooLargeError(maxBytes);
        }

        totalBytes += value.byteLength;
        text += decoder.decode(value, { stream: true });
      }
      text += decoder.decode();
      return text;
    } finally {
      signal?.removeEventListener('abort', onAbort);
      try {
        reader.releaseLock();
      } catch {
        // Reader may already be released or closed.
      }
    }
  }

  const text = await raceWithSignal(res.text(), signal);
  const byteLength = Buffer.byteLength(text, 'utf8');
  if (byteLength > maxBytes) {
    if (truncate) {
      return Buffer.from(text, 'utf8').subarray(0, maxBytes).toString('utf8');
    }
    throw new ResponseBodyTooLargeError(maxBytes);
  }
  return text;
}

/**
 * Reads and parses a JSON `Response` body with a strict byte ceiling and an
 * optional `AbortSignal` that stays active until the body finishes reading.
 */
export async function readJsonCapped(
  res: Response,
  maxBytes: number = MAX_MODELS_BODY_BYTES,
  signal?: AbortSignal,
): Promise<unknown> {
  if (signal?.aborted) {
    void res.body?.cancel?.().catch(() => undefined);
    throw abortError(signal);
  }

  const contentLength = parseContentLength(res);
  if (contentLength !== null && contentLength > maxBytes) {
    void res.body?.cancel?.().catch(() => undefined);
    throw new ResponseBodyTooLargeError(maxBytes);
  }

  if (res.body && typeof res.body.getReader === 'function') {
    const text = await readTextCapped(res, maxBytes, { signal });
    return JSON.parse(text);
  }

  // Fallback for mocked Response-like objects without a body stream (unit tests).
  return await raceWithSignal(res.json(), signal);
}
