import * as express from 'express';
import { Transform } from 'node:stream';
import * as zlib from 'node:zlib';

export const API_BODY_LIMIT = '1mb';
export const PROXY_BODY_LIMIT = '512mb';
export const PROXY_BODY_LIMIT_BYTES = 512 * 1024 * 1024;
/**
 * In-flight proxy body bytes one key may hold once it already has a request
 * in flight. A single request may still use the whole budget.
 */
export const PROXY_BODY_KEY_SHARE_BYTES = PROXY_BODY_LIMIT_BYTES / 4;
/** Maximum decompressed size for compressed `/v1/*` proxy bodies (32 MiB). */
export const PROXY_DECOMPRESSED_BODY_LIMIT_BYTES = 32 * 1024 * 1024;
const ZSTD_MAX_WINDOW_LOG = 23; // 2^23 = 8 MiB max window

const BODYLESS_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Outcome of authenticating a proxy request from its headers, before its body
 * is read. Set only by createProxyPreAuthMiddleware (a symbol: no client can
 * forge it) and read back by the agent-key guard, so the key is checked once.
 */
export const PROXY_PRE_AUTH = Symbol('thinker.proxyPreAuth');
export type ProxyPreAuth = { ok: true } | { ok: false; error: unknown };
type WithPreAuth = { [PROXY_PRE_AUTH]?: ProxyPreAuth };

export function proxyPreAuth(req: object): ProxyPreAuth | undefined {
  return (req as WithPreAuth)[PROXY_PRE_AUTH];
}

/**
 * Authenticates `/v1` requests that carry a body before anything reads it, so
 * a caller without a valid key never reserves the shared body budget nor gets
 * its body buffered and parsed. A refused request goes on with no body; the
 * guard then answers it with the same error it always did.
 */
export function createProxyPreAuthMiddleware(
  authenticate: (req: express.Request) => Promise<boolean>,
): express.RequestHandler {
  return (req, _res, next) => {
    if (BODYLESS_METHODS.has(req.method)) {
      next();
      return;
    }
    // Already parsed by a route-specific body parser (e.g. System One zstd/multipart middleware).
    if ((req as express.Request & { _body?: boolean })._body === true) {
      next();
      return;
    }
    const holder = req as WithPreAuth;
    const refuse = (error: unknown) => {
      holder[PROXY_PRE_AUTH] = { ok: false, error };
      // Discard the body as it arrives (nothing is buffered nor counted in the
      // budget) and answer once it is in, so the client reads the guard's
      // error instead of a connection reset halfway through its upload.
      let resumed = false;
      const proceed = () => {
        if (resumed) return;
        resumed = true;
        next();
      };
      if (req.readableEnded || req.destroyed || req.readableAborted) {
        proceed();
        return;
      }
      req.once('end', proceed);
      req.once('close', proceed);
      req.resume();
    };
    authenticate(req).then((ok) => {
      if (ok) {
        holder[PROXY_PRE_AUTH] = { ok: true };
        next();
      } else {
        refuse(new Error('Agent key authentication failed'));
      }
    }, refuse);
  };
}

/**
 * Wraps a body parser so it never reads the body of a refused proxy request or
 * a bodyless HTTP method (GET, HEAD, OPTIONS).
 */
export function skipRefusedProxyBodies(parser: express.RequestHandler): express.RequestHandler {
  return (req, res, next) => {
    if (BODYLESS_METHODS.has(req.method) || proxyPreAuth(req)?.ok === false) {
      next();
      return;
    }
    parser(req, res, next);
  };
}

/**
 * Wraps a `/v1` proxy body parser fail-closed: only reads a request body when
 * the HTTP method carries one and pre-authentication explicitly accepted the
 * agent key.
 */
export function onlyAuthenticatedProxyBodies(
  parser: express.RequestHandler,
): express.RequestHandler {
  return (req, res, next) => {
    if (BODYLESS_METHODS.has(req.method) || proxyPreAuth(req)?.ok !== true) {
      next();
      return;
    }
    parser(req, res, next);
  };
}

/**
 * Keeps a body parser away from `/passthrough/`, which streams the request
 * body to the provider as it arrives. Routes match in any case.
 */
