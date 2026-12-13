import type { DiscoveredModel } from '../../../model-discovery/model-fetcher';
import { UNKNOWN_FACTS, type ModelFacts } from '../model-list-facts';
import { planCapabilityFit, requestNeeds } from '../route-capability-fit';

const model = (id: string): DiscoveredModel => ({
  id,
  displayName: id,
  provider: 'openai',
  contextWindow: 128000,
  inputPricePerToken: null,
  outputPricePerToken: null,
  capabilityReasoning: false,
  capabilityCode: false,
  qualityScore: 3,
  authType: 'api_key',
});
const route = (m: string) => ({ provider: 'openai', authType: 'api_key' as const, model: m });

describe('requestNeeds', () => {
  it('detects images, tools, reasoning and JSON schema on each surface', () => {
    expect(
      requestNeeds({
        messages: [{ role: 'user', content: [{ type: 'image_url', image_url: { url: 'x' } }] }],
        tools: [{ type: 'function' }],
        reasoning_effort: 'high',
        response_format: { type: 'json_schema' },
      }),
    ).toEqual({ image: true, audio: false, tools: true, reasoning: true, jsonSchema: true });
    expect(requestNeeds({ messages: [], reasoning_effort: 'none' }).reasoning).toBe(false);
    expect(requestNeeds({ thinking: { type: 'adaptive' } }).reasoning).toBe(true);
  });
});

describe('planCapabilityFit', () => {
  const catalog = [model('text-only'), model('vision')];
  const facts: Record<string, ModelFacts> = {
    'text-only': { ...UNKNOWN_FACTS, imageInput: false },
    vision: { ...UNKNOWN_FACTS, imageInput: true },
  };
  const factsOf = (m: DiscoveredModel) => facts[m.id];
  const imageBody = { messages: [{ role: 'user', content: [{ type: 'image_url' }] }] };

  it('skips routes known to lack what the request uses', () => {
    const plan = planCapabilityFit(
      [route('text-only'), route('vision')],
      imageBody,
      catalog,
      factsOf,
    );
    expect(plan.routes.map((r) => r.model)).toEqual(['vision']);
    expect(plan.skipped.map((r) => r.model)).toEqual(['text-only']);
  });

  it('skips routes known to lack audio input', () => {
    const body = { messages: [{ role: 'user', content: [{ type: 'input_audio' }] }] };
    const audioFacts = (m: DiscoveredModel) => ({
      ...UNKNOWN_FACTS,
      audioInput: m.id === 'vision',
    });
    const plan = planCapabilityFit(
      [route('text-only'), route('vision')],
      body,
      catalog,
      audioFacts,
    );
    expect(plan.routes.map((r) => r.model)).toEqual(['vision']);
  });

  it('keeps the chain when no route has it, and unknown routes count as serving', () => {
    expect(planCapabilityFit([route('text-only')], imageBody, catalog, factsOf).skipped).toEqual(
      [],
    );
    expect(
      planCapabilityFit(
        [route('text-only'), route('uncatalogued')],
        imageBody,
        catalog,
        factsOf,
      ).routes.map((r) => r.model),
    ).toEqual(['uncatalogued']);
  });
});
