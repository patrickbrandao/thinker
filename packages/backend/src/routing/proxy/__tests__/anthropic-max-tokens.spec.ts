import { applyAnthropicMessagesMutations, toAnthropicRequest } from '../anthropic-adapter';
import {
  defaultAnthropicMaxTokens,
  FALLBACK_ANTHROPIC_MAX_TOKENS,
  NON_STREAMING_MAX_TOKENS_CAP,
} from '../anthropic-max-tokens';

describe('defaultAnthropicMaxTokens (#753)', () => {
  it('uses the model max output when streaming', () => {
    expect(defaultAnthropicMaxTokens(128_000, true)).toBe(128_000);
  });

  it('caps non-streaming calls', () => {
    expect(defaultAnthropicMaxTokens(128_000, false)).toBe(NON_STREAMING_MAX_TOKENS_CAP);
    expect(defaultAnthropicMaxTokens(8_192, false)).toBe(8_192);
  });

  it('falls back when the model max output is unknown', () => {
    expect(defaultAnthropicMaxTokens(undefined, true)).toBe(FALLBACK_ANTHROPIC_MAX_TOKENS);
    expect(defaultAnthropicMaxTokens(0, false)).toBe(FALLBACK_ANTHROPIC_MAX_TOKENS);
  });

  it('feeds the translated and native request bodies, and the caller value wins', () => {
    const messages = [{ role: 'user', content: 'hi' }];
    expect(toAnthropicRequest({ messages }, 'm', { defaultMaxTokens: 64_000 }).max_tokens).toBe(
      64_000,
    );
    expect(
      toAnthropicRequest({ messages, max_tokens: 100 }, 'm', { defaultMaxTokens: 64_000 })
        .max_tokens,
    ).toBe(100);
    expect(
      applyAnthropicMessagesMutations({ messages }, { defaultMaxTokens: 64_000 }).max_tokens,
    ).toBe(64_000);
    expect(toAnthropicRequest({ messages }, 'm').max_tokens).toBe(FALLBACK_ANTHROPIC_MAX_TOKENS);
  });
});
