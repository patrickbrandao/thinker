import {
  defaultProviderUrl,
  derivedFromSlot,
  inferenceSlotForEndpoint,
} from './provider-url-defaults';

describe('provider-url-defaults', () => {
  it('returns default URLs for inference, models, OAuth and regional slots', () => {
    expect(defaultProviderUrl('openai', 'api_key', null, 'inference')).toContain('openai.com');
    expect(defaultProviderUrl('openai', 'api_key', null, 'inference_responses')).toContain(
      'openai.com',
    );
    expect(defaultProviderUrl('openai', 'subscription', null, 'oauth_token')).toContain(
      'openai.com',
    );
    expect(defaultProviderUrl('gemini', 'subscription', null, 'code_assist')).toBeTruthy();
    expect(defaultProviderUrl('copilot', 'subscription', null, 'token_exchange')).toBeTruthy();
    expect(defaultProviderUrl('bedrock', 'api_key', 'us-west-2', 'inference_mantle')).toContain(
      'us-west-2',
    );
  });

  it('returns null for unsupported slots or unknown providers', () => {
    expect(defaultProviderUrl('openai', 'api_key', null, 'unknown_slot')).toBeNull();
    expect(defaultProviderUrl('nonexistent-provider', 'api_key', null, 'inference')).toBeNull();
    expect(defaultProviderUrl('openai', 'api_key', null, 'oauth_redirect')).toBeNull();
  });

  it('derives protocol variants and models slot from inference (never OAuth slots)', () => {
    expect(derivedFromSlot('openai', 'inference_responses')).toBe('inference');
    expect(derivedFromSlot('openai', 'models')).toBe('inference');
    expect(derivedFromSlot('bedrock', 'models')).toBe('inference_mantle');
    expect(derivedFromSlot('openai', 'oauth_token')).toBeNull();
    expect(derivedFromSlot('openai', 'oauth_revoke')).toBeNull();
  });

  it('maps endpoint keys to their inference slot', () => {
    expect(inferenceSlotForEndpoint('openai-responses')).toBe('inference_responses');
    expect(inferenceSlotForEndpoint('xai-responses')).toBe('inference_responses');
    expect(inferenceSlotForEndpoint('commandcode-anthropic')).toBe('inference_anthropic');
    expect(inferenceSlotForEndpoint('bedrock-runtime')).toBe('inference_runtime');
    expect(inferenceSlotForEndpoint('bedrock')).toBe('inference_mantle');
    expect(inferenceSlotForEndpoint('opencode-anthropic')).toBe('inference_anthropic');
    expect(inferenceSlotForEndpoint('opencode-go')).toBe('inference_openai');
    expect(inferenceSlotForEndpoint('openai')).toBe('inference');
  });
});
