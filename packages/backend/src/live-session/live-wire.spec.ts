import type { LiveEvent } from 'thinker-shared';
import {
  accessKey,
  displayModel,
  errorMessageFrom,
  eventForViewer,
  fillTitle,
  harnessName,
  maskHeaders,
  maskUrl,
  providerDisplayName,
  sseFrame,
  titleFromPrompt,
  toLiveUsage,
} from './live-wire';

describe('live-wire helpers', () => {
  it('masks secret headers while keeping auth schemes and safe headers', () => {
    const masked = maskHeaders({
      Authorization: 'Bearer sk-secret-value',
      'X-Api-Key': 'raw-secret',
      'Anthropic-Version': '2023-06-01',
      'Content-Type': 'application/json',
    });
    expect(masked.authorization).toBe('Bearer ••••••••');
    expect(masked['x-api-key']).toBe('••••••••');
    expect(masked['anthropic-version']).toBe('2023-06-01');
    expect(masked['content-type']).toBe('application/json');
    expect(maskHeaders(null)).toEqual({});
  });

  it('masks sensitive query parameters, userinfo credentials, and inline secrets in URLs', () => {
    expect(maskUrl(null)).toBeNull();
    expect(maskUrl('https://api.example.com/v1?key=secret123&foo=bar&token=abc')).toBe(
      'https://api.example.com/v1?key=***&foo=bar&token=***',
    );
    expect(maskUrl('https://u:p@host/x?sig=abc')).toBe('https://***@host/x?sig=***');
    expect(maskUrl('https://user:p@ss@host/x?signature=xyz&api-key=secret&keep=1')).toBe(
      'https://***@host/x?signature=***&api-key=***&keep=1',
    );
    expect(maskUrl('https://host/v1/sk-proj-1234567890abcdef?other=sk-ant-1234567890abcdef')).toBe(
      'https://host/v1/[REDACTED]?other=[REDACTED]',
    );
    expect(maskUrl('https://host/path/@handle')).toBe('https://host/path/@handle');
  });

  it('detects harness names, provider display names, and strips custom model prefixes', () => {
    expect(harnessName({ 'x-claude-code-session-id': 's1' })).toBe('Claude Code');
    expect(harnessName({ 'x-openclaw-session-key': 'k1' })).toBe('OpenClaw');
    expect(harnessName({ originator: 'codex' })).toBe('Codex CLI');
    expect(harnessName({})).toBeNull();

    const custom = new Map([['u1', 'My Local vLLM']]);
    expect(providerDisplayName('custom:u1', custom)).toBe('My Local vLLM');
    expect(providerDisplayName('custom:unknown', custom)).toBe('Custom provider');
    expect(providerDisplayName(null)).toBe('unknown');

    expect(displayModel('custom:abc-123/llama-3')).toBe('llama-3');
    expect(displayModel(null)).toBe('unknown');
  });

  it('extracts readable error messages from JSON, nested error objects and plain text', () => {
    expect(errorMessageFrom('{"error":{"message":"rate limit hit"}}')).toBe('rate limit hit');
    expect(errorMessageFrom({ error: 'bad request' })).toBe('bad request');
    expect(errorMessageFrom({ message: 'upstream failed' })).toBe('upstream failed');
    expect(errorMessageFrom('plain text failure')).toBe('plain text failure');
    expect(errorMessageFrom('a'.repeat(1500)).length).toBe(1001);
  });

  it('filters request.started events according to viewer access and formats SSE frames', () => {
    expect(accessKey({ bodies: true, headers: true })).toBe('full');
    expect(accessKey({ bodies: true, headers: false })).toBe('body');
    expect(accessKey({ bodies: false, headers: true })).toBe('headers');
    expect(accessKey({ bodies: false, headers: false })).toBe('none');

    const started: LiveEvent = {
      id: 1,
      ts: 1000,
      type: 'request.started',
      data: { headers: { authorization: 'Bearer •••' }, body: { messages: [] }, model: 'gpt-4o' },
    };
    const restricted = eventForViewer(started, { bodies: false, headers: false });
    expect(restricted.data).toEqual({ model: 'gpt-4o' });
    expect(sseFrame(restricted, '{"model":"gpt-4o"}')).toBe(
      'id: 1\nevent: request.started\ndata: {"model":"gpt-4o"}\n\n',
    );
  });

  it('converts usage and derives session title once while stripping system-reminder tags', () => {
    expect(toLiveUsage(null)).toBeNull();
    expect(toLiveUsage({ prompt_tokens: 10, completion_tokens: 5 }, 3)).toEqual({
      input: 10,
      output: 5,
      cacheRead: 0,
      cacheWrite: 0,
      reasoning: 3,
    });
    expect(titleFromPrompt('<system-reminder>ignore</system-reminder>\n  Hello world  ')).toBe(
      'Hello world',
    );
    const meta = { sessionId: 's1', title: null as string | null } as never;
    fillTitle(meta, [{ role: 'user', text: 'First prompt' }]);
    fillTitle(meta, [{ role: 'user', text: 'Second prompt' }]);
    expect((meta as { title: string }).title).toBe('First prompt');
  });
});
