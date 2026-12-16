import { randomUUID } from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import * as zlib from 'node:zlib';
import type { MultipartImagePart } from '../../routing/decisions/decision-dialects/systemone.codec';
import { proxyPreAuth } from './body-parser-limits';

export const SYSTEMONE_MAX_BODY_BYTES = 32 * 1024 * 1024; // 32 MiB compressed & decompressed
export const SYSTEMONE_MAX_IMAGE_BYTES = 16 * 1024 * 1024; // 16 MiB per image part
const ZSTD_MAX_WINDOW_LOG = 23; // 2^23 = 8 MiB max window

export interface SystemOneRequestWithParts extends Request {
  systemOneMultipartParts?: MultipartImagePart[];
  systemOneRequestId?: string;
  _body?: boolean;
}

function sendSystemOneMiddlewareError(
  req: SystemOneRequestWithParts,
  res: Response,
  status: number,
  detail: string,
): void {
  const reqId = req.systemOneRequestId ?? randomUUID();
  req.systemOneRequestId = reqId;
  res.setHeader('x-typesafe-request-id', reqId);
  res.status(status).json({ detail });
}

function readRawBodyWithLimit(req: Request, maxBytes: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    if (req.readableAborted || (req.destroyed && !req.readableEnded)) {
      reject(new Error('CLIENT_ABORTED'));
      return;
    }
    if (req.readableEnded) {
      resolve(Buffer.alloc(0));
      return;
    }
    const chunks: Buffer[] = [];
    let total = 0;
    let settled = false;

    const cleanup = () => {
      req.removeListener('data', onData);
      req.removeListener('end', onEnd);
      req.removeListener('error', onError);
      req.removeListener('close', onClose);
      req.removeListener('aborted', onClose);
    };

    const onData = (chunk: Buffer | string) => {
      if (settled) return;
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      total += buf.length;
      if (total > maxBytes) {
        settled = true;
        cleanup();
        req.resume();
        const err = new Error('PAYLOAD_TOO_LARGE');
        reject(err);
        return;
      }
      chunks.push(buf);
    };

    const onEnd = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(Buffer.concat(chunks, total));
    };

    const onError = (err: Error) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    };

    const onClose = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error('CLIENT_ABORTED'));
    };

    req.on('data', onData);
    req.on('end', onEnd);
    req.on('error', onError);
    req.on('close', onClose);
    req.on('aborted', onClose);
  });
}

function decompressSingleLayer(
  raw: Buffer,
  encoding: string,
  maxOutputLength: number,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const normalized = encoding.trim().toLowerCase();
    if (normalized === 'gzip' || normalized === 'x-gzip') {
      zlib.gunzip(raw, { maxOutputLength }, (err, out) => {
        if (err) return reject(err);
        resolve(out);
      });
      return;
    }
    if (normalized === 'zstd') {
      const zstdFn = (
        zlib as unknown as {
          zstdDecompress?: (
            buf: Buffer,
            opts: { maxOutputLength?: number; params?: Record<number, number> },
            cb: (err: Error | null, result: Buffer) => void,
          ) => void;
        }
      ).zstdDecompress;
      if (typeof zstdFn !== 'function') {
        reject(new Error('ZSTD_UNSUPPORTED'));
        return;
      }
      const zstdWindowParam = (zlib.constants as unknown as Record<string, number>)
        .ZSTD_d_windowLogMax;
      const params: Record<number, number> =
        typeof zstdWindowParam === 'number' ? { [zstdWindowParam]: ZSTD_MAX_WINDOW_LOG } : {};
      zstdFn(raw, { maxOutputLength, params }, (err, out) => {
        if (err) return reject(err);
        resolve(out);
      });
      return;
    }
    reject(new Error('UNSUPPORTED_ENCODING'));
  });
}

