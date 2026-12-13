import {
  azureOpenAiV1Base,
  buildCustomEndpoint,
  customAuthHeaders,
  googleApiRoot,
} from './provider-endpoints';

describe('buildCustomEndpoint', () => {
  it('speaks Responses under /v1', () => {
    const e = buildCustomEndpoint('https://api.example.com/v1', 'responses');
    expect(e.format).toBe('chatgpt');
    expect(`${e.baseUrl}${e.buildPath('m')}`).toBe('https://api.example.com/v1/responses');
    expect(e.buildHeaders('k')).toMatchObject({ Authorization: 'Bearer k' });
  });

  it('speaks Gemini generateContent, with or without the version in the base', () => {
    for (const base of ['https://g.example.com', 'https://g.example.com/v1beta/']) {
      const e = buildCustomEndpoint(base, 'google');
      expect(e.format).toBe('google');
      expect(`${e.baseUrl}${e.buildPath('gemini-x')}`).toBe(
        'https://g.example.com/v1beta/models/gemini-x:generateContent',
      );
      expect(e.buildStreamPath?.('gemini-x')).toBe('/v1beta/models/gemini-x:streamGenerateContent');
      expect(e.buildHeaders('k')).toMatchObject({ 'x-goog-api-key': 'k' });
    }
    expect(googleApiRoot('https://g.example.com/v1')).toBe('https://g.example.com');
  });

  it('speaks Azure OpenAI v1 with the api-key header', () => {
    for (const base of [
      'https://r.openai.azure.com',
      'https://r.openai.azure.com/openai',
      'https://r.openai.azure.com/openai/v1/',
    ]) {
      const e = buildCustomEndpoint(base, 'azure');
      expect(e.format).toBe('openai');
      expect(`${e.baseUrl}${e.buildPath('dep')}`).toBe(
        'https://r.openai.azure.com/openai/v1/chat/completions',
      );
      expect(e.buildHeaders('k')).toEqual({ 'Content-Type': 'application/json', 'api-key': 'k' });
    }
    expect(azureOpenAiV1Base('https://r.services.ai.azure.com/')).toBe(
      'https://r.services.ai.azure.com/openai/v1',
    );
  });

  it('replaces the default key header with the configured one', () => {
    expect(customAuthHeaders('bearer', 'k')).toEqual({ Authorization: 'Bearer k' });
    expect(customAuthHeaders('authorization-key', 'k')).toEqual({ Authorization: 'Key k' });
    expect(customAuthHeaders('X-Custom-Key', 'k')).toEqual({ 'X-Custom-Key': 'k' });

    const openai = buildCustomEndpoint('https://a.example.com/v1', 'openai', undefined, 'api-key');
    expect(openai.buildHeaders('k')).toEqual({
      'Content-Type': 'application/json',
      'api-key': 'k',
    });

    const anthropic = buildCustomEndpoint(
      'https://a.example.com',
      'anthropic',
      undefined,
      'bearer',
    );
    const headers = anthropic.buildHeaders('k');
    expect(headers.Authorization).toBe('Bearer k');
    expect(headers['x-api-key']).toBeUndefined();
    expect(headers['anthropic-version']).toBe('2023-06-01');
  });
});
