import { randomUUID } from 'crypto';
import { ConfigService } from '@nestjs/config';
import { Response as ExpressResponse } from 'express';
import type { TierSlot } from 'thinker-shared';
import type { ResponseMode } from 'thinker-shared';
import type { ThinkerErrorCode } from '../../common/errors/error-codes';
import { DEFAULT_PORT } from '../../common/constants/server.constants';
import { safeJsonStringify } from '../../common/utils/safe-json';

export interface FriendlyForward {
  response: Response;
  isGoogle: false;
  isAnthropic: false;
  isChatGpt: false;
}

export interface FriendlyResult {
  forward: FriendlyForward;
  meta: {
    tier: TierSlot;
    model: string;
    provider: string;
    confidence: number;
    reason: string;
    response_mode: ResponseMode;
    /**
     * Set when this 200 envelope is really a Thinker error dressed as an
     * assistant message. The controller reads it to record the row through
     * recordThinkerBlockedRequest instead of the success path.
     */
    thinker_error_code?: ThinkerErrorCode;
    /** The rendered `[🦚 Thinker M100] …` text, persisted verbatim as error_message. */
    thinker_error_message?: string;
  };
}

export type DashboardSection = 'routing' | 'guardrails';

export function getDashboardUrl(
  config: ConfigService,
  agentName?: string,
  section?: DashboardSection,
): string {
  const baseUrl =
    config.get<string>('app.betterAuthUrl') ||
    `http://localhost:${config.get<number>('app.port', DEFAULT_PORT)}`;
  if (!agentName) return baseUrl;
  const suffix = section ? `/${section}` : '';
  return `${baseUrl}/harnesses/${encodeURIComponent(agentName)}${suffix}`;
}

export function buildFriendlyResponse(
  content: string,
  stream: boolean,
  reason = 'thinker_internal_error',
  errorCode?: ThinkerErrorCode,
  tier: TierSlot = 'default',
): FriendlyResult {
  const id = `chatcmpl-thinker-${randomUUID()}`;
  const created = Math.floor(Date.now() / 1000);

  const meta: FriendlyResult['meta'] = {
    tier,
    model: 'thinker',
    provider: 'thinker',
    confidence: 1,
    reason,
    response_mode: stream ? 'stream' : 'buffered',
    thinker_error_code: errorCode,
    thinker_error_message: content,
  };

  if (stream) {
    const chunk = {
      id,
      object: 'chat.completion.chunk',
      created,
      model: 'thinker',
      choices: [{ index: 0, delta: { role: 'assistant', content }, finish_reason: 'stop' }],
    };
    const ssePayload = `data: ${JSON.stringify(chunk)}\n\ndata: [DONE]\n\n`;
    const encoder = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode(ssePayload));
        controller.close();
      },
    });
    return {
      forward: {
        response: new Response(body, {
          status: 200,
          headers: { 'Content-Type': 'text/event-stream' },
        }),
        isGoogle: false,
        isAnthropic: false,
        isChatGpt: false,
      },
      meta,
    };
  }

  const responseBody = {
    id,
    object: 'chat.completion',
    created,
    model: 'thinker',
    choices: [
      {
        index: 0,
        message: { role: 'assistant', content },
        finish_reason: 'stop',
      },
    ],
    usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
  };

  return {
    forward: {
      response: new Response(JSON.stringify(responseBody), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
      isGoogle: false,
      isAnthropic: false,
      isChatGpt: false,
    },
    meta,
  };
}

/**
 * Sends a friendly chat completion response directly to the Express response.
 * Used by the exception filter where we don't return a ProxyResult.
 */
export function sendFriendlyResponse(res: ExpressResponse, content: string, stream: boolean): void {
  const id = `chatcmpl-thinker-${randomUUID()}`;
  const created = Math.floor(Date.now() / 1000);

  if (stream) {
    const chunk = {
      id,
      object: 'chat.completion.chunk',
      created,
      model: 'thinker',
      choices: [{ index: 0, delta: { role: 'assistant', content }, finish_reason: 'stop' }],
    };
    const ssePayload = `data: ${safeJsonStringify(chunk)}\n\ndata: [DONE]\n\n`;
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.status(200).send(ssePayload);
  } else {
    const responseBody = {
      id,
      object: 'chat.completion',
      created,
      model: 'thinker',
      choices: [
        {
          index: 0,
          message: { role: 'assistant', content },
          finish_reason: 'stop',
        },
      ],
      usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
    };
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.status(200).json(responseBody);
  }
}

/**
 * HTTP status for a routing stub (M1xx/M2xx/M3xx) sent to a caller that does
 * not render chat: a missing model is 404, a spent usage limit 429, and a
 * route Thinker cannot reach right now (no key, no model, no available route)
 * 503.
 */
export function thinkerStubStatus(code: ThinkerErrorCode): number {
  if (code === 'M302') return 404;
  if (code === 'M200') return 429;
  return 503;
}

/**
 * Send a routing stub as a real HTTP error to a tool or pipeline caller (no
 * stream). The 200 assistant-message stub suits chat UIs, but a pipeline such
 * as a memory extractor would read `[🦚 Thinker M302] …` as the model's answer
 * and store it. The envelope follows the caller's protocol.
 */
export function sendThinkerStubError(
  res: ExpressResponse,
  code: ThinkerErrorCode,
  message: string,
  apiMode: 'chat_completions' | 'responses' | 'messages',
  headers: Record<string, string> = {},
): number {
  const status = thinkerStubStatus(code);
  for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
  res.setHeader('X-Thinker-Error-Code', code);
  if (apiMode === 'messages') {
    const type =
      status === 404 ? 'not_found_error' : status === 429 ? 'rate_limit_error' : 'api_error';
    res.status(status).json({ type: 'error', error: { type, message } });
    return status;
  }
  const type =
    status === 404
      ? 'invalid_request_error'
      : status === 429
        ? 'rate_limit_error'
        : 'service_unavailable';
  res.status(status).json({
    error: {
      message,
      type,
      code: status === 404 ? 'model_not_found' : code,
      param: status === 404 ? 'model' : null,
    },
  });
  return status;
}
