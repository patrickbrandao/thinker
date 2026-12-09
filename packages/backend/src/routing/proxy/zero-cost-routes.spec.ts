import type { ModelRoute } from 'thinker-shared';
import type { DiscoveredModel } from '../../model-discovery/model-fetcher';
import { isZeroCostRoute, planZeroCostChain } from './zero-cost-routes';

const route = (provider: string, authType: ModelRoute['authType'], model: string): ModelRoute => ({
  provider,
  authType,
  model,
});

const model = (
  id: string,
  provider: string,
  input: number | null,
  output: number | null,
  authType?: DiscoveredModel['authType'],
) =>
  ({
    id,
    provider,
    inputPricePerToken: input,
    outputPricePerToken: output,
    ...(authType ? { authType } : {}),
  }) as DiscoveredModel;

describe('zero-cost routes (#761)', () => {
  const catalog = [
    model('free', 'openrouter', 0, 0),
    model('paid', 'openrouter', 1e-6, 2e-6),
    model('half', 'openrouter', 0, 2e-6),
    model('unpriced', 'openrouter', null, null),
    model('custom:abc/zero', 'custom:abc', 0, 0),
    model('claude-sonnet', 'anthropic', 0, 0, 'subscription'),
  ];

  it('counts local inference and models priced at 0 in and out', () => {
    expect(isZeroCostRoute(route('ollama', 'local', 'llama3'), [])).toBe(true);
    expect(isZeroCostRoute(route('custom:abc', 'local', 'x'), [])).toBe(true);
    expect(isZeroCostRoute(route('openrouter', 'api_key', 'free'), catalog)).toBe(true);
    expect(isZeroCostRoute(route('custom:abc', 'api_key', 'custom:abc/zero'), catalog)).toBe(true);
  });

  it('does not count paid, half-priced, unpriced, unknown or subscription routes', () => {
    expect(isZeroCostRoute(route('openrouter', 'api_key', 'paid'), catalog)).toBe(false);
    expect(isZeroCostRoute(route('openrouter', 'api_key', 'half'), catalog)).toBe(false);
    expect(isZeroCostRoute(route('openrouter', 'api_key', 'unpriced'), catalog)).toBe(false);
    expect(isZeroCostRoute(route('openrouter', 'api_key', 'missing'), catalog)).toBe(false);
    expect(isZeroCostRoute(route('anthropic', 'subscription', 'claude-sonnet'), catalog)).toBe(
      false,
    );
  });

  it('keeps the zero-cost routes in chain order', () => {
    const plan = planZeroCostChain(
      [
        route('openrouter', 'api_key', 'paid'),
        route('openrouter', 'api_key', 'free'),
        route('ollama', 'local', 'llama3'),
      ],
      catalog,
    );
    expect(plan.routes.map((r) => r.model)).toEqual(['free', 'llama3']);
    expect(plan.skipped.map((r) => r.model)).toEqual(['paid']);
  });
});
