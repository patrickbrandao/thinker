import {
  ExceptionFilter,
  Catch,
  ArgumentsHost,
  HttpException,
  Injectable,
  Optional,
} from '@nestjs/common';
import { GATEWAY_TRANSPORT } from '../responses-state/detached-response';
import { ConfigService } from '@nestjs/config';
import { Request, Response as ExpressResponse } from 'express';
import { formatThinkerError, ThinkerErrorCode } from '../../common/errors/error-codes';
import {
  THINKER_CODE_TO_REASON,
  UNRECORDABLE_THINKER_CODES,
} from '../../common/errors/thinker-error';
import { InvalidKeyLogService } from '../../instance-settings/invalid-key-log.service';
import type { RequestWithThinkerErrorContext } from '../../otlp/interfaces/ingestion-context.interface';
import {
  CONFLICTING_API_KEY_HEADERS,
  DISABLED_API_KEY,
  SOURCE_IP_NOT_ALLOWED,
} from '../../otlp/guards/agent-key-auth.guard';
import { ProxyMessageRecorder } from './proxy-message-recorder';
import { recordedRequestHeaders } from './request-headers';
import { getDashboardUrl, sendFriendlyResponse } from './proxy-friendly-response';
import { CLAUDE_CODE_PREFIX } from '../../common/middleware/proxy-path-aliases';

/** Guard-thrown messages that should become friendly chat responses. */
const AUTH_ERROR_CODES: Record<string, ThinkerErrorCode> = {
  'Authorization header required': 'M001',
  'Empty token': 'M002',
  'Invalid API key format': 'M003',
  'API key expired': 'M004',
  'Invalid API key': 'M005',
  [CONFLICTING_API_KEY_HEADERS]: 'M006',
  [DISABLED_API_KEY]: 'M007',
  [SOURCE_IP_NOT_ALLOWED]: 'M008',
};

/** Auth rejections that still resolved the harness, so they become message rows. */
const RECORDED_AUTH_CODES = new Set<ThinkerErrorCode>(['M004', 'M007', 'M008']);

/**
 * Auth rejections with no harness behind them: they never become message rows
 * and go to the instance's invalid-key log instead (#769).
 */
const INVALID_KEY_LOG_CODES = new Set<ThinkerErrorCode>(UNRECORDABLE_THINKER_CODES);

/** Status codes that should pass through as normal HTTP errors. */
const PASSTHROUGH_STATUSES = new Set([429]);

/**
 * Decide whether the caller is a chat-rendering client (streaming SDK or chat
 * UI) versus a tool/monitor/CI pipeline. Chat clients render the assistant
 * message verbatim, so we wrap errors in a friendly HTTP-200 envelope. Tools
 * inspect status codes, so they get real 4xx/5xx responses.
 *
 * Heuristics, in order:
 *   1. `body.stream === true` → SSE chat client.
 *   2. `Accept: text/event-stream` → SSE chat client even if stream flag missing.
 *   3. Anything else (curl, monitors, non-streaming SDKs) → real status code.
 *
 * The `Accept: application/json` case explicitly falls through to step 3 so
 * non-streaming SDK callers see the actual error and can surface it to user
 * code instead of accepting a stub response as success.
 */
export function isChatRenderingClient(req: Request): boolean {
  // Background responses, async jobs and WebSockets carry errors in their own form.
  if (GATEWAY_TRANSPORT in req || isClaudeCodeSession(req)) return false;
  const body = req.body as Record<string, unknown> | undefined;
  if (body && body['stream'] === true) return true;
  const accept = req.headers['accept'];
  if (typeof accept === 'string' && accept.includes('text/event-stream')) return true;
  return false;
}

/** Signed in through `/login`: it asks for a new login on a 401, not on a chat reply. */
const isClaudeCodeSession = (req: Request) =>
  (req.originalUrl ?? '').startsWith(CLAUDE_CODE_PREFIX);

@Injectable()
@Catch(HttpException)
export class ProxyExceptionFilter implements ExceptionFilter {
  constructor(
    private readonly config: ConfigService,
    private readonly recorder: ProxyMessageRecorder,
    @Optional() private readonly invalidKeyLog?: InvalidKeyLogService,
  ) {}

  /**
   * Record an expired-key rejection (M004) against the agent the key belongs to.
   * The guard resolved that agent before noticing the expiry and left it on
   * `thinkerErrorContext`; without a context there is nobody to attribute the
   * row to, so nothing is written.
   *
   * `content` is the exact text the caller received, dashboard link included —
   * the row is only useful if it says where to generate a new key.
   */
  private recordAuthRejection(
    req: Request,
    content: string,
    code: 'M004' | 'M007' | 'M008',
    httpStatus: number,
  ): void {
    const ctx = (req as Request & RequestWithThinkerErrorContext).thinkerErrorContext;
    if (!ctx) return;
    const body = req.body as Record<string, unknown> | undefined;
    const model = typeof body?.model === 'string' ? body.model : undefined;
    this.recorder
      .recordThinkerBlockedRequest(ctx, {
        httpStatus,
        errorMessage: content,
        errorCode: code,
        reason: THINKER_CODE_TO_REASON[code],
        model,
        requestHeaders: recordedRequestHeaders(req),
      })
      .catch(() => undefined);
  }

  catch(exception: HttpException, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const req = ctx.getRequest<Request>();
    const res = ctx.getResponse<ExpressResponse>();

    const status = exception.getStatus();
    const message = exception.message;

    // Rate limit errors should stay as HTTP 429 so clients can backoff
    if (PASSTHROUGH_STATUSES.has(status)) {
      const response = exception.getResponse();
      res
        .status(status)
        .json(
          typeof response === 'string'
            ? { error: { message: response, type: 'proxy_error' } }
            : response,
        );
      return;
    }

    const isStream = (req.body as Record<string, unknown>)?.stream === true;
    const isChatClient = isChatRenderingClient(req);

    const errorCode = AUTH_ERROR_CODES[message];
    if (errorCode) {
      const friendly = formatThinkerError(errorCode);
      const dashboardUrl = getDashboardUrl(this.config);
      const content =
        errorCode === 'M004'
          ? `${friendly}: ${dashboardUrl}`
          : `${friendly}\n\nDashboard: ${dashboardUrl}`;
      // Real status — auth errors get 401, a refused source IP 403, validation
      // errors keep their status.
      const realStatus = status === 400 ? 400 : status === 403 ? 403 : 401;
      if (RECORDED_AUTH_CODES.has(errorCode)) {
        this.recordAuthRejection(req, content, errorCode as 'M004' | 'M007' | 'M008', realStatus);
      } else if (INVALID_KEY_LOG_CODES.has(errorCode)) {
        this.invalidKeyLog?.noteRequest(req, errorCode);
      }
      if (isChatClient) {
        sendFriendlyResponse(res, content, isStream);
      } else {
        if (isClaudeCodeSession(req)) res.setHeader('x-should-retry', 'false');
        res.status(realStatus).json({
          error: { message: content, type: 'auth_error', code: 'thinker_auth' },
        });
      }
      return;
    }

    if (isChatClient) {
      const content = status >= 500 ? formatThinkerError('M500') : message;
      sendFriendlyResponse(res, content, isStream);
      return;
    }

    // Tools and monitors: pass the real HTTP status with a structured envelope.
    const errorMessage =
      status >= 500 ? 'Thinker encountered an internal error. Try again shortly.' : message;
    res.status(status).json({
      error: {
        message: errorMessage,
        type: status >= 500 ? 'server_error' : 'invalid_request_error',
      },
    });
  }
}
