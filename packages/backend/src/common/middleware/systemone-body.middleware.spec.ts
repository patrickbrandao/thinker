import { EventEmitter } from 'events';
import * as zlib from 'node:zlib';
import {
  createSystemOneBodyMiddleware,
  type SystemOneRequestWithParts,
} from './systemone-body.middleware';

function mockReqRes(headers: Record<string, string>, payload: Buffer) {
  const req = new EventEmitter() as unknown as SystemOneRequestWithParts & {
    resume: jest.Mock;
  };
  req.method = 'POST';
  req.headers = headers;
  req.resume = jest.fn();

  const resHeaders: Record<string, string> = {};
  let statusCode = 200;
  let jsonBody: unknown = undefined;

  const res = {
    setHeader: (k: string, v: string) => {
      resHeaders[k.toLowerCase()] = v;
    },
    status: (code: number) => {
      statusCode = code;
      return res;
    },
    json: (body: unknown) => {
      jsonBody = body;
      return res;
    },
  };

  const run = (maxBytes?: number) =>
    new Promise<{
      nextCalled: boolean;
      statusCode: number;
      jsonBody: unknown;
      resHeaders: Record<string, string>;
      req: SystemOneRequestWithParts;
    }>((resolve) => {
      const mw = createSystemOneBodyMiddleware(maxBytes);
      let resolved = false;
      const done = (nextCalled: boolean) => {
        if (resolved) return;
        resolved = true;
        resolve({ nextCalled, statusCode, jsonBody, resHeaders, req });
      };
      const origJson = res.json;
      res.json = (b: unknown) => {
        origJson(b);
        done(false);
        return res;
      };
      mw(req, res as never, () => done(true));
      process.nextTick(() => {
        req.emit('data', payload);
        req.emit('end');
      });
    });

  return { run };
}

describe('createSystemOneBodyMiddleware', () => {
  it('decompresses single-layer zstd and gzip JSON bodies and sets x-typesafe-request-id', async () => {
    const raw = Buffer.from(
      JSON.stringify({ model: 'jev-latest', state: 'x'.repeat(2048), questions: {} }),
    );
    const gzipped = zlib.gzipSync(raw);
    const gzRes = await mockReqRes(
      { 'content-type': 'application/json', 'content-encoding': 'gzip' },
      gzipped,
    ).run();
    expect(gzRes.nextCalled).toBe(true);
    expect(gzRes.req.body).toEqual({ model: 'jev-latest', state: 'x'.repeat(2048), questions: {} });
    expect(gzRes.resHeaders['x-typesafe-request-id']).toBeTruthy();

    const zstdCompressSync = (zlib as unknown as { zstdCompressSync?: (b: Buffer) => Buffer })
      .zstdCompressSync;
    if (typeof zstdCompressSync === 'function') {
      const zst = zstdCompressSync(raw);
      const zstRes = await mockReqRes(
        { 'content-type': 'application/json', 'content-encoding': 'zstd' },
        zst,
      ).run();
      expect(zstRes.nextCalled).toBe(true);
      expect((zstRes.req.body as { model: string }).model).toBe('jev-latest');
    }
  });

  it('rejects multi-layer or unsupported Content-Encoding with 415', async () => {
    const res1 = await mockReqRes(
      { 'content-type': 'application/json', 'content-encoding': 'gzip, zstd' },
      Buffer.from('{}'),
    ).run();
    expect(res1.nextCalled).toBe(false);
    expect(res1.statusCode).toBe(415);
    expect(res1.jsonBody).toHaveProperty('detail');

    const res2 = await mockReqRes(
      { 'content-type': 'application/json', 'content-encoding': 'br' },
      Buffer.from('{}'),
    ).run();
    expect(res2.statusCode).toBe(415);
  });

  it('rejects payloads exceeding maxBytes with 413', async () => {
    const res = await mockReqRes(
      { 'content-type': 'application/json' },
      Buffer.alloc(2048, 0x61),
    ).run(1024);
    expect(res.nextCalled).toBe(false);
    expect(res.statusCode).toBe(413);
    expect(res.jsonBody).toHaveProperty('detail');
  });

  it('parses multipart/form-data with request JSON and PNG image part', async () => {
    const boundary = 'testboundary123';
    const pngHeader = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
    const payload = Buffer.concat([
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="request"\r\nContent-Type: application/json\r\n\r\n` +
          JSON.stringify({ model: 'jev-1.14.0', state: 'img-1', questions: {} }) +
          `\r\n--${boundary}\r\nContent-Disposition: form-data; name="photo"\r\nContent-Type: image/png\r\n\r\n`,
      ),
      pngHeader,
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]);

    const res = await mockReqRes(
      { 'content-type': `multipart/form-data; boundary=${boundary}` },
      payload,
    ).run();
    expect(res.nextCalled).toBe(true);
    expect((res.req.body as { model: string }).model).toBe('jev-1.14.0');
    expect(res.req.systemOneMultipartParts).toHaveLength(1);
    expect(res.req.systemOneMultipartParts![0]!.name).toBe('photo');
    expect(res.req.systemOneMultipartParts![0]!.buffer.equals(pngHeader)).toBe(true);
  });
});
