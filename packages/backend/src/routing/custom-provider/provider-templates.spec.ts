import type { CatalogProvider } from '../../database/models-dev-sync.service';
import { providerTemplate, templateModel } from './provider-templates';

const provider = (over: Partial<CatalogProvider> = {}): CatalogProvider => ({
  id: 'example',
  name: 'Example AI',
  api: 'https://api.example-llm.test/v1',
  npm: '@ai-sdk/openai-compatible',
  doc: 'https://docs.example-llm.test',
  modelCount: 3,
  ...over,
});

describe('providerTemplate', () => {
  it('turns a catalog provider into the fields of a custom provider', () => {
    expect(providerTemplate(provider())).toEqual({
      id: 'example',
      name: 'Example AI',
      base_url: 'https://api.example-llm.test/v1',
      api_kind: 'openai',
      doc_url: 'https://docs.example-llm.test/',
      model_count: 3,
    });
    expect(providerTemplate(provider({ npm: '@ai-sdk/anthropic' }))?.api_kind).toBe('anthropic');
    expect(providerTemplate(provider({ npm: '@ai-sdk/openai' }))?.api_kind).toBe('responses');
  });

  it('leaves out what a custom provider could not reach', () => {
    for (const over of [
      { npm: '@ai-sdk/amazon-bedrock' },
      { npm: undefined },
      { api: undefined },
      { api: 'http://api.example-llm.test/v1' },
      { api: 'http://127.0.0.1:1234/v1' },
      { api: 'https://api.example-llm.test/${ACCOUNT_ID}/v1' },
      { api: 'https://user:pw@api.example-llm.test/v1' },
      { api: 'https://api.example-llm.test/v4' },
      { api: 'https://api.example-llm.test/v1?key=1' },
    ]) {
      expect(providerTemplate(provider(over))).toBeNull();
    }
  });

  it('leaves out providers Thinker has built in, by id or by host', () => {
    expect(providerTemplate(provider({ id: 'groq' }))).toBeNull();
    expect(providerTemplate(provider({ api: 'https://api.deepseek.com/v1' }))).toBeNull();
  });

  it('fits the name to what a custom provider accepts', () => {
    expect(providerTemplate(provider({ name: 'Nuvem (São Paulo) / LLM' }))?.name).toBe(
      'Nuvem Sao Paulo LLM',
    );
    expect(providerTemplate(provider({ name: '智谱' }))?.name).toBe('example');
    expect(providerTemplate(provider({ name: 'x'.repeat(80) }))?.name).toHaveLength(50);
  });
});

describe('templateModel', () => {
  it('keeps unknown prices apart from free ones', () => {
    const entry = {
      id: 'm',
      name: 'M',
      contextWindow: 128000,
      inputPricePerToken: 0.0000006,
      outputPricePerToken: null,
      capabilities: [],
      inputModalities: [],
      outputModalities: [],
    };
    expect(templateModel(entry)).toEqual({
      model_name: 'm',
      input_price_per_million_tokens: 0.6,
      context_window: 128000,
    });
    expect(
      templateModel({ ...entry, outputPricePerToken: 0 }).output_price_per_million_tokens,
    ).toBe(0);
  });
});
