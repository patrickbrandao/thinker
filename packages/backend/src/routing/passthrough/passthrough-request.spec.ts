import {
  parsePassthroughUrl,
  passthroughRefusal,
  passthroughRequestHeaders,
  passthroughResponseHeaders,
  passthroughTargetUrl,
  type PassthroughRules,
} from './passthrough-request';

const BUILT_IN = (provider: string): PassthroughRules => ({ provider, isLocal: false });

describe('parsePassthroughUrl', () => {
  it('splits the provider, the path as encoded and the query', () => {
    expect(parsePassthroughUrl('/passthrough/OpenAI/v1/files/a%2Fb?limit=2&after=x')).toEqual({
      provider: 'openai',
      path: '/v1/files/a%2Fb',
      decoded: '/v1/files/a/b',
      query: '?limit=2&after=x',
    });
  });

  it('drops keys sent in the query', () => {
    const { query } = parsePassthroughUrl(
      '/passthrough/gemini/v1beta/models?key=thk_abc&alt=sse&x=thk_abc&API_KEY=1',
    );
    expect(query).toBe('?alt=sse');
  });

  it.each([
    '/passthrough/openai',
    '/passthrough/openai/',
    '/passthrough//v1/models',
    '/passthrough/openai/v1/../organization/users',
    '/passthrough/openai/v1/%2e%2e/organization',
    '/passthrough/openai/v1/%252e%252e/organization',
    '/passthrough/openai//evil.test/v1',
    '/passthrough/openai/%2F%2Fevil.test',
    '/passthrough/openai/v1\\..\\x',
    '/passthrough/openai/v1/%5c%5cevil.test',
    '/passthrough/openai/v1/a%0d%0aHost:evil',
    '/passthrough/openai/v1/organization;x',
    '/passthrough/openai/v1/a%23b',
    '/passthrough/openai/v1/%zz',
  ])('refuses %s', (url) => {
    expect(() => parsePassthroughUrl(url)).toThrow();
  });
});

describe('passthroughTargetUrl', () => {
  const target = (base: string, url: string) =>
    passthroughTargetUrl(base, parsePassthroughUrl(url));

  it('appends the path to the base, keeping its prefix and the encoding', () => {
    expect(target('https://api.openai.com', '/passthrough/openai/v1/models?a=1')).toBe(
      'https://api.openai.com/v1/models?a=1',
    );
    expect(target('https://gw.corp.test/llm/', '/passthrough/x/v1/models')).toBe(
      'https://gw.corp.test/llm/v1/models',
    );
    expect(target('https://b.test', '/passthrough/bedrock/model/arn%3Aaws%3Ax%2Fy/converse')).toBe(
      'https://b.test/model/arn%3Aaws%3Ax%2Fy/converse',
    );
  });

  it('never leaves the host of the connection', () => {
    for (const path of [
      '/@evil.test/v1',
      '/evil.test/v1',
      '/http://evil.test',
      '/.evil.test/v1',
      '/:80/v1',
      '/v1/x@evil.test',
    ]) {
      let url: string;
      try {
        url = target('https://api.openai.com', `/passthrough/openai${path}`);
      } catch {
        continue;
      }
      expect(new URL(url).host).toBe('api.openai.com');
    }
  });
});

