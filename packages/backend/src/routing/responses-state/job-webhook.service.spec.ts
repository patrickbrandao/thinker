import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { JobWebhookService } from './job-webhook.service';

describe('JobWebhookService', () => {
  const prevAllowPrivate = process.env['THINKER_WEBHOOK_ALLOW_PRIVATE'];

  afterEach(() => {
    if (prevAllowPrivate === undefined) delete process.env['THINKER_WEBHOOK_ALLOW_PRIVATE'];
    else process.env['THINKER_WEBHOOK_ALLOW_PRIVATE'] = prevAllowPrivate;
  });

  it('never follows HTTP 307 redirects to internal targets', async () => {
    process.env['THINKER_WEBHOOK_ALLOW_PRIVATE'] = 'true';
    let trapHits = 0;
    let hookHits = 0;

    const trap = createServer((_req, res) => {
      trapHits += 1;
      res.statusCode = 200;
      res.end('ok');
    });
    const hook = createServer((_req, res) => {
      hookHits += 1;
      const trapPort = (trap.address() as AddressInfo).port;
      res.statusCode = 307;
      res.setHeader('location', `http://127.0.0.1:${trapPort}/pwn`);
      res.end();
    });

    await Promise.all([
      new Promise<void>((resolve) => trap.listen(0, '127.0.0.1', resolve)),
      new Promise<void>((resolve) => hook.listen(0, '127.0.0.1', resolve)),
    ]);

    try {
      const hookPort = (hook.address() as AddressInfo).port;
      const service = new JobWebhookService();
      service.deliver(
        {
          headers: {
            'x-thinker-webhook': `http://127.0.0.1:${hookPort}/cb`,
            authorization: 'Bearer thk_test',
          },
        },
        { id: 'resp_1', status: 'completed' },
      );

      // Wait briefly for the first attempt to fire and fail on redirect.
      const deadline = Date.now() + 2000;
      while (hookHits === 0 && Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 20));
      }
      await new Promise((r) => setTimeout(r, 50));
      expect(hookHits).toBeGreaterThanOrEqual(1);
      expect(trapHits).toBe(0);
    } finally {
      await Promise.all([
        new Promise<void>((resolve) => trap.close(() => resolve())),
        new Promise<void>((resolve) => hook.close(() => resolve())),
      ]);
    }
  });

  it('blocks private IP webhooks when THINKER_WEBHOOK_ALLOW_PRIVATE is not true', async () => {
    delete process.env['THINKER_WEBHOOK_ALLOW_PRIVATE'];
    let hits = 0;
    const server: Server = createServer((_req, res) => {
      hits += 1;
      res.statusCode = 200;
      res.end('ok');
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

    try {
      const port = (server.address() as AddressInfo).port;
      const service = new JobWebhookService();
      service.deliver(
        { headers: { 'x-thinker-webhook': `http://127.0.0.1:${port}/cb` } },
        { id: 'resp_2', status: 'completed' },
      );
      await new Promise((r) => setTimeout(r, 100));
      expect(hits).toBe(0);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
