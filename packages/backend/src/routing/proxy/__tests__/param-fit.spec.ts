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

    it('populates valid budget_tokens without starving output when catalog default meets max_tokens (task 180)', () => {
      const claudeWithDefault = [
        spec('max_tokens', { range: { max: 64000 } }),
        spec('thinking.type', {
          type: 'enum',
          group: 'reasoning',
          values: ['enabled', 'disabled'],
        }),
        spec('thinking.budget_tokens', {
          group: 'reasoning',
          default: 4096,
          range: { min: 1024 },
        }),
      ];
      const body: Record<string, unknown> = {
        max_tokens: 4096,
        thinking: Object.freeze({ type: 'adaptive' }),
      };
      const changes = fitParamsToRoute(body, claudeWithDefault);
      expect(body.thinking).toEqual({ type: 'enabled', budget_tokens: 2048 });
      expect(changes).toContain('thinking.type adaptive→enabled');
    });

    it('does not inject budget_tokens on non-Anthropic routes whose catalog omits thinking.budget_tokens (task 180)', () => {
      const deepseekSpecs = [
        spec('max_tokens', { range: { max: 8192 } }),
        spec('thinking.type', {
          type: 'enum',
          group: 'reasoning',
          values: ['enabled', 'disabled'],
        }),
      ];
      const body: Record<string, unknown> = {
        max_tokens: 512,
        thinking: Object.freeze({ type: 'adaptive' }),
      };
      const changes = fitParamsToRoute(body, deepseekSpecs);
      expect(body.thinking).toEqual({ type: 'enabled' });
      expect(changes).toContain('thinking.type adaptive→enabled');
    });

    it('drops thinking when converting adaptive to enabled leaves no room in max_tokens (task 180)', () => {
      const body: Record<string, unknown> = {
        max_tokens: 1024,
        thinking: Object.freeze({ type: 'adaptive' }),
      };
      fitParamsToRoute(body, SONNET_45);
      expect(body).toEqual({ max_tokens: 1024 });
    });

    it('never mutates frozen thinking during fitThinkingBudget shrink or enabled→adaptive fallback (task 180)', () => {
      const shrinkThinking = Object.freeze({ type: 'enabled', budget_tokens: 100000 });
      const shrinkBody: Record<string, unknown> = {
        max_tokens: 128000,
        thinking: shrinkThinking,
      };
      fitParamsToRoute(shrinkBody, SONNET_45);
      expect(shrinkBody.thinking).toEqual({ type: 'enabled', budget_tokens: 50000 });
      expect(shrinkThinking).toEqual({ type: 'enabled', budget_tokens: 100000 });

      const adaptiveThinking = Object.freeze({ type: 'enabled', budget_tokens: 2000 });
      const adaptiveBody: Record<string, unknown> = {
        max_tokens: 1000,
        thinking: adaptiveThinking,
      };
      fitParamsToRoute(adaptiveBody, [
        ...SONNET_45.filter((s) => s.path !== 'thinking.type'),
        spec('thinking.type', {
          type: 'enum',
          group: 'reasoning',
          values: ['enabled', 'adaptive', 'disabled'],
        }),
      ]);
      expect(adaptiveBody.thinking).toEqual({ type: 'adaptive' });
      expect(adaptiveThinking).toEqual({ type: 'enabled', budget_tokens: 2000 });
    });

    it('never mutates nested objects so fallback attempts receive original parameters intact (task 180)', () => {
      const thinking = Object.freeze({ type: 'enabled', budget_tokens: 8000 });
      const outputConfig = Object.freeze({ effort: 'xhigh', format: 'json' });
      const reasoning = Object.freeze({ effort: 'high' });

      // Attempt 1 (adaptive-only Claude, shallow clone of root body as adapters do)
      const attempt1: Record<string, unknown> = {
        max_tokens: 100000,
        thinking,
        output_config: outputConfig,
        reasoning,
      };
      fitParamsToRoute(attempt1, CLAUDE);
      expect(attempt1.thinking).toEqual({ type: 'adaptive' });
      expect(attempt1.output_config).toEqual({ effort: 'high', format: 'json' });

      // Original nested objects must remain untouched for Attempt 2
      expect(thinking).toEqual({ type: 'enabled', budget_tokens: 8000 });
      expect(outputConfig).toEqual({ effort: 'xhigh', format: 'json' });
      expect(reasoning).toEqual({ effort: 'high' });

      // Attempt 2 (enabled-only fallback) still gets full original budget_tokens
      const attempt2: Record<string, unknown> = {
        max_tokens: 16000,
        thinking,
        output_config: outputConfig,
      };
      fitParamsToRoute(attempt2, SONNET_45);
      expect(attempt2.thinking).toEqual({ type: 'enabled', budget_tokens: 8000 });
      expect(attempt2.output_config).toEqual({ format: 'json' });
      expect(outputConfig).toEqual({ effort: 'xhigh', format: 'json' });
    });
  });
});
