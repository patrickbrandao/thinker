import type { ProviderParamSpec } from 'thinker-shared';
import type { DiscoveredModel } from '../../../model-discovery/model-fetcher';
import type { ResolvedCapabilityMetadata } from '../../../model-discovery/model-capabilities';
import {
  anthropicCapabilities,
  commonFacts,
  modelFacts,
  openRouterFields,
  routedFacts,
  UNKNOWN_FACTS,
} from '../model-list-facts';

function model(overrides: Partial<DiscoveredModel> = {}): DiscoveredModel {
  return {
    id: 'claude-sonnet-5-5',
    displayName: 'Claude Sonnet 5.5',
    provider: 'anthropic',
    contextWindow: 1_000_000,
    inputPricePerToken: null,
    outputPricePerToken: null,
    capabilityReasoning: true,
    capabilityCode: true,
    qualityScore: 5,
    authType: 'api_key',
    ...overrides,
  };
}

const spec = (path: string, rest: Partial<ProviderParamSpec> = {}): ProviderParamSpec =>
  ({
    provider: 'anthropic',
    authType: 'api_key',
    model: 'claude-sonnet-5-5',
    path,
    type: 'integer',
    label: path,
    description: '',
    group: 'generation_length',
    ...rest,
  }) as ProviderParamSpec;

const CLAUDE_SPECS = [
  spec('max_tokens'),
  spec('output_config.effort', {
    type: 'enum',
    group: 'reasoning',
    values: ['low', 'medium', 'high', 'max'],
    default: 'high',
  }),
];

const GPT_SPECS = [
  spec('max_completion_tokens'),
  spec('temperature', { type: 'number', group: 'sampling' }),
  spec('reasoning_effort', {
    type: 'enum',
    group: 'reasoning',
    values: ['none', 'low', 'medium', 'high', 'xhigh'],
  }),
];

const meta = (overrides: Partial<ResolvedCapabilityMetadata> = {}): ResolvedCapabilityMetadata => ({
  modelsDevEntry: null,
  ...overrides,
});

describe('modelFacts', () => {
  it('reads effort levels, params and the output limit from the catalogs', () => {
    const facts = modelFacts(
      model(),
      CLAUDE_SPECS,
      meta({
        inputModalities: ['text', 'image'],
        modelsDevEntry: {
          id: 'claude-sonnet-5-5',
          name: 'Claude Sonnet 5.5',
          maxOutputTokens: 128000,
          toolCall: true,
          structuredOutput: true,
          inputPricePerToken: null,
          outputPricePerToken: null,
          capabilities: [],
          inputModalities: ['text', 'image'],
          outputModalities: ['text'],
        },
      }),
    );

    expect(facts).toEqual({
      maxOutputTokens: 128000,
      // No sampling param in the catalog: Claude 5.5 rejects temperature.
      supportedParameters: [
        'include_reasoning',
        'max_tokens',
        'reasoning',
        'reasoning_effort',
        'response_format',
        'structured_outputs',
        'tool_choice',
        'tools',
      ],
      efforts: ['low', 'medium', 'high', 'max'],
      defaultEffort: 'high',
      thinkingTypes: [],
      reasoning: true,
      imageInput: true,
      audioInput: false,
      structuredOutputs: true,
      tools: true,
    });
  });

  it('knows nothing without a catalog entry', () => {
    expect(modelFacts(model({ id: 'mystery' }), [], meta())).toEqual(UNKNOWN_FACTS);
  });
});

describe('commonFacts and routedFacts', () => {
  const claude = modelFacts(model(), CLAUDE_SPECS, meta());
  const gpt = modelFacts(model({ id: 'gpt-5.5', provider: 'openai' }), GPT_SPECS, meta());

  it('publishes everything any route offers', () => {
    const shared = commonFacts([claude, gpt]);
    expect(shared.efforts).toEqual(['none', 'low', 'medium', 'high', 'xhigh', 'max']);
    expect(shared.supportedParameters).toContain('temperature');
    expect(shared.supportedParameters).toContain('reasoning_effort');
    expect(shared.reasoning).toBe(true);
    expect(shared.defaultEffort).toBe('high');
  });

  it('lets an uncatalogued route add nothing instead of hiding everything', () => {
    const catalog = [model()];
    const facts = routedFacts(
      [
        { provider: 'anthropic', authType: 'api_key', model: 'claude-sonnet-5-5' },
        { provider: 'openai', authType: 'api_key', model: 'not-listed' },
      ],
      catalog,
      () => claude,
    );
    expect(facts.efforts).toEqual(claude.efforts);
    expect(routedFacts([], catalog, () => claude)).toEqual(UNKNOWN_FACTS);
  });
});

describe('published shapes', () => {
  const facts = modelFacts(model(), CLAUDE_SPECS, meta());

  it('publishes OpenRouter-style fields only when known', () => {
    expect(openRouterFields(UNKNOWN_FACTS, 1000)).toEqual({});
    expect(openRouterFields({ ...facts, maxOutputTokens: 64000 }, 1_000_000)).toMatchObject({
      max_output_tokens: 64000,
      top_provider: { context_length: 1_000_000, max_completion_tokens: 64000 },
      reasoning: { supported_efforts: ['low', 'medium', 'high', 'max'], default_effort: 'high' },
    });
  });

  it('builds Anthropic capabilities, null when nothing is known', () => {
    expect(anthropicCapabilities(UNKNOWN_FACTS)).toBeNull();
    const caps = anthropicCapabilities(facts)!;
    expect(caps.effort).toEqual({
      supported: true,
      low: { supported: true },
      medium: { supported: true },
      high: { supported: true },
      xhigh: { supported: false },
      max: { supported: true },
    });
    expect(caps.thinking.supported).toBe(true);
    expect(caps.batch).toEqual({ supported: false });
  });
});