describe('passthroughRefusal', () => {
  it.each([
    ['openai', 'POST', '/v1/chat/completions'],
    ['openai', 'GET', '/v1/models'],
    ['openai', 'POST', '/v1/fine_tuning/jobs'],
    ['openai', 'DELETE', '/v1/files/file-1'],
    ['openai', 'DELETE', '/v1/vector_stores/vs_1/files/file-1'],
    ['anthropic', 'POST', '/v1/messages/batches'],
    ['anthropic', 'POST', '/v1/messages/count_tokens'],
    ['anthropic', 'DELETE', '/v1/messages/batches/b'],
    ['gemini', 'POST', '/upload/v1beta/files'],
    ['gemini', 'DELETE', '/v1beta/cachedContents/c'],
    ['bedrock', 'POST', '/model/anthropic.claude-sonnet-4-6-v1:0/converse'],
    ['fireworks', 'POST', '/inference/v1/workflows/accounts/fireworks/models/flux/text_to_image'],
    ['fireworks', 'GET', '/v1/accounts/fireworks/models'],
  ])('lets %s %s %s through', (provider, method, path) => {
    expect(passthroughRefusal(method, path, BUILT_IN(provider))).toBeNull();
  });

  it.each([
    ['openai', 'GET', '/v1/organization/users'],
    ['openai', 'GET', '/v1/Organization/admin_api_keys'],
    ['openai', 'POST', '/v1/projects/p/api_keys'],
    ['openai', 'POST', '/v1/realtime/client_secrets'],
    ['openai', 'POST', '/v1/realtime/sessions'],
    ['openai', 'DELETE', '/v1/fine_tuning/jobs/ft'],
    ['openai', 'DELETE', '/v1/models/ft:gpt'],
    ['openai', 'POST', '/v1/fine_tuning/checkpoints/c/permissions'],
    ['anthropic', 'GET', '/v1/organizations/api_keys'],
    ['openrouter', 'GET', '/api/v1/credits'],
    ['openrouter', 'POST', '/api/v1/keys'],
    ['openrouter', 'GET', '/api/v1/key'],
    ['deepgram', 'POST', '/v1/auth/grant'],
    ['deepgram', 'GET', '/v1/projects/p/balances'],
    ['elevenlabs', 'GET', '/v1/user/subscription'],
    ['elevenlabs', 'DELETE', '/v1/voices/v'],
    ['gemini', 'POST', '/v1alpha/auth_tokens'],
    ['gemini', 'POST', '/v1beta/tunedModels/x:transferOwnership'],
    ['fireworks', 'POST', '/v1/accounts/a/deployments'],
    ['deepseek', 'GET', '/user/balance'],
  ])('blocks %s %s %s', (provider, method, path) => {
    expect(passthroughRefusal(method, path, BUILT_IN(provider))).not.toBeNull();
  });

  it('keeps a Vertex connection on publisher models of its own project', () => {
    const rules: PassthroughRules = {
      provider: 'vertex',
      isLocal: false,
      vertex: { project: 'mine', location: 'global' },
    };
    const at = (path: string) => passthroughRefusal('POST', path, rules);
    const call = 'publishers/google/models/g:generateContent';
    expect(at(`/v1/projects/mine/locations/global/${call}`)).toBeNull();
    expect(at(`/v1/${call}`)).toBeNull();
    expect(at(`/v1/projects/other/locations/global/${call}`)).not.toBeNull();
    expect(at('/v1/projects/mine/locations/global/endpoints')).not.toBeNull();
    expect(at('/v1/projects/mine')).not.toBeNull();
  });

  it('blocks model management of a local server, not its inference', () => {
    const local: PassthroughRules = { provider: null, isLocal: true };
    expect(passthroughRefusal('POST', '/api/chat', local)).toBeNull();
    expect(passthroughRefusal('POST', '/tokenize', local)).toBeNull();
    for (const path of [
      '/api/pull',
      '/api/delete',
      '/v1/load_lora_adapter',
      '/sleep',
      '/slots/0',
    ]) {
      expect(passthroughRefusal('POST', path, local)).not.toBeNull();
    }
  });
});

describe('passthrough headers', () => {
  it("swaps the caller's credentials for the connection's", () => {
    const out = passthroughRequestHeaders(
      {
        host: 'thinker.test',
        authorization: 'Bearer thk_secret',
        'x-api-key': 'thk_secret',
        'x-custom-auth': 'thk_secret',
        cookie: 'session=1',
        connection: 'keep-alive, x-drop-me',
        'x-drop-me': '1',
        'content-length': '2',
        'x-forwarded-for': '10.0.0.1',
        'openai-organization': 'org-other',
        'content-type': 'multipart/form-data; boundary=x',
        'anthropic-beta': 'files-api-2025-04-14',
        'anthropic-version': '2023-06-01',
        'idempotency-key': 'i',
      },
      { 'x-api-key': 'real', 'Content-Type': 'application/json', 'anthropic-version': 'old' },
      true,
    );
    expect(out).toEqual({
      'content-type': 'multipart/form-data; boundary=x',
      'anthropic-beta': 'files-api-2025-04-14',
      'anthropic-version': '2023-06-01',
      'idempotency-key': 'i',
      'x-api-key': 'real',
    });
  });

  it('announces no content type without a body', () => {
    expect(passthroughRequestHeaders({}, { 'Content-Type': 'application/json' }, false)).toEqual(
      {},
    );
  });

  it('drops cookies, redirects and transport headers of the answer', () => {
    const headers = new Headers({
      'content-type': 'application/json',
      'content-encoding': 'gzip',
      'content-length': '10',
      'set-cookie': 'a=b',
      location: 'https://evil.test',
      'access-control-allow-origin': '*',
      'x-request-id': 'r',
    });
    expect(passthroughResponseHeaders(headers)).toEqual({
      'content-type': 'application/json',
      'x-request-id': 'r',
    });
  });
});