function parseMultipartFormData(
  body: Buffer,
  contentType: string,
): { requestJson: Buffer; imageParts: MultipartImagePart[] } {
  const boundaryMatch = contentType.match(/boundary=(?:"([^"]+)"|([^\s;]+))/i);
  if (!boundaryMatch) {
    throw new Error('MISSING_BOUNDARY');
  }
  const boundary = boundaryMatch[1] ?? boundaryMatch[2]!;
  const delim = Buffer.from(`--${boundary}`);
  const headerSep = Buffer.from('\r\n\r\n');

  let offset = body.indexOf(delim);
  if (offset === -1) throw new Error('INVALID_MULTIPART');

  let requestJson: Buffer | null = null;
  const imageParts: MultipartImagePart[] = [];
  const seenPartNames = new Set<string>();

  while (offset !== -1) {
    const start = offset + delim.length;
    // Check closing `--`
    if (body[start] === 0x2d && body[start + 1] === 0x2d) break;
    const partStart = body[start] === 0x0d && body[start + 1] === 0x0a ? start + 2 : start;
    const nextOffset = body.indexOf(delim, partStart);
    if (nextOffset === -1) break;

    let partEnd = nextOffset;
    if (partEnd >= 2 && body[partEnd - 2] === 0x0d && body[partEnd - 1] === 0x0a) {
      partEnd -= 2;
    }

    const headerEnd = body.indexOf(headerSep, partStart);
    if (headerEnd === -1 || headerEnd > partEnd) {
      throw new Error('INVALID_MULTIPART');
    }
    const headerText = body.subarray(partStart, headerEnd).toString('utf8');
    const partData = body.subarray(headerEnd + 4, partEnd);

    const nameMatch = headerText.match(/content-disposition:[^\r\n]*\bname="([^"]+)"/i);
    if (!nameMatch) throw new Error('INVALID_MULTIPART');
    const name = nameMatch[1]!;

    if (seenPartNames.has(name)) {
      throw new Error(`DUPLICATE_PART:${name}`);
    }
    seenPartNames.add(name);

    const ctMatch = headerText.match(/content-type:\s*([^\r\n;]+)/i);
    const partCt = ctMatch ? ctMatch[1]!.trim().toLowerCase() : undefined;

    if (name === 'request') {
      requestJson = partData;
    } else {
      if (partData.length > SYSTEMONE_MAX_IMAGE_BYTES) {
        throw new Error('PAYLOAD_TOO_LARGE');
      }
      imageParts.push({ name, buffer: partData, contentType: partCt });
    }

    offset = nextOffset;
  }

  if (!requestJson) {
    throw new Error('MISSING_REQUEST_PART');
  }
  return { requestJson, imageParts };
}

function parseStrictUtf8Json(buf: Buffer): unknown {
  // Reject UTF-8 BOM (EF BB BF)
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
    throw new Error('UTF8_BOM_NOT_ALLOWED');
  }
  // Validate strict UTF-8
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let text: string;
  try {
    text = decoder.decode(buf);
  } catch {
    throw new Error('INVALID_UTF8');
  }
  return JSON.parse(text);
}

/**
 * Middleware for `POST /v1/systemone` and `POST /typesafe/v1/systemone`.
 * - Single-layer `Content-Encoding`: `zstd` (window ≤ 8 MiB), `gzip`, `x-gzip`.
 * - Strict 32 MiB cap on both compressed and decompressed payloads (413).
 * - Supports `application/json` (UTF-8 without BOM) and `multipart/form-data`.
 * - Stamps `x-typesafe-request-id` early so even middleware errors carry it.
 */
