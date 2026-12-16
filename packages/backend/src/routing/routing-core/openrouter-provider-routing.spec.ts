import { OPENROUTER_PROVIDER_ROUTING_PARAMS } from './openrouter-provider-routing';

describe('OPENROUTER_PROVIDER_ROUTING_PARAMS', () => {
  it('defines every parameter under provider.* with provider_routing group and clientOwnsRoot', () => {
    expect(OPENROUTER_PROVIDER_ROUTING_PARAMS.length).toBeGreaterThan(0);
    const paths = new Set<string>();
    for (const def of OPENROUTER_PROVIDER_ROUTING_PARAMS) {
      expect(def.path.startsWith('provider.')).toBe(true);
      expect(def.group).toBe('provider_routing');
      expect(def.clientOwnsRoot).toBe(true);
      expect(def.default).toBeUndefined();
      expect(paths.has(def.path)).toBe(false);
      paths.add(def.path);
    }
  });

  it('includes the expected enum values and non-negative numeric bounds', () => {
    const byPath = new Map(OPENROUTER_PROVIDER_ROUTING_PARAMS.map((d) => [d.path, d]));
    expect(byPath.get('provider.sort')?.values).toEqual(['price', 'throughput', 'latency']);
    expect(byPath.get('provider.data_collection')?.values).toEqual(['allow', 'deny']);
    expect(byPath.get('provider.max_price.prompt')?.range).toEqual({ min: 0 });
    expect(byPath.get('provider.max_price.completion')?.range).toEqual({ min: 0 });
    expect(byPath.get('provider.preferred_min_throughput')?.range).toEqual({ min: 0 });
    expect(byPath.get('provider.preferred_max_latency')?.range).toEqual({ min: 0 });
  });
});
