import { createHmac } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import type { Request } from 'express';
import { ssrfSafeFetch } from '../../common/utils/ssrf-safe-fetch';
import type { Json } from './responses-items';

/** Names the URL that gets the result of a background or async request. */
export const WEBHOOK_HEADER = 'x-thinker-webhook';

const ATTEMPT_DELAYS_MS = [0, 5_000, 30_000];
const TIMEOUT_MS = 15_000;

/** The URL a caller asked to be called back on, or null when it gave none. */
export function webhookUrl(req: Pick<Request, 'headers'>): string | null {
  const value = req.headers[WEBHOOK_HEADER];
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

export function isWebhookUrl(value: string): boolean {
  try {
    const { protocol } = new URL(value);
    return protocol === 'https:' || protocol === 'http:';
  } catch {
    return false;
  }
}

/** The agent key of the request: the secret caller and gateway already share. */
function agentKey(req: Pick<Request, 'headers'>): string {
  const authorization = req.headers['authorization'];
  if (authorization) return authorization.replace(/^Bearer\s+/i, '');
  const key = req.headers['x-api-key'] ?? req.headers['api-key'];
  return typeof key === 'string' ? key : '';
}

/**
 * Calls back the URL in `x-thinker-webhook` when a background response or
 * async job ends. Signed like `sha256=HMAC(agent key, "<timestamp>.<body>")`.
 */
@Injectable()
export class JobWebhookService {
  private readonly logger = new Logger(JobWebhookService.name);

  deliver(req: Pick<Request, 'headers'>, payload: Json): void {
    const url = webhookUrl(req);
    if (!url || !isWebhookUrl(url)) return;
    const key = agentKey(req);
    void this.send(url, key, JSON.stringify(payload), String(payload.id));
  }

  private async send(url: string, key: string, body: string, id: string): Promise<void> {
    for (const delay of ATTEMPT_DELAYS_MS) {
      if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay).unref?.());
      try {
        const timestamp = String(Math.floor(Date.now() / 1000));
        const signature = createHmac('sha256', key).update(`${timestamp}.${body}`).digest('hex');
        const init: RequestInit = {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Thinker-Timestamp': timestamp,
            'X-Thinker-Signature': `sha256=${signature}`,
          },
          body,
          redirect: 'error',
          signal: AbortSignal.timeout(TIMEOUT_MS),
        };
        // Any agent key can name a URL here, so the internal network is off
        // unless the operator opens it.
        const allowPrivate = process.env['THINKER_WEBHOOK_ALLOW_PRIVATE'] === 'true';
        const response = await ssrfSafeFetch(url, init, { allowPrivate });
        await response.body?.cancel().catch(() => undefined);
        if (response.ok) return;
        this.logger.warn(`Webhook of ${id} answered ${response.status}`);
      } catch (err) {
        this.logger.warn(`Webhook of ${id} failed: ${String(err)}`);
      }
    }
  }
}