export function skipPassthroughBodies(parser: express.RequestHandler): express.RequestHandler {
  return (req, res, next) => {
    if (/^\/passthrough\//i.test(req.path)) next();
    else parser(req, res, next);
  };
}

function budgetOwner(req: express.Request): string | undefined {
  const ctx = (req as express.Request & { ingestionContext?: { keyId?: string; agentId?: string } })
    .ingestionContext;
  return ctx?.keyId ?? ctx?.agentId;
}

interface BodyParserError extends Error {
  status?: number;
  statusCode?: number;
  type?: string;
}

function isBodyParserError(err: unknown): err is BodyParserError {
  if (!(err instanceof Error)) return false;
  const maybe = err as BodyParserError;
  return typeof maybe.type === 'string' || maybe.status === 413 || maybe.statusCode === 413;
}

export interface ProxyBodyBudgetOptions {
  maxBytes?: number;
  keyShareBytes?: number;
  maxDecompressedBytes?: number;
}

type WithBodyFlag = express.Request & { _body?: boolean };

function parseContentEncoding(req: express.Request): string[] {
  const raw = req.headers['content-encoding'];
  const joined = Array.isArray(raw) ? raw.join(',') : (raw ?? '');
  return joined
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

function classifyBodyContentType(req: express.Request): 'json' | 'urlencoded' | null {
  const raw = String(req.headers['content-type'] ?? '');
  const mime = raw.split(';')[0]?.trim().toLowerCase() ?? '';
  if (mime === 'application/json' || (mime.startsWith('application/') && mime.endsWith('+json'))) {
    return 'json';
  }
  if (mime === 'application/x-www-form-urlencoded') {
    return 'urlencoded';
  }
  return null;
}

function createDecompressor(encoding: string): Transform | null {
  if (encoding === 'gzip' || encoding === 'x-gzip') {
    return zlib.createGunzip();
  }
  if (encoding === 'deflate') {
    return zlib.createInflate();
  }
  if (encoding === 'br') {
    return zlib.createBrotliDecompress();
  }
  if (encoding === 'zstd') {
    const createZstd = (
      zlib as unknown as {
        createZstdDecompress?: (opts?: { params?: Record<number, number> }) => Transform;
      }
    ).createZstdDecompress;
    if (typeof createZstd !== 'function') return null;
    const windowParam = (zlib.constants as unknown as Record<string, number>).ZSTD_d_windowLogMax;
    const params: Record<number, number> =
      typeof windowParam === 'number' ? { [windowParam]: ZSTD_MAX_WINDOW_LOG } : {};
    return createZstd({ params });
  }
  return null;
}

function parseUrlEncoded(text: string): Record<string, string | string[]> {
  const out: Record<string, string | string[]> = Object.create(null) as Record<
    string,
    string | string[]
  >;
  const params = new URLSearchParams(text);
  for (const [k, v] of params.entries()) {
    const existing = out[k];
    if (existing === undefined) {
      out[k] = v;
    } else if (Array.isArray(existing)) {
      existing.push(v);
    } else {
      out[k] = [existing, v];
    }
  }
  return { ...out };
}

export function createProxyBodyBudgetMiddleware(
  options: ProxyBodyBudgetOptions = {},
): express.RequestHandler {
  const maxBytes = options.maxBytes ?? PROXY_BODY_LIMIT_BYTES;
  const keyShareBytes = options.keyShareBytes ?? PROXY_BODY_KEY_SHARE_BYTES;
  const maxDecompressedBytes = options.maxDecompressedBytes ?? PROXY_DECOMPRESSED_BODY_LIMIT_BYTES;
  let activeBytes = 0;
  const activeByOwner = new Map<string, number>();

  return (req, res, next) => {
    if (BODYLESS_METHODS.has(req.method)) {
      next();
      return;
    }
    // Already parsed by a route-specific body parser (e.g. System One zstd/multipart middleware).
    if ((req as WithBodyFlag)._body === true) {
      next();
      return;
    }
    // A refused credential never reads its body, so it takes no budget.
    if (proxyPreAuth(req)?.ok === false) {
      next();
      return;
    }

    const encodings = parseContentEncoding(req);
    const hasCompression =
      encodings.length > 0 && !(encodings.length === 1 && encodings[0] === 'identity');

    const rawLength = req.headers['content-length'];
    const contentLength = Array.isArray(rawLength) ? rawLength[0] : rawLength;
    let bodyBytes = 0;
    if (!contentLength) {
      const rawTransferEncoding = req.headers['transfer-encoding'];
      const transferEncoding = Array.isArray(rawTransferEncoding)
        ? rawTransferEncoding.join(',')
        : rawTransferEncoding;
      if (transferEncoding?.toLowerCase().includes('chunked')) {
        res.status(411).json({
          message: 'Content-Length is required for proxy request bodies',
          error: 'Length Required',
          statusCode: 411,
        });
        return;
      }
      if (!hasCompression) {
        next();
        return;
      }
    } else {
      bodyBytes = Number.parseInt(contentLength, 10);
      if (!Number.isFinite(bodyBytes) || bodyBytes < 0) {
        res.status(400).json({
          message: 'Invalid Content-Length header',
          error: 'Bad Request',
          statusCode: 400,
        });
        return;
      }

      if (bodyBytes > maxBytes) {
        res.status(413).json({
          message: `Request body exceeds ${PROXY_BODY_LIMIT}`,
          error: 'Payload Too Large',
          statusCode: 413,
        });
        return;
      }
    }

    const owner = budgetOwner(req);
    const ownerBytes = owner ? (activeByOwner.get(owner) ?? 0) : 0;
    const hadOtherOwnerBytes = ownerBytes > 0;
    if (
      activeBytes + bodyBytes > maxBytes ||
      (hadOtherOwnerBytes && ownerBytes + bodyBytes > keyShareBytes)
    ) {
      res.status(429).json({
        message: 'Too many large proxy requests in flight',
        error: 'Too Many Requests',
        statusCode: 429,
      });
      return;
    }

    let reservedBytes = bodyBytes;
    activeBytes += reservedBytes;
    if (owner && reservedBytes > 0) activeByOwner.set(owner, ownerBytes + reservedBytes);
    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      activeBytes = Math.max(0, activeBytes - reservedBytes);
      if (owner && reservedBytes > 0) {
        const left = (activeByOwner.get(owner) ?? 0) - reservedBytes;
        if (left > 0) activeByOwner.set(owner, left);
        else activeByOwner.delete(owner);
      }
      reservedBytes = 0;
    };

    const growReservation = (targetBytes: number): boolean => {
      if (released) return false;
      if (targetBytes <= reservedBytes) return true;
      const delta = targetBytes - reservedBytes;
      const currentOwnerBytes = owner ? (activeByOwner.get(owner) ?? 0) : 0;
      const ownerHasConcurrent =
        Boolean(owner) && (hadOtherOwnerBytes || currentOwnerBytes > reservedBytes);
      if (
        activeBytes + delta > maxBytes ||
        (ownerHasConcurrent && currentOwnerBytes + delta > keyShareBytes)
      ) {
        return false;
      }
      activeBytes += delta;
      if (owner) activeByOwner.set(owner, currentOwnerBytes + delta);
      reservedBytes = targetBytes;
      return true;
    };

    res.once('finish', release);
    res.once('close', release);

    if (!hasCompression) {
      next();
      return;
    }

    if (encodings.length > 1) {
      release();
      res.status(415).json({
        message: 'Multiple Content-Encoding layers are not supported',
        error: 'Unsupported Media Type',
        statusCode: 415,
      });
      return;
    }

    const encoding = encodings[0]!;
    const decompressor = createDecompressor(encoding);
    if (!decompressor) {
      release();
      res.status(415).json({
        message: `Unsupported Content-Encoding: "${encoding}"`,
        error: 'Unsupported Media Type',
        statusCode: 415,
      });
      return;
    }

    const bodyKind = classifyBodyContentType(req);
    if (!bodyKind) {
      decompressor.on('error', () => undefined);
      decompressor.destroy();
      release();
      res.status(415).json({
        message: 'Compressed proxy bodies are only supported for JSON and form-urlencoded payloads',
        error: 'Unsupported Media Type',
        statusCode: 415,
      });
      return;
    }

    if (req.readableAborted || (req.destroyed && !req.readableEnded)) {
      decompressor.on('error', () => undefined);
      decompressor.destroy();
      release();
      return;
    }

    // Stream-decompress while charging decompressed bytes against the live budget.
    const chunks: Buffer[] = [];
    let compressedBytes = 0;
    let decompressedBytes = 0;
    let settled = false;

    const compressedCounter = new Transform({
      transform(chunk: Buffer | string, _encoding, cb) {
        if (settled) {
          cb();
          return;
        }
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        compressedBytes += buf.length;
        if (compressedBytes > maxBytes) {
          fail(413, 'Payload Too Large', `Request body exceeds ${PROXY_BODY_LIMIT}`);
          cb();
          return;
        }
        cb(null, buf);
      },
    });

    const cleanupStreams = () => {
      req.removeListener('error', onReqError);
      req.removeListener('aborted', onReqAborted);
      req.removeListener('close', onReqClose);
      req.unpipe(compressedCounter);
      compressedCounter.unpipe(decompressor);
      compressedCounter.removeAllListeners();
      compressedCounter.on('error', () => undefined);
      compressedCounter.destroy();
      decompressor.removeAllListeners('data');
      decompressor.removeAllListeners('end');
      decompressor.removeAllListeners('error');
      decompressor.on('error', () => undefined);
      decompressor.destroy();
    };

    const fail = (status: number, error: string, message: string) => {
      if (settled) return;
      settled = true;
      cleanupStreams();
      req.resume();
      release();
      if (!res.headersSent) {
        res.status(status).json({ message, error, statusCode: status });
      }
    };

    const onReqError = () => {
      fail(400, 'Bad Request', 'Failed to read request body');
    };

    const onReqAborted = () => {
      if (settled) return;
      settled = true;
      cleanupStreams();
      release();
    };

    const onReqClose = () => {
      if (settled || req.complete) return;
      onReqAborted();
    };

    decompressor.on('data', (chunk: Buffer | string) => {
      if (settled) return;
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      decompressedBytes += buf.length;
      if (decompressedBytes > maxDecompressedBytes) {
        fail(413, 'Payload Too Large', 'Decompressed request body exceeds limit');
        return;
      }
      if (!growReservation(decompressedBytes)) {
        fail(429, 'Too Many Requests', 'Too many large proxy requests in flight');
        return;
      }
      chunks.push(buf);
    });

    decompressor.on('error', () => {
      fail(400, 'Bad Request', 'Malformed compressed request body');
    });

    decompressor.on('end', () => {
      if (settled) return;
      settled = true;
      req.removeListener('error', onReqError);
      req.removeListener('aborted', onReqAborted);
      req.removeListener('close', onReqClose);
      const buf = Buffer.concat(chunks, decompressedBytes);
      delete req.headers['content-encoding'];
      if (bodyKind === 'json') {
        try {
          req.body = buf.length === 0 ? {} : JSON.parse(buf.toString('utf8'));
        } catch {
          release();
          if (!res.headersSent) {
            res.status(400).json({
              message: 'Invalid JSON request body',
              error: 'Bad Request',
              statusCode: 400,
            });
          }
          return;
        }
      } else {
        req.body = parseUrlEncoded(buf.toString('utf8'));
      }
      (req as WithBodyFlag)._body = true;
      next();
    });

    req.on('error', onReqError);
    req.on('aborted', onReqAborted);
    req.on('close', onReqClose);
    if (req.readableEnded) {
      compressedCounter.pipe(decompressor);
      compressedCounter.end();
    } else {
      req.pipe(compressedCounter).pipe(decompressor);
    }
  };
}

export function bodyParserErrorHandler(
  err: unknown,
  _req: express.Request,
  res: express.Response,
  next: express.NextFunction,
): void {
  if (!isBodyParserError(err)) {
    next(err);
    return;
  }

  if (err.type === 'entity.too.large' || err.status === 413 || err.statusCode === 413) {
    res.status(413).json({
      message: 'Request body is too large',
      error: 'Payload Too Large',
      statusCode: 413,
    });
    return;
  }

  if (err.type === 'encoding.unsupported' || err.status === 415 || err.statusCode === 415) {
    res.status(415).json({
      message: 'Unsupported Content-Encoding',
      error: 'Unsupported Media Type',
      statusCode: 415,
    });
    return;
  }

  if (err.type === 'entity.parse.failed' || err instanceof SyntaxError) {
    res.status(400).json({
      message: 'Invalid JSON request body',
      error: 'Bad Request',
      statusCode: 400,
    });
    return;
  }

  next(err);
}