export function createSystemOneBodyMiddleware(
  maxBytes = SYSTEMONE_MAX_BODY_BYTES,
): (req: SystemOneRequestWithParts, res: Response, next: NextFunction) => void {
  return (req, res, next) => {
    if (req.method !== 'POST') {
      next();
      return;
    }

    // Never read or validate the body of a request already refused by pre-auth.
    if (proxyPreAuth(req)?.ok === false) {
      next();
      return;
    }

    const reqId = req.systemOneRequestId ?? randomUUID();
    req.systemOneRequestId = reqId;
    res.setHeader('x-typesafe-request-id', reqId);

    // If a test harness already parsed req.body (e.g. supertest JSON), still allow
    // unless raw encoding / multipart needs handling.
    const rawEncoding = req.headers['content-encoding'];
    const encodingHeader = Array.isArray(rawEncoding) ? rawEncoding.join(',') : (rawEncoding ?? '');
    const contentType = String(req.headers['content-type'] ?? '');

    if (encodingHeader.trim().length > 0) {
      const layers = encodingHeader
        .split(',')
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean);
      if (layers.length > 1) {
        sendSystemOneMiddlewareError(
          req,
          res,
          415,
          'Multiple Content-Encoding layers are not supported.',
        );
        return;
      }
      const enc = layers[0]!;
      if (enc !== 'gzip' && enc !== 'x-gzip' && enc !== 'zstd') {
        sendSystemOneMiddlewareError(
          req,
          res,
          415,
          `Unsupported Content-Encoding: "${enc}". Supported: zstd, gzip, x-gzip.`,
        );
        return;
      }
    }

    const contentLengthHeader = req.headers['content-length'];
    if (contentLengthHeader) {
      const len = Number(contentLengthHeader);
      if (Number.isFinite(len) && len > maxBytes) {
        sendSystemOneMiddlewareError(req, res, 413, 'Request body exceeds 32 MiB limit.');
        return;
      }
    }

    void (async () => {
      try {
        let buf = await readRawBodyWithLimit(req, maxBytes);
        if (encodingHeader.trim().length > 0) {
          try {
            buf = await decompressSingleLayer(buf, encodingHeader, maxBytes);
          } catch (err) {
            const code = (err as NodeJS.ErrnoException)?.code;
            const msg = (err as Error)?.message ?? '';
            if (code === 'ERR_BUFFER_TOO_LARGE' || /maxOutputLength|length/i.test(msg)) {
              sendSystemOneMiddlewareError(
                req,
                res,
                413,
                'Decompressed request body exceeds 32 MiB limit.',
              );
              return;
            }
            if (msg === 'UNSUPPORTED_ENCODING' || msg === 'ZSTD_UNSUPPORTED') {
              sendSystemOneMiddlewareError(
                req,
                res,
                415,
                `Unsupported Content-Encoding: "${encodingHeader}".`,
              );
              return;
            }
            sendSystemOneMiddlewareError(req, res, 400, 'Malformed compressed request body.');
            return;
          }
          if (buf.length > maxBytes) {
            sendSystemOneMiddlewareError(
              req,
              res,
              413,
              'Decompressed request body exceeds 32 MiB limit.',
            );
            return;
          }
        }

        if (contentType.toLowerCase().includes('multipart/form-data')) {
          try {
            const { requestJson, imageParts } = parseMultipartFormData(buf, contentType);
            req.body = parseStrictUtf8Json(requestJson);
            req.systemOneMultipartParts = imageParts;
            req._body = true;
            next();
            return;
          } catch (err) {
            const msg = (err as Error)?.message ?? '';
            if (msg === 'PAYLOAD_TOO_LARGE') {
              sendSystemOneMiddlewareError(req, res, 413, 'Multipart image exceeds 16 MiB limit.');
              return;
            }
            sendSystemOneMiddlewareError(
              req,
              res,
              400,
              `Malformed multipart/form-data body (${msg}).`,
            );
            return;
          }
        }

        try {
          req.body = buf.length === 0 ? {} : parseStrictUtf8Json(buf);
          req._body = true;
          next();
        } catch (err) {
          const msg = (err as Error)?.message ?? '';
          if (msg === 'UTF8_BOM_NOT_ALLOWED') {
            sendSystemOneMiddlewareError(req, res, 400, 'UTF-8 BOM is not permitted.');
            return;
          }
          if (msg === 'INVALID_UTF8') {
            sendSystemOneMiddlewareError(req, res, 400, 'Request body is not valid UTF-8.');
            return;
          }
          sendSystemOneMiddlewareError(req, res, 400, 'Malformed JSON body.');
        }
      } catch (err) {
        const msg = (err as Error)?.message ?? '';
        if (msg === 'CLIENT_ABORTED') {
          return;
        }
        if (msg === 'PAYLOAD_TOO_LARGE') {
          sendSystemOneMiddlewareError(req, res, 413, 'Request body exceeds 32 MiB limit.');
          return;
        }
        sendSystemOneMiddlewareError(req, res, 400, 'Failed to read request body.');
      }
    })();
  };
}
