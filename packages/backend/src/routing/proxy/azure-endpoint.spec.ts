import { azureFoundryRoot, azureRerankUrl, buildAzureEndpoint } from './azure-endpoint';

const BASE = 'https://r.openai.azure.com/openai/v1';
const urlOf = (e: { baseUrl: string; buildPath: (m: string) => string }) =>
  `${e.baseUrl}${e.buildPath('dep')}`;
const tools = { tools: [{ type: 'function', function: { name: 'f' } }] };

describe('buildAzureEndpoint', () => {
  it('serves Claude over Messages on the Foundry host of the resource', () => {
    for (const base of [
      BASE,
      'https://r.cognitiveservices.azure.com/',
      'https://r.services.ai.azure.com/api/projects/p',
      'https://r.services.ai.azure.com/anthropic',
    ]) {
      const e = buildAzureEndpoint(base, { deployment: 'dep', baseModel: 'claude-sonnet-4-6' });
      expect(e.format).toBe('anthropic');
      expect(e.forwardsAnthropicBeta).toBe(true);
      expect(urlOf(e)).toBe('https://r.services.ai.azure.com/anthropic/v1/messages');
    }
  });

  it('reads the model from the deployment name when it is not recorded', () => {
    expect(buildAzureEndpoint(BASE, { deployment: 'claude-haiku-4-5' }).format).toBe('anthropic');
    expect(buildAzureEndpoint(BASE, { deployment: 'gpt-5-mini' }).openAiModel).toBe('gpt-5-mini');
    expect(buildAzureEndpoint(BASE, { deployment: 'my-dep' }).openAiModel).toBeUndefined();
  });

  it('uses Responses for callers and models that need it, Chat Completions otherwise', () => {
    const chat = buildAzureEndpoint(BASE, { deployment: 'dep', baseModel: 'gpt-5-mini' });
    expect(urlOf(chat)).toBe('https://r.openai.azure.com/openai/v1/chat/completions');
    expect(chat.buildHeaders('k')).toMatchObject({ 'api-key': 'k' });

    const responses = buildAzureEndpoint(BASE, {
      deployment: 'dep',
      baseModel: 'gpt-5-mini',
      apiMode: 'responses',
    });
    expect(responses.format).toBe('chatgpt');
    expect(urlOf(responses)).toBe('https://r.openai.azure.com/openai/v1/responses');
    expect(responses.buildHeaders('k')).toMatchObject({ 'api-key': 'k' });
  });

  it('moves tool calls to Responses only for models that refuse them on chat', () => {
    const gpt6 = buildAzureEndpoint(BASE, { deployment: 'dep', baseModel: 'gpt-6-terra' });
    expect(gpt6.variantFor?.(tools)?.format).toBe('chatgpt');
    expect(gpt6.variantFor?.({})).toBeUndefined();
    const mini = buildAzureEndpoint(BASE, { deployment: 'dep', baseModel: 'gpt-5-mini' });
    expect(mini.variantFor?.(tools)).toBeUndefined();
  });

  it('keeps other models, and the Responses caller of one, on Chat Completions', () => {
    const e = buildAzureEndpoint(BASE, {
      deployment: 'dep',
      baseModel: 'DeepSeek-V3.2',
      apiMode: 'responses',
    });
    expect(e.format).toBe('openai');
    expect(e.openAiModel).toBeUndefined();
    expect(
      buildAzureEndpoint(BASE, { deployment: 'dep', baseModel: 'gpt-oss-120b' }).openAiModel,
    ).toBeUndefined();
  });

  it('sends the key in the header the connection chose', () => {
    const e = buildAzureEndpoint(
      BASE,
      { deployment: 'dep', baseModel: 'gpt-5-mini', apiMode: 'responses' },
      'bearer',
    );
    expect(e.buildHeaders('k')).toMatchObject({ Authorization: 'Bearer k' });
  });
});

describe('Azure Foundry URLs', () => {
  it('keeps a host that is not an Azure resource', () => {
    expect(azureFoundryRoot('https://gw.example.com/openai/v1')).toBe('https://gw.example.com');
  });

  it('reranks on the Cohere provider route', () => {
    expect(azureRerankUrl(BASE)).toBe('https://r.services.ai.azure.com/providers/cohere/v2/rerank');
  });
});
