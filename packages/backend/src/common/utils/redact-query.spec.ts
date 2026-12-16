import { EventEmitter } from 'node:events';
import { Logger } from '@nestjs/common';
import { redactQuery } from './redact-query';
import { httpErrorLogger } from '../middleware/http-error-logger.middleware';
import { createRateLimitReachedHandler } from '../middleware/rate-limit-log';
import { logManagementRequest } from '../guards/api-key.guard';

describe('redactQuery and request log redaction (085)', () => {
  afterEach(() => jest.restoreAllMocks());

  it('redacts credential query parameters while keeping benign params', () => {
    expect(
      redactQuery(
        '/v1beta/models/gemini:generateContent?key=AIzaSecret123&alt=sse&token=tok_xyz&sig=deadbeef&code=oauth_code',
      ),
    ).toBe(
      '/v1beta/models/gemini:generateContent?key=[REDACTED]&alt=sse&token=[REDACTED]&sig=[REDACTED]&code=[REDACTED]',
    );
    expect(redactQuery('/api/v1/health')).toBe('/api/v1/health');
  });

  it('redacts sensitive query parameters in httpErrorLogger', () => {
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    const req = {
      method: 'POST',
      originalUrl: '/v1beta/models/gemini:generateContent?key=AIzaSuperSecret999&alt=sse',
      headers: { 'user-agent': 'test-agent' },
      socket: { remoteAddress: '203.0.113.10' },
    };
    const res = Object.assign(new EventEmitter(), { statusCode: 401 });
    httpErrorLogger(req as never, res as never, () => {});
    res.emit('finish');

    expect(warn).toHaveBeenCalledTimes(1);
    const logged = String(warn.mock.calls[0]?.[0] ?? '');
    expect(logged).toContain('key=[REDACTED]');
    expect(logged).toContain('alt=sse');
    expect(logged).not.toContain('AIzaSuperSecret999');
  });

  it('redacts sensitive query parameters in rate-limit and management audit logs', () => {
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    const handler = createRateLimitReachedHandler('auth');
    const req = {
      method: 'GET',
      originalUrl: '/api/auth/callback?code=secret_code_1&state=ok',
      headers: {},
      socket: { remoteAddress: '203.0.113.10' },
    };
    const res = { status: jest.fn().mockReturnThis(), send: jest.fn() };
    handler(req as never, res as never, () => {}, { statusCode: 429, message: 'Too many' });
    expect(String(warn.mock.calls[0]?.[0])).toContain('code=[REDACTED]');
    expect(String(warn.mock.calls[0]?.[0])).not.toContain('secret_code_1');

    const auditLogger = { log: jest.fn() } as unknown as Logger;
    logManagementRequest(
      auditLogger,
      {
        method: 'GET',
        originalUrl: '/api/v1/messages?api_key=thk_adm_secret&limit=10',
        headers: {},
        socket: { remoteAddress: '203.0.113.10' },
      } as never,
      undefined,
      {
        kind: 'api_key',
        keyName: 'ops',
        keyId: 'k1',
        ctx: { tenantId: 't1', userId: 'u1' },
      } as never,
      'API',
    );
    const auditLine = String((auditLogger.log as jest.Mock).mock.calls[0]?.[0]);
    expect(auditLine).toContain('api_key=[REDACTED]');
    expect(auditLine).not.toContain('thk_adm_secret');
  });
});
