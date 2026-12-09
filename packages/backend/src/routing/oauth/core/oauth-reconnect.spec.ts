import { Logger } from '@nestjs/common';
import {
  OAuthReconnectRequiredError,
  classifyRefreshFailure,
  isReconnectRequiredError,
  refreshErrorCode,
  throwIfReconnectRequired,
} from './oauth-reconnect';
import {
  __resetOAuthRefreshCoordinator,
  coordinateOAuthRefresh,
  type CredentialLockOps,
} from './oauth-refresh-coordinator';
import { setAlertSink } from '../../../common/services/alert-sink';
import { OpencodeSignedOutError } from '../opencode/opencode-oauth.service';

const json = (v: unknown) => JSON.stringify(v);

describe('refreshErrorCode', () => {
  it('reads the RFC 6749, OpenAI, plain and AWS shapes', () => {
    expect(refreshErrorCode(json({ error: 'invalid_grant' }))).toBe('invalid_grant');
    expect(refreshErrorCode(json({ error: { code: 'refresh_token_reused' } }))).toBe(
      'refresh_token_reused',
    );
    expect(refreshErrorCode(json({ code: 'invalid_token' }))).toBe('invalid_token');
    expect(refreshErrorCode(json({ __type: 'com.amazon#InvalidGrantException' }))).toBe(
      'invalid_grant',
    );
    expect(refreshErrorCode('<html>bad gateway</html>')).toBeNull();
  });
});

describe('classifyRefreshFailure (#757)', () => {
  it.each([
    // OpenAI / Codex (sub-openai: 401 or 400 invalid_grant are permanent).
    [400, json({ error: 'invalid_grant' }), 'invalid_grant'],
    [401, json({ error: { code: 'refresh_token_expired' } }), 'refresh_token_expired'],
    [400, json({ error: { code: 'refresh_token_invalidated' } }), 'refresh_token_invalidated'],
    [401, '', 'http_401'],
    // Google (Gemini): 400 invalid_grant "Token has been expired or revoked."
    [400, json({ error: 'invalid_grant', error_description: 'revoked' }), 'invalid_grant'],
    // xAI OIDC, Anthropic, OpenCode Console.
    [400, json({ error: 'invalid_grant' }), 'invalid_grant'],
  ])('%i %s is definitive (%s)', (status, body, reason) => {
    expect(classifyRefreshFailure(status, body)).toBe(reason);
  });

  it.each([
    [500, json({ error: 'invalid_grant' })],
    [502, '<html>bad gateway</html>'],
    [503, ''],
    [429, json({ error: 'rate_limited' })],
    [400, json({ error: 'invalid_request' })],
    [403, json({ error: { type: 'permission_error' } })],
    // Our client registration, not this login.
    [401, json({ error: 'invalid_client' })],
  ])('%i %s is transient or not the login', (status, body) => {
    expect(classifyRefreshFailure(status, body)).toBeNull();
  });

  it('MiniMax: any 4xx but 429 is a lost session', () => {
    expect(classifyRefreshFailure(400, '{}', { anyClientError: true })).toBe('http_400');
    expect(classifyRefreshFailure(403, '{}', { anyClientError: true })).toBe('http_403');
    expect(classifyRefreshFailure(429, '{}', { anyClientError: true })).toBeNull();
    expect(classifyRefreshFailure(500, '{}', { anyClientError: true })).toBeNull();
  });

  it('Kiro: an expired client registration needs a new login', () => {
    const extra = { extraCodes: ['invalid_client', 'unauthorized_client'] };
    expect(classifyRefreshFailure(400, json({ error: 'invalid_client' }), extra)).toBe(
      'invalid_client',
    );
    expect(classifyRefreshFailure(400, json({ __type: 'ExpiredTokenException' }), extra)).toBe(
      'expired_token',
    );
    expect(classifyRefreshFailure(400, json({ error: 'invalid_client' }))).toBeNull();
  });

  it('throwIfReconnectRequired throws only for definitive refusals', () => {
    expect(() => throwIfReconnectRequired('openai', 503, '')).not.toThrow();
    expect(() => throwIfReconnectRequired('openai', 400, json({ error: 'invalid_grant' }))).toThrow(
      OAuthReconnectRequiredError,
    );
  });

  it('OpenCode signed-out errors are reconnect errors', () => {
    const err = new OpencodeSignedOutError();
    expect(isReconnectRequiredError(err)).toBe(true);
    expect(err.reason).toBe('invalid_grant');
  });
});

describe('coordinateOAuthRefresh with a dead login (#757)', () => {
  const alerts: Array<{ type: string }> = [];
  const logger = { warn: jest.fn(), error: jest.fn(), log: jest.fn() } as unknown as Logger;
  const expired = { t: 'old', r: 'refresh', e: Date.now() - 1_000 };

  beforeEach(() => {
    alerts.length = 0;
    setAlertSink((input) => alerts.push(input));
  });
  afterEach(() => {
    setAlertSink(null);
    __resetOAuthRefreshCoordinator();
  });

  const params = (refresh: jest.Mock, reconnectRequired = false) => ({
    key: 'openai:t1:Default',
    logger,
    callerBlob: expired,
    parse: (raw: string) => JSON.parse(raw) as typeof expired,
    refresh,
    withLock: <R>(fn: (ops: CredentialLockOps<typeof expired>) => Promise<R>) =>
      fn({
        readFreshRaw: async () => null,
        persist: async () => undefined,
        reconnectRequired: () => reconnectRequired,
      }),
  });

  it('never resends a refresh token already marked reconnect required', async () => {
    const refresh = jest.fn();
    await expect(coordinateOAuthRefresh(params(refresh, true))).rejects.toBeInstanceOf(
      OAuthReconnectRequiredError,
    );
    expect(refresh).not.toHaveBeenCalled();
  });

  it('a definitive refusal raises no oauth.refresh_failed alert (the mark emits its own)', async () => {
    const refresh = jest.fn().mockRejectedValue(new OAuthReconnectRequiredError('invalid_grant'));
    await expect(coordinateOAuthRefresh(params(refresh))).rejects.toBeInstanceOf(
      OAuthReconnectRequiredError,
    );
    expect(alerts.map((a) => a.type)).not.toContain('oauth.refresh_failed');
  });

  it('a transient failure still raises oauth.refresh_failed', async () => {
    const refresh = jest.fn().mockRejectedValue(new Error('Token refresh failed'));
    await expect(coordinateOAuthRefresh(params(refresh))).rejects.toThrow('Token refresh failed');
    expect(alerts.map((a) => a.type)).toContain('oauth.refresh_failed');
  });
});
