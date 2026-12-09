import { withRetirement } from './model-retirement';
import type { DiscoveredModel } from './model-fetcher';

const model = (id: string, extra: Partial<DiscoveredModel> = {}): DiscoveredModel => ({
  id,
  displayName: id,
  provider: 'openai',
  contextWindow: 128000,
  inputPricePerToken: null,
  outputPricePerToken: null,
  capabilityReasoning: false,
  capabilityCode: false,
  qualityScore: 3,
  ...extra,
});

describe('withRetirement', () => {
  const before = Date.parse('2026-12-09T00:00:00Z');
  const after = Date.parse('2026-12-12T00:00:00Z');

  it('fills the announced date and drops the model once it passed', () => {
    expect(withRetirement(model('gpt-5'), 'openai', 'api_key', before)?.retiresAt).toBe(
      '2026-12-11T00:00:00.000Z',
    );
    expect(withRetirement(model('gpt-5'), 'openai', 'api_key', after)).toBeNull();
  });

  it("prefers the provider listing's own date", () => {
    const m = model('claude-x', { retiresAt: '2027-02-01T00:00:00.000Z' });
    expect(withRetirement(m, 'anthropic', 'api_key', before)).toBe(m);
  });

  it('leaves a model without a date untouched', () => {
    const m = model('gpt-6-luna');
    expect(withRetirement(m, 'openai', 'api_key', after)).toBe(m);
  });
});
