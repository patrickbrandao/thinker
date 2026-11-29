import type { ProviderParamSpec } from 'thinker-shared';
import { fitParamsToRoute } from '../param-fit';

const spec = (path: string, rest: Partial<ProviderParamSpec> = {}): ProviderParamSpec =>
  ({
    provider: 'x',
    authType: 'api_key',
    model: 'm',
    path,
    type: 'integer',
    label: path,
    description: '',
    group: 'generation_length',
    ...rest,
  }) as ProviderParamSpec;

const CLAUDE = [
  spec('max_tokens', { range: { max: 64000 } }),
  spec('thinking.type', { type: 'enum', group: 'reasoning', values: ['disabled', 'adaptive'] }),
  spec('output_config.effort', {
    type: 'enum',
    group: 'reasoning',
    values: ['low', 'medium', 'high', 'max'],
  }),
];

describe('fitParamsToRoute', () => {
  it('leaves a route without a catalog entry untouched', () => {
    const body = { reasoning_effort: 'xhigh', temperature: 0.2 };
    expect(fitParamsToRoute(body, [])).toEqual([]);
    expect(body).toEqual({ reasoning_effort: 'xhigh', temperature: 0.2 });
  });

  it('moves a missing effort level, swaps thinking type, caps max_tokens, drops sampling', () => {
    const body: Record<string, unknown> = {
      max_tokens: 100000,
      temperature: 0.7,
      thinking: { type: 'enabled', budget_tokens: 8000 },
      output_config: { effort: 'xhigh' },
    };
    const changes = fitParamsToRoute(body, CLAUDE);
    expect(body).toEqual({
      max_tokens: 64000,
      thinking: { type: 'adaptive' },
      output_config: { effort: 'high' },
    });
    expect(changes).toEqual([
      'output_config.effort xhigh→high',
      'thinking.type enabled→adaptive',
      'max_tokens 100000→64000',
      'temperature removed (route does not take it)',
    ]);
  });

  it('honours the effort fit of the virtual model', () => {
    const body: Record<string, unknown> = { output_config: { effort: 'xhigh' } };
    fitParamsToRoute(body, CLAUDE, 'up');
    expect(body).toEqual({ output_config: { effort: 'max' } });
  });

  it('removes effort and thinking from a route that does not reason', () => {
    const body: Record<string, unknown> = {
      reasoning_effort: 'high',
      reasoning: { effort: 'high' },
      thinking: { type: 'enabled' },
      temperature: 1,
    };
    const changes = fitParamsToRoute(body, [
      spec('max_tokens'),
      spec('temperature', { type: 'number', group: 'sampling' }),
    ]);
    expect(body).toEqual({ temperature: 1 });
    expect(changes).toHaveLength(3);
  });

  it('removes only the effort when the route reasons without effort levels', () => {
    const body: Record<string, unknown> = {
      reasoning_effort: 'low',
      thinking: { type: 'enabled' },
    };
    fitParamsToRoute(body, [
      spec('extra_body.enable_thinking', { type: 'boolean', group: 'reasoning' }),
    ]);
    expect(body).toEqual({ thinking: { type: 'enabled' } });
  });

  describe('thinking budget', () => {
    const SONNET_45 = [
      spec('max_tokens', { range: { max: 64000 } }),
      spec('thinking.type', { type: 'enum', group: 'reasoning', values: ['enabled', 'disabled'] }),
      spec('thinking.budget_tokens', { group: 'reasoning', range: { min: 1024 } }),
    ];

    it('shrinks the budget with a capped max_tokens', () => {
      const body: Record<string, unknown> = {
        max_tokens: 128000,
        thinking: { type: 'enabled', budget_tokens: 100000 },
      };
      const changes = fitParamsToRoute(body, SONNET_45);
      expect(body).toEqual({
        max_tokens: 64000,
        thinking: { type: 'enabled', budget_tokens: 50000 },
      });
      expect(changes).toContain('thinking.budget_tokens 100000→50000 (below max_tokens 64000)');
    });

    it('keeps the budget below max_tokens even without a cap', () => {
      const body: Record<string, unknown> = {
        max_tokens: 8000,
        thinking: { type: 'enabled', budget_tokens: 8000 },
      };
      fitParamsToRoute(body, SONNET_45);
      expect(body.thinking).toEqual({ type: 'enabled', budget_tokens: 7999 });
    });

    it('leaves a budget that already fits alone', () => {
      const body: Record<string, unknown> = {
        max_tokens: 16000,
        thinking: { type: 'enabled', budget_tokens: 4000 },
      };
      expect(fitParamsToRoute(body, SONNET_45)).toEqual([]);
    });

    it('drops thinking when max_tokens leaves no room for the minimum budget', () => {
      const body: Record<string, unknown> = {
        max_tokens: 1000,
        thinking: { type: 'enabled', budget_tokens: 2000 },
      };
      fitParamsToRoute(body, SONNET_45);
      expect(body).toEqual({ max_tokens: 1000 });
    });

    it('turns it adaptive instead when the route takes adaptive thinking', () => {
      const body: Record<string, unknown> = {
        max_tokens: 1000,
        thinking: { type: 'enabled', budget_tokens: 2000 },
      };
      fitParamsToRoute(body, [
        ...SONNET_45.filter((s) => s.path !== 'thinking.type'),
        spec('thinking.type', {
          type: 'enum',
          group: 'reasoning',
          values: ['enabled', 'adaptive', 'disabled'],
        }),
      ]);
      expect(body.thinking).toEqual({ type: 'adaptive' });
    });
  });
});
