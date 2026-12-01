import {
  DECISION_PROVIDER_ELIGIBILITY,
  defaultDecisionCapabilities,
  getDecisionProviderEligibility,
  isDecisionEmulationVetoed,
  supportsNativeDecisions,
} from '../src/decision-capabilities';

describe('decision-capabilities', () => {
  it('marks openai/gemini api_key as supported and subscription as unsupported', () => {
    expect(supportsNativeDecisions('openai', 'api_key')).toBe(true);
    expect(supportsNativeDecisions('openai', 'subscription')).toBe(false);
    expect(supportsNativeDecisions('gemini', 'api_key')).toBe(true);
    expect(supportsNativeDecisions('gemini', 'subscription')).toBe(false);
  });

  it('marks typesafe, openrouter, fireworks, pioneer, qwen, requesty, opencode, commandcode, ollama as supported', () => {
    expect(supportsNativeDecisions('typesafe', 'api_key')).toBe(true);
    expect(supportsNativeDecisions('openrouter', 'api_key')).toBe(true);
    expect(supportsNativeDecisions('fireworks', 'api_key')).toBe(true);
    expect(supportsNativeDecisions('pioneer', 'api_key')).toBe(true);
    expect(supportsNativeDecisions('qwen', 'api_key')).toBe(true);
    expect(supportsNativeDecisions('requesty', 'api_key')).toBe(true);
    expect(supportsNativeDecisions('opencode', 'api_key')).toBe(true);
    expect(supportsNativeDecisions('opencode-go', 'subscription')).toBe(true);
    expect(supportsNativeDecisions('commandcode', 'subscription')).toBe(true);
    expect(supportsNativeDecisions('ollama', 'local')).toBe(true);
  });

  it('keeps announced/indeterminate providers ineligible for native decisions', () => {
    expect(supportsNativeDecisions('nvidia', 'api_key')).toBe(false);
    expect(supportsNativeDecisions('vertex', 'api_key')).toBe(false);
    expect(supportsNativeDecisions('bedrock', 'api_key')).toBe(false);
  });

  it('vetoes LLM emulation on byteplus and xiaomi subscriptions (Terms of Service)', () => {
    expect(isDecisionEmulationVetoed('byteplus', 'subscription')).toBe(true);
    expect(isDecisionEmulationVetoed('xiaomi', 'subscription')).toBe(true);
    expect(isDecisionEmulationVetoed('byteplus', 'api_key')).toBe(false);
    expect(isDecisionEmulationVetoed('xiaomi', 'api_key')).toBe(false);
    expect(isDecisionEmulationVetoed('anthropic', 'api_key')).toBe(false);
  });

  it('normalizes provider aliases and returns safe defaults for unknown pairs', () => {
    expect(getDecisionProviderEligibility('typesafe-ai', 'api_key').nativeSupported).toBe(true);
    expect(getDecisionProviderEligibility('fastino', 'api_key').nativeSupported).toBe(true);
    const unknown = getDecisionProviderEligibility('unknown-provider', 'api_key');
    expect(unknown.nativeSupported).toBe(false);
    expect(unknown.emulationVetoed).toBe(false);
  });

  it('has unique (provider, authType) entries in DECISION_PROVIDER_ELIGIBILITY', () => {
    const keys = DECISION_PROVIDER_ELIGIBILITY.map((e) => `${e.provider}:${e.authType}`);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('builds defaultDecisionCapabilities with overrides merged', () => {
    const caps = defaultDecisionCapabilities({
      multimodal: true,
      imageMode: 'assets',
      limits: { maxQuestions: 64 },
    });
    expect(caps.multimodal).toBe(true);
    expect(caps.imageMode).toBe('assets');
    expect(caps.limits?.maxQuestions).toBe(64);
    expect(caps.limits?.maxChoiceOptions).toBe(255);
  });
});
