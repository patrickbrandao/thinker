import { PROVIDER_CONFIGS } from './provider-model-fetcher.service';
import { isDecisionOnlyModel, supportsDecisionModality } from './model-capabilities';
import { ModelPricingCacheService } from '../model-prices/model-pricing-cache.service';

describe('Decision catalog bug regressions (Section 2.1) & per-endpoint pricing', () => {
  it('Bug 1 (Requesty): classifies decision API entries as decisions with $0 output', () => {
    const models = PROVIDER_CONFIGS.requesty.parse(
      {
        data: [
          { id: 'typesafe/jev-1.14.0', api: 'decision', input_price: 4.2e-8, output_price: 0 },
          { id: 'openai/gpt-6-astra', api: 'chat', input_price: 1e-5, output_price: 5e-5 },
        ],
      },
      'requesty',
    );
    const jev = models.find((m) => m.id === 'typesafe/jev-1.14.0');
    const chat = models.find((m) => m.id === 'openai/gpt-6-astra');
    expect(isDecisionOnlyModel(jev)).toBe(true);
    expect(jev?.outputPricePerToken).toBe(0);
    expect(isDecisionOnlyModel(chat)).toBe(false);
  });

  it('Bug 2 (Ollama Cloud): classifies clef:27b as decisions with $0.24/1M input (never free chat)', () => {
    const models = PROVIDER_CONFIGS['ollama-cloud'].parse(
      { models: [{ name: 'clef:27b' }, { name: 'llama3.3:70b' }] },
      'ollama-cloud',
    );
    const clef = models.find((m) => m.id === 'clef:27b');
    const llama = models.find((m) => m.id === 'llama3.3:70b');
    expect(isDecisionOnlyModel(clef)).toBe(true);
    expect(clef?.inputPricePerToken).toBeCloseTo(2.4e-7, 12);
    expect(clef?.outputPricePerToken).toBe(0);
    expect(isDecisionOnlyModel(llama)).toBe(false);
  });

  it('Bug 4 (llama.cpp): preserves architecture.output_modalities containing decisions (exclusive & hybrid)', () => {
    const models = PROVIDER_CONFIGS.llamacpp.parse(
      {
        data: [
          { id: 'kev-4b.gguf', architecture: { output_modalities: ['decisions'] } },
          { id: 'granite-switch.gguf', architecture: { output_modalities: ['text', 'decisions'] } },
        ],
      },
      'llamacpp',
    );
    const kev = models.find((m) => m.id === 'kev-4b.gguf');
    const granite = models.find((m) => m.id === 'granite-switch.gguf');
    expect(isDecisionOnlyModel(kev)).toBe(true);
    expect(supportsDecisionModality(granite)).toBe(true);
    expect(isDecisionOnlyModel(granite)).toBe(false);
  });

  it('Bug 5 (Copilot): reads capabilities.type and supported_endpoints to classify decision models', () => {
    const models = PROVIDER_CONFIGS.copilot.parse(
      {
        data: [
          {
            id: 'microsoft-decision-1',
            capabilities: { type: 'decisions' },
            supported_endpoints: ['/v1/systemone'],
          },
          {
            id: 'gpt-6-luna-decisions',
            supported_endpoints: ['/v1/decisions'],
          },
          {
            id: 'gpt-6-astra',
            capabilities: { type: 'chat' },
            supported_endpoints: ['/chat/completions'],
          },
        ],
      },
      'copilot',
    );
    expect(isDecisionOnlyModel(models.find((m) => m.id === 'copilot/microsoft-decision-1'))).toBe(
      true,
    );
    expect(isDecisionOnlyModel(models.find((m) => m.id === 'copilot/gpt-6-luna-decisions'))).toBe(
      true,
    );
    expect(isDecisionOnlyModel(models.find((m) => m.id === 'copilot/gpt-6-astra'))).toBe(false);
  });

  it('OpenRouter & TypeSafe parsers keep decision models with outputModalities=["decisions"]', () => {
    const orModels = PROVIDER_CONFIGS.openrouter.parse(
      {
        data: [
          {
            id: 'typesafe/jev-1.14',
            name: 'TypeSafe Jev 1.14',
            context_length: 262144,
            pricing: { prompt: '0.000000042', completion: '0' },
            architecture: { input_modalities: ['text', 'image'], output_modalities: ['decisions'] },
          },
        ],
      },
      'openrouter',
    );
    expect(orModels).toHaveLength(1);
    expect(isDecisionOnlyModel(orModels[0])).toBe(true);

    const tsModels = PROVIDER_CONFIGS.typesafe.parse(
      { models: [{ name: 'jev-1.15.0', description: 'Next', release_date: '2026-12-01' }] },
      'typesafe',
    );
    expect(tsModels.some((m) => m.id === 'jev-1.14.0')).toBe(true);
    expect(tsModels.some((m) => m.id === 'jev-1.15.0')).toBe(true);
    expect(tsModels.every((m) => isDecisionOnlyModel(m))).toBe(true);
  });

  it('Gemini & OpenAI: marks the models their listings do not say serve decisions', () => {
    const gemini = PROVIDER_CONFIGS.gemini.parse(
      {
        models: [
          { name: 'models/gemini-decision-1', supportedGenerationMethods: [] },
          { name: 'models/gemini-4-argon', supportedGenerationMethods: ['generateContent'] },
          { name: 'models/gemini-embedding-2', supportedGenerationMethods: ['embedContent'] },
        ],
      },
      'gemini',
    );
    expect(gemini.map((m) => [m.id, isDecisionOnlyModel(m)])).toEqual([
      ['gemini-decision-1', true],
      ['gemini-4-argon', false],
    ]);

    const openai = PROVIDER_CONFIGS.openai.parse(
      { data: [{ id: 'gpt-6-luna' }, { id: 'gpt-6-sol' }] },
      'openai',
    );
    expect(openai.map((m) => [m.id, m.outputModalities])).toEqual([
      ['gpt-6-luna', ['text', 'decisions']],
      ['gpt-6-sol', undefined],
    ]);
  });

  it('ModelPricingCacheService returns distinct rates for gpt-6-luna in chat vs Decisions and exact 10-decimal precision', async () => {
    const fakeSync = { getAll: () => new Map() };
    const cache = new ModelPricingCacheService(fakeSync as never, null, null, null);
    await cache.reload();

    const chatLuna = cache.getByModel('gpt-6-luna', 'openai', 'chat');
    const decLuna = cache.getByModel('gpt-6-luna', 'openai', 'decisions');
    expect(chatLuna?.input_price_per_token).toBeCloseTo(1e-7, 12);
    expect(chatLuna?.output_price_per_token).toBeCloseTo(5e-7, 12);
    expect(decLuna?.input_price_per_token).toBeCloseTo(1e-7, 12);
    expect(decLuna?.output_price_per_token).toBe(0);

    const jev = cache.getByModel('jev-1.14.0', 'typesafe', 'decisions');
    expect(jev?.input_price_per_token).toBeCloseTo(4.2e-8, 12);
    expect(jev?.output_price_per_token).toBe(0);
    // 120 tokens * 4.2e-8 = 0.00000504 (must not truncate to 0)
    expect(120 * (jev?.input_price_per_token ?? 0)).toBeCloseTo(0.00000504, 10);
  });
});
