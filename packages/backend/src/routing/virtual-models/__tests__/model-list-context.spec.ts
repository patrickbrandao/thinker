import type { ModelRoute } from 'thinker-shared';
import type { DiscoveredModel } from '../../../model-discovery/model-fetcher';
import {
  autoContextLength,
  tierContextWindow,
  type TierContextSource,
} from '../model-list-context';
import type { RouteSnapshot } from '../virtual-model-chain';

const route = (provider: string, model: string): ModelRoute => ({
  provider,
  authType: 'api_key',
  model,
});

const discovered = (id: string, provider: string, contextWindow: number): DiscoveredModel =>
  ({
    id,
    displayName: id,
    provider,
    contextWindow,
    inputPricePerToken: 0,
    outputPricePerToken: 0,
    capabilityReasoning: false,
    capabilityCode: false,
    qualityScore: 3,
    authType: 'api_key',
  }) as DiscoveredModel;

const CATALOG: DiscoveredModel[] = [
  discovered('gpt-4o', 'openai', 128000),
  discovered('gpt-4o-mini', 'openai', 100000),
  discovered('claude-sonnet-4-5', 'anthropic', 200000),
  discovered('deepseek-chat', 'deepseek', 64000),
  discovered('mystery', 'mistral', 0),
];

/** Every connection in the catalog is connected for the agent. */
const SNAPSHOT: RouteSnapshot = {
  catalog: CATALOG,
  providers: ['openai', 'anthropic', 'deepseek', 'mistral'].map((provider) => ({
    provider,
    authType: 'api_key',
  })),
};

const tier = (name: string, overrides: Partial<TierContextSource> = {}): TierContextSource => ({
  tier: name,
  override_route: null,
  auto_assigned_route: null,
  fallback_routes: null,
  response_mode: 'buffered',
  ...overrides,
});

const allTiers = (overrides: Record<string, Partial<TierContextSource>> = {}) =>
  ['simple', 'standard', 'complex', 'reasoning', 'default'].map((name) =>
    tier(name, overrides[name]),
  );

describe('tierContextWindow', () => {
  it('uses the override and its fallbacks when the override is available', () => {
    expect(
      tierContextWindow(
        tier('default', {
          override_route: route('openai', 'gpt-4o'),
          fallback_routes: [route('anthropic', 'claude-sonnet-4-5')],
          // Never reached while the override is available.
          auto_assigned_route: route('deepseek', 'deepseek-chat'),
        }),
        SNAPSHOT,
      ),
    ).toEqual({ kind: 'known', value: 128000 });
  });

  it('uses the legacy auto-assigned route when there is no override', () => {
    expect(
      tierContextWindow(
        tier('default', { auto_assigned_route: route('deepseek', 'deepseek-chat') }),
        SNAPSHOT,
      ),
    ).toEqual({ kind: 'known', value: 64000 });
  });

  it('walks fallbacks then the auto-assigned route when the override is unavailable', () => {
    expect(
      tierContextWindow(
        tier('default', {
          override_route: route('openai', 'gpt-retired'),
          fallback_routes: [route('anthropic', 'claude-sonnet-4-5')],
          auto_assigned_route: route('deepseek', 'deepseek-chat'),
        }),
        SNAPSHOT,
      ),
    ).toEqual({ kind: 'known', value: 64000 });
  });

  it('is empty without any route', () => {
    expect(tierContextWindow(tier('default'), SNAPSHOT)).toEqual({ kind: 'empty' });
  });

  it('skips a route of a disconnected provider', () => {
    // Groq is neither in the catalog nor in the agent's credential rows.
    expect(
      tierContextWindow(
        tier('default', {
          override_route: route('groq', 'llama-3.3-70b'),
          fallback_routes: [route('openai', 'gpt-4o')],
          auto_assigned_route: route('deepseek', 'deepseek-chat'),
        }),
        SNAPSHOT,
      ),
    ).toEqual({ kind: 'known', value: 64000 });
    expect(
      tierContextWindow(tier('default', { override_route: route('groq', 'llama') }), SNAPSHOT),
    ).toEqual({ kind: 'empty' });
  });

  it('is unknown on cold discovery of a connected provider', () => {
    const cold: RouteSnapshot = {
      ...SNAPSHOT,
      providers: [...SNAPSHOT.providers, { provider: 'groq', authType: 'api_key' }],
    };
    expect(
      tierContextWindow(tier('default', { override_route: route('groq', 'llama') }), cold),
    ).toEqual({ kind: 'unknown' });
  });

  it('is unknown when a route window is unknown', () => {
    expect(
      tierContextWindow(tier('default', { override_route: route('mistral', 'mystery') }), SNAPSHOT),
    ).toEqual({ kind: 'unknown' });
  });
});

describe('autoContextLength', () => {
  it('is the Default chain window', () => {
    expect(
      autoContextLength({
        tiers: allTiers({
          default: {
            override_route: route('openai', 'gpt-4o'),
            fallback_routes: [route('deepseek', 'deepseek-chat')],
          },
          // Only the Default slot is reachable by `auto`.
          simple: { override_route: route('openai', 'gpt-4o-mini') },
        }),
        snapshot: SNAPSHOT,
      }),
    ).toBe(64000);
  });

  it('stays present when the Default has only the legacy auto-assigned route', () => {
    expect(
      autoContextLength({
        tiers: allTiers({ default: { auto_assigned_route: route('openai', 'gpt-4o') } }),
        snapshot: SNAPSHOT,
      }),
    ).toBe(128000);
  });

  it('is omitted when the Default is empty or missing', () => {
    expect(autoContextLength({ tiers: allTiers(), snapshot: SNAPSHOT })).toBeNull();
    expect(autoContextLength({ tiers: [], snapshot: SNAPSHOT })).toBeNull();
  });

  it('is omitted when a Default route window is unknown', () => {
    expect(
      autoContextLength({
        tiers: allTiers({
          default: {
            override_route: route('openai', 'gpt-4o'),
            fallback_routes: [route('mistral', 'mystery')],
          },
        }),
        snapshot: SNAPSHOT,
      }),
    ).toBeNull();
  });

  it('is omitted when a Default route connection has no models in the snapshot', () => {
    expect(
      autoContextLength({
        tiers: allTiers({ default: { override_route: route('groq', 'llama-3') } }),
        snapshot: SNAPSHOT,
      }),
    ).toBeNull();
  });

  it('ignores rows that are not the Default slot', () => {
    expect(
      autoContextLength({
        tiers: [
          ...allTiers({ default: { override_route: route('openai', 'gpt-4o') } }),
          tier('legacy-slot', { override_route: route('deepseek', 'deepseek-chat') }),
        ],
        snapshot: SNAPSHOT,
      }),
    ).toBe(128000);
  });
});
