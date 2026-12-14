import { describe, expect, it } from 'vitest';
import { modelBilling } from '../../src/services/model-billing';
import { modelPrice } from '../../src/services/routing-utils';

const billing = (
  authType: string,
  provider: string,
  input: number | null | undefined,
  output: number | null | undefined,
) => modelBilling({ authType, provider, input, output });

describe('modelBilling', () => {
  it('reads Subscription for a plan, whatever the price data says', () => {
    expect(billing('subscription', 'anthropic', 0, 0)).toBe('subscription');
    expect(billing('subscription', 'openai', null, null)).toBe('subscription');
    expect(billing('subscription', 'openai', 0.000003, 0.000015)).toBe('subscription');
    expect(billing('subscription', 'opencode-go', 0, 0)).toBe('subscription');
  });

  it('reads Free only for a usage-based account priced at zero both ways', () => {
    expect(billing('api_key', 'openrouter', 0, 0)).toBe('free');
    expect(billing('api_key', 'openrouter', 0, 0.000001)).toBe('priced');
    expect(billing('api_key', 'openrouter', 0.000001, 0)).toBe('priced');
    expect(billing('api_key', 'openrouter', 0, null)).toBe('priced');
  });

  it('keeps an unknown price apart from free', () => {
    expect(billing('api_key', 'custom:1', null, null)).toBe('unknown');
    expect(billing('api_key', 'custom:1', undefined, undefined)).toBe('unknown');
  });

  it('reads Local for a local server, priced or not', () => {
    expect(billing('local', 'ollama', 0, 0)).toBe('local');
    expect(billing('local', 'ollama', null, null)).toBe('local');
  });

  it('treats a sign-in billed per token (OpenCode Console) as usage-based', () => {
    expect(billing('subscription', 'opencode', 0.000001, 0.000002)).toBe('priced');
    expect(billing('subscription', 'opencode', 0, 0)).toBe('free');
    expect(billing('subscription', 'OpenCode', 0, 0)).toBe('free');
  });
});

describe('modelPrice', () => {
  const price = { input_price_per_token: 0.0000025, output_price_per_token: 0.00001 };

  it('labels each billing kind the same way for every list', () => {
    expect(modelPrice({ authType: 'subscription', provider: 'openai' }, price).text).toBe(
      'Subscription',
    );
    expect(modelPrice({ authType: 'subscription', provider: 'anthropic' }, undefined).text).toBe(
      'Subscription',
    );
    expect(
      modelPrice(
        { authType: 'api_key', provider: 'openrouter' },
        { input_price_per_token: 0, output_price_per_token: 0 },
      ).text,
    ).toBe('Free');
    expect(modelPrice({ authType: 'local', provider: 'ollama' }, price).text).toBe('Local');
    expect(modelPrice({ authType: 'api_key', provider: 'openai' }, price).text).toBe(
      '$2.50 in, 10.00 out',
    );
    expect(modelPrice({ authType: 'api_key', provider: 'openai' }, undefined).text).toBe('');
  });

  it('keeps the per-request quota cost of a plan under the Subscription label', () => {
    expect(
      modelPrice(
        { authType: 'subscription', provider: 'opencode-go' },
        { input_price_per_token: 0, output_price_per_token: 0, cost_per_request: 0.013636 },
      ).text,
    ).toBe('Subscription ($0.0136 quota/req)');
  });
});
