import { UnauthorizedException, BadRequestException, HttpException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ArgumentsHost } from '@nestjs/common';
import { ProxyExceptionFilter } from '../proxy-exception.filter';
import { CONFLICTING_API_KEY_HEADERS } from '../../../otlp/guards/agent-key-auth.guard';
import type { ProxyMessageRecorder } from '../proxy-message-recorder';

function createMockHost(body: Record<string, unknown> = {}, headers: Record<string, string> = {}) {
  const req: Record<string, unknown> = { body, headers };

  const res = {
    setHeader: jest.fn(),
    status: jest.fn().mockReturnThis(),
    json: jest.fn(),
    send: jest.fn(),
  };

  return {
    host: {
      switchToHttp: () => ({
        getRequest: () => req,
        getResponse: () => res,
      }),
    } as unknown as ArgumentsHost,
    res,
    req,
  };
}

/** Helper for the existing tests that exercised the chat-client friendly path. */
function chatHost(body: Record<string, unknown> = {}) {
  return createMockHost(body, { accept: 'text/event-stream' });
}

describe('ProxyExceptionFilter', () => {
  let filter: ProxyExceptionFilter;
  let config: jest.Mocked<ConfigService>;
  let recordThinkerBlockedRequest: jest.Mock;

  beforeEach(() => {
    config = {
      get: jest.fn((key: string) => {
        if (key === 'app.betterAuthUrl') return 'http://localhost:2099';
        return undefined;
      }),
    } as unknown as jest.Mocked<ConfigService>;

    recordThinkerBlockedRequest = jest.fn().mockResolvedValue(undefined);
    filter = new ProxyExceptionFilter(config, {
      recordThinkerBlockedRequest,
    } as unknown as ProxyMessageRecorder);
  });

  describe('invalid-key log (#769)', () => {
    it('notes an unattributable rejection and leaves attributable ones to the harness', () => {
      const noteRequest = jest.fn();
      filter = new ProxyExceptionFilter(
        config,
        { recordThinkerBlockedRequest } as unknown as ProxyMessageRecorder,
        { noteRequest } as never,
      );
      const unknown = createMockHost();
      filter.catch(new UnauthorizedException('Invalid API key'), unknown.host);
      expect(noteRequest).toHaveBeenCalledWith(unknown.req, 'M005');

      noteRequest.mockClear();
      filter.catch(new UnauthorizedException('API key expired'), createMockHost().host);
      expect(noteRequest).not.toHaveBeenCalled();
    });
  });

  describe('auth errors (401) — chat client', () => {
    it('converts "Authorization header required" to friendly message', () => {
      const { host, res } = chatHost();
      filter.catch(new UnauthorizedException('Authorization header required'), host);

      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({
          choices: expect.arrayContaining([
            expect.objectContaining({
              message: expect.objectContaining({
                content: expect.stringContaining('Missing the Authorization header'),
              }),
            }),
          ]),
        }),
      );
    });

    it('converts "Empty token" to friendly message', () => {
      const { host, res } = chatHost();
      filter.catch(new UnauthorizedException('Empty token'), host);

      expect(res.status).toHaveBeenCalledWith(200);
      const content = res.json.mock.calls[0][0].choices[0].message.content;
      expect(content).toContain('Bearer token is empty');
    });

    it('converts "Invalid API key format" to friendly message', () => {
      const { host, res } = chatHost();
      filter.catch(new UnauthorizedException('Invalid API key format'), host);

      expect(res.status).toHaveBeenCalledWith(200);
      const content = res.json.mock.calls[0][0].choices[0].message.content;
      expect(content).toContain('thk_');
    });

    it('converts "API key expired" with dashboard URL', () => {
      const { host, res } = chatHost();
      filter.catch(new UnauthorizedException('API key expired'), host);

      expect(res.status).toHaveBeenCalledWith(200);
      const content = res.json.mock.calls[0][0].choices[0].message.content;
      expect(content).toContain('expired');
      expect(content).toContain('http://localhost:2099');
      expect(content).not.toContain('/routing');
    });

    it('converts "Invalid API key" to friendly message', () => {
      const { host, res } = chatHost();
      filter.catch(new UnauthorizedException('Invalid API key'), host);

      expect(res.status).toHaveBeenCalledWith(200);
      const content = res.json.mock.calls[0][0].choices[0].message.content;
      expect(content).toContain("I don't recognize this key");
    });

    it('mentions both key transports when no key was sent (M001)', () => {
      const { host, res } = chatHost();
      filter.catch(new UnauthorizedException('Authorization header required'), host);

      const content = res.json.mock.calls[0][0].choices[0].message.content;
      expect(content).toContain('[🦚 Thinker M001]');
      expect(content).toContain('Authorization: Bearer');
      expect(content).toContain('x-api-key');
    });

    it('converts conflicting key headers to M006', () => {
      const { host, res } = chatHost();
      filter.catch(new UnauthorizedException(CONFLICTING_API_KEY_HEADERS), host);

      expect(res.status).toHaveBeenCalledWith(200);
      const content = res.json.mock.calls[0][0].choices[0].message.content;
      expect(content).toContain('[🦚 Thinker M006]');
      expect(content).toContain('Authorization and x-api-key headers carry different credentials');
    });
  });

  describe('recording an expired key (M004)', () => {
    it('records the rejection against the agent the guard resolved', () => {
      const { host, req } = chatHost({ model: 'gpt-4o' });
      req.thinkerErrorContext = {
        tenantId: 't-1',
        agentId: 'a-1',
        agentName: 'Fireplace',
        userId: 'u-1',
      };

      filter.catch(new UnauthorizedException('API key expired'), host);

      expect(recordThinkerBlockedRequest).toHaveBeenCalledWith(
        req.thinkerErrorContext,
        expect.objectContaining({
          httpStatus: 401,
          errorCode: 'M004',
          reason: 'key_expired',
          model: 'gpt-4o',
          errorMessage: expect.stringContaining('M004'),
        }),
      );
    });

    it('stores the same text the caller saw, dashboard link included', () => {
      const { host, req, res } = chatHost();
      req.thinkerErrorContext = {
        tenantId: 't-1',
        agentId: 'a-1',
        agentName: 'Fireplace',
        userId: null,
      };

      filter.catch(new UnauthorizedException('API key expired'), host);

      const recorded = recordThinkerBlockedRequest.mock.calls[0][1].errorMessage as string;
      const shown = res.json.mock.calls[0][0].choices[0].message.content as string;
      expect(recorded).toBe(shown);
      // A row that doesn't say where to generate a new key isn't actionable.
      expect(recorded).toContain('http://localhost:2099');
    });

    it('records nothing when the key never resolved to an agent', () => {
      const { host } = chatHost();
      filter.catch(new UnauthorizedException('API key expired'), host);
      expect(recordThinkerBlockedRequest).not.toHaveBeenCalled();
    });

    it('records nothing for auth failures that cannot be attributed', () => {
      const { host, req } = chatHost();
      req.thinkerErrorContext = {
        tenantId: 't-1',
        agentId: 'a-1',
        agentName: 'Fireplace',
        userId: null,
      };
      filter.catch(new UnauthorizedException('Invalid API key'), host);
      expect(recordThinkerBlockedRequest).not.toHaveBeenCalled();
    });

    it('swallows a recorder failure rather than turning a 401 into a 500', () => {
      recordThinkerBlockedRequest.mockRejectedValueOnce(new Error('db down'));
      const { host, req, res } = chatHost();
      req.thinkerErrorContext = {
        tenantId: 't-1',
        agentId: 'a-1',
        agentName: 'Fireplace',
        userId: null,
      };

      expect(() => filter.catch(new UnauthorizedException('API key expired'), host)).not.toThrow();
      expect(res.status).toHaveBeenCalledWith(200);
    });

    it('omits a non-string model rather than persisting garbage', () => {
      const { host, req } = chatHost({ model: 42 });
      req.thinkerErrorContext = {
        tenantId: 't-1',
        agentId: 'a-1',
        agentName: 'Fireplace',
        userId: null,
      };

      filter.catch(new UnauthorizedException('API key expired'), host);

      expect(recordThinkerBlockedRequest).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ model: undefined }),
      );
    });

    it('includes dashboard URL in auth error messages', () => {
      const { host, res } = chatHost();
      filter.catch(new UnauthorizedException('Invalid API key'), host);

      const content = res.json.mock.calls[0][0].choices[0].message.content;
      expect(content).toContain('Dashboard: http://localhost:2099');
      expect(content).not.toContain('Dashboard: http://localhost:2099/routing');
    });
  });

  describe('streaming responses', () => {
    it('returns SSE format when stream=true', () => {
      const { host, res } = createMockHost({ stream: true });
      filter.catch(new UnauthorizedException('Invalid API key'), host);

      expect(res.setHeader).toHaveBeenCalledWith('Content-Type', 'text/event-stream');
      expect(res.status).toHaveBeenCalledWith(200);
      const payload = res.send.mock.calls[0][0] as string;
      expect(payload).toContain('data: [DONE]');
      expect(payload).toContain('chat.completion.chunk');
    });

    it('returns SSE friendly response when client sends Accept: text/event-stream', () => {
      const { host, res } = createMockHost({}, { accept: 'text/event-stream' });
      filter.catch(new UnauthorizedException('Invalid API key'), host);

      expect(res.status).toHaveBeenCalledWith(200);
      // Friendly JSON envelope is used here because stream=false even though
      // the Accept header signals a chat client.
      expect(res.json).toHaveBeenCalled();
    });
  });

  describe('429 passthrough', () => {
    it('passes rate limit errors through as HTTP 429', () => {
      const { host, res } = createMockHost();
      filter.catch(
        new HttpException('Too many requests — wait a few seconds and retry.', 429),
        host,
      );

      expect(res.status).toHaveBeenCalledWith(429);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({
          error: expect.objectContaining({
            message: 'Too many requests — wait a few seconds and retry.',
          }),
        }),
      );
    });

    it('passes structured 429 errors through unchanged', () => {
      const errorBody = { error: { message: 'Rate limited', type: 'rate_limit' } };
      const { host, res } = createMockHost();
      filter.catch(new HttpException(errorBody, 429), host);

      expect(res.status).toHaveBeenCalledWith(429);
      expect(res.json).toHaveBeenCalledWith(errorBody);
    });
  });

  describe('other errors — chat client', () => {
    it('converts 400 errors to friendly chat message', () => {
      const { host, res } = chatHost();
      filter.catch(new BadRequestException('messages array is required'), host);

      expect(res.status).toHaveBeenCalledWith(200);
      const content = res.json.mock.calls[0][0].choices[0].message.content;
      expect(content).toBe('messages array is required');
    });

    it('converts 500 errors to generic friendly message', () => {
      const { host, res } = chatHost();
      filter.catch(new HttpException('Some internal error', 500), host);

      expect(res.status).toHaveBeenCalledWith(200);
      const content = res.json.mock.calls[0][0].choices[0].message.content;
      expect(content).toContain('[🦚 Thinker M500]');
      expect(content).toContain('Something broke on our end');
      expect(content).toContain(
        'https://github.com/patrickbrandao/thinker/blob/main/docs/erros.md#m500',
      );
    });

    it('converts unknown auth message to friendly message', () => {
      const { host, res } = chatHost();
      filter.catch(new UnauthorizedException('Some unknown auth error'), host);

      expect(res.status).toHaveBeenCalledWith(200);
      const content = res.json.mock.calls[0][0].choices[0].message.content;
      expect(content).toBe('Some unknown auth error');
    });
  });

  describe('non-chat clients receive real HTTP statuses', () => {
    it('returns HTTP 401 with structured error envelope for known auth errors', () => {
      const { host, res } = createMockHost();
      filter.catch(new UnauthorizedException('Invalid API key'), host);

      expect(res.status).toHaveBeenCalledWith(401);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({
          error: expect.objectContaining({
            type: 'auth_error',
            code: 'thinker_auth',
            message: expect.stringContaining("don't recognize this key"),
          }),
        }),
      );
    });

    it('returns HTTP 401 with M006 for conflicting key headers', () => {
      const { host, res } = createMockHost();
      filter.catch(new UnauthorizedException(CONFLICTING_API_KEY_HEADERS), host);

      expect(res.status).toHaveBeenCalledWith(401);
      const payload = res.json.mock.calls[0][0];
      expect(payload.error.type).toBe('auth_error');
      expect(payload.error.code).toBe('thinker_auth');
      expect(payload.error.message).toContain('[🦚 Thinker M006]');
    });

    it('records nothing for conflicting key headers (no agent resolved)', () => {
      const { host } = createMockHost();
      filter.catch(new UnauthorizedException(CONFLICTING_API_KEY_HEADERS), host);
      expect(recordThinkerBlockedRequest).not.toHaveBeenCalled();
    });

    it('returns HTTP 400 when a known auth error originated as a 400', () => {
      const { host, res } = createMockHost();
      filter.catch(new BadRequestException('Invalid API key format'), host);

      expect(res.status).toHaveBeenCalledWith(400);
      const payload = res.json.mock.calls[0][0];
      expect(payload.error.type).toBe('auth_error');
    });

    it('returns the original 400 status for validation errors', () => {
      const { host, res } = createMockHost();
      filter.catch(new BadRequestException('messages array is required'), host);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({
          error: expect.objectContaining({
            type: 'invalid_request_error',
            message: 'messages array is required',
          }),
        }),
      );
    });

    it('returns 500 with a sanitized message for server errors', () => {
      const { host, res } = createMockHost();
      filter.catch(new HttpException('Some internal error', 500), host);

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({
          error: expect.objectContaining({
            type: 'server_error',
            message: expect.stringContaining('internal error'),
          }),
        }),
      );
    });

    it('treats Accept: application/json callers as non-chat', () => {
      const { host, res } = createMockHost({}, { accept: 'application/json' });
      filter.catch(new UnauthorizedException('Invalid API key'), host);

      expect(res.status).toHaveBeenCalledWith(401);
    });

    it('treats stream=false + no accept header as non-chat', () => {
      const { host, res } = createMockHost({ stream: false });
      filter.catch(new UnauthorizedException('Invalid API key'), host);

      expect(res.status).toHaveBeenCalledWith(401);
    });
  });

  // The gateway no longer has a plan paywall, so a 402 (even one carrying a
  // quota-style body) gets no special treatment: it follows the same generic
  // path as any other 4xx, and no upgrade link is ever rendered.
  describe('402 responses (no plan paywall)', () => {
    const legacyPlanBlock = () =>
      new HttpException({ statusCode: 402, code: 'QUOTA_EXCEEDED', limit: 0, used: 0 }, 402);

    it('returns the generic 4xx envelope to an SDK/tool client', () => {
      const { host, res } = createMockHost({}, { accept: 'application/json' });
      filter.catch(legacyPlanBlock(), host);

      expect(res.status).toHaveBeenCalledWith(402);
      expect(res.json).toHaveBeenCalledWith({
        error: { message: expect.any(String), type: 'invalid_request_error' },
      });
      const payload = res.json.mock.calls[0][0];
      expect(JSON.stringify(payload)).not.toMatch(/insufficient_quota|upgrade|M204/i);
    });

    it('renders the plain exception message for a chat client, without an upgrade link', () => {
      const { host, res } = chatHost();
      filter.catch(new HttpException('Payment required by upstream', 402), host);

      expect(res.status).toHaveBeenCalledWith(200);
      const content = res.json.mock.calls[0][0].choices[0].message.content as string;
      expect(content).toBe('Payment required by upstream');
      expect(content).not.toMatch(/upgrade|M204/i);
    });

    it('streams the plain exception message to a streaming chat client', () => {
      const { host, res } = createMockHost({ stream: true });
      filter.catch(legacyPlanBlock(), host);

      expect(res.status).toHaveBeenCalledWith(200);
      const payload = res.send.mock.calls[0][0] as string;
      expect(payload).toContain('data: [DONE]');
      expect(payload).not.toMatch(/upgrade|M204/i);
    });

    it('never records a blocked-request row for a 402', () => {
      const { host } = createMockHost({}, { accept: 'application/json' });
      filter.catch(legacyPlanBlock(), host);

      expect(recordThinkerBlockedRequest).not.toHaveBeenCalled();
    });
  });
});
