import { mergeLocalModel } from 'thinker-shared';
import type { CustomProviderModel } from '../../entities/custom-provider.entity';
import {
  llamaTemplateFacts,
  lmStudioReasoning,
  ollamaReasoning,
  ollamaSamplingParams,
  type LocalModelReport,
} from './local-model-facts';

describe('lmStudioReasoning', () => {
  it.each([
    [['off', 'on'], 'on', { efforts: ['none', 'medium'], default: 'medium' }],
    [['off', 'on'], 'off', { efforts: ['none', 'medium'], default: 'none' }],
    [['low', 'medium', 'high'], 'low', { efforts: ['low', 'medium', 'high'], default: 'low' }],
    [
      ['off', 'low', 'high', 'xhigh', 'on'],
      'high',
      { efforts: ['none', 'low', 'high', 'xhigh'], default: 'high' },
    ],
    // `max` is a 400 on /v1/chat/completions.
    [['off', 'high', 'max'], 'max', { efforts: ['none', 'high'] }],
    [['on'], 'on', { efforts: [] }],
  ])('%j (default %s)', (allowed_options, fallback, expected) => {
    expect(lmStudioReasoning({ allowed_options, default: fallback })).toEqual(expected);
  });

  it('is unknown without options', () => {
    expect(lmStudioReasoning({ default: 'on' })).toBeUndefined();
    expect(lmStudioReasoning(null)).toBeUndefined();
  });
});

describe('ollamaReasoning', () => {
  it('reads named levels, writing false as none', () => {
    expect(
      ollamaReasoning({ values: [false, 'off', 'low', 'high', 'xhigh'], default: 'high' }, 'qwen4'),
    ).toEqual({ efforts: ['none', 'low', 'high', 'xhigh'], default: 'high' });
    expect(ollamaReasoning({ values: [false, true], default: true }, 'qwen3')).toEqual({
      efforts: ['none', 'medium'],
      default: 'medium',
    });
  });

  it('offers no off switch when the model always thinks', () => {
    expect(ollamaReasoning({ values: [true], default: true }, 'deepseek2')).toEqual({
      efforts: [],
    });
  });

  it('falls back by family on servers without the metadata', () => {
    expect(ollamaReasoning(undefined, 'gptoss').efforts).toEqual(['low', 'medium', 'high']);
    expect(ollamaReasoning(undefined, 'qwen3').efforts).toEqual(['none', 'medium']);
  });
});

describe('llamaTemplateFacts', () => {
  it('limits a template that prints any level to the three gpt-oss ones', () => {
    const levels = ['minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'none'];
    expect(
      llamaTemplateFacts({
        chat_template: 'Reasoning: {{ reasoning_effort }}',
        chat_template_caps: { reasoning_effort_levels: levels },
      }).levels,
    ).toEqual({ efforts: ['low', 'medium', 'high'] });
  });

  it('keeps tools and reasoning unknown without the fields', () => {
    expect(llamaTemplateFacts(null)).toEqual({ tools: undefined, reasoning: undefined });
    expect(llamaTemplateFacts({ chat_template: 'plain' })).toEqual({
      tools: undefined,
      reasoning: false,
    });
  });
});

it('ollamaSamplingParams lets the Modelfile win over the author metadata', () => {
  expect(
    ollamaSamplingParams('stop "<|im_end|>"\ntemperature    0.6\ntop_k 20', {
      'general.sampling.temp': 1,
      'general.sampling.top_p': 0.949999988,
    }),
  ).toEqual({ temperature: 0.6, top_p: 0.95 });
});

describe('llamaTemplateFacts across builds', () => {
  const props = (caps: object, chat_template = '{{ messages }}') => ({
    chat_template,
    chat_template_caps: { supports_reasoning_effort: true, ...caps },
  });

  it('leaves the levels open on builds that do not list them', () => {
    expect(llamaTemplateFacts(props({}))).toMatchObject({ reasoning: true });
    expect(llamaTemplateFacts(props({})).levels).toBeUndefined();
  });

  it('adds the level the list leaves out for being the template default', () => {
    expect(
      llamaTemplateFacts(
        props({ reasoning_effort_levels: ['low'], reasoning_effort_rejected: ['medium'] }),
      ).levels,
    ).toEqual({ efforts: ['low', 'high'] });
  });

  it('keeps an off level the server lists', () => {
    expect(llamaTemplateFacts(props({ reasoning_effort_levels: ['none', 'high'] })).levels).toEqual(
      { efforts: ['none', 'high'] },
    );
  });
});

describe('mergeLocalModel', () => {
  const stored: CustomProviderModel = {
    model_name: 'm',
    context_window: 262144,
    capabilities: ['tools'],
  };
  const report = {
    context_window: 8192,
    context_source: 'loaded' as const,
    capabilities: ['reasoning'],
    unsupported: ['vision'],
    reasoning: { efforts: ['none', 'medium'] },
  } satisfies LocalModelReport as LocalModelReport;

  it('keeps the window of a pre-existing model until the user refreshes', () => {
    expect(mergeLocalModel(stored, report, false)).toEqual({
      model_name: 'm',
      context_window: 262144,
      capabilities: ['tools', 'reasoning'],
      unsupported: ['vision'],
      reasoning: { efforts: ['none', 'medium'] },
    });
    expect(mergeLocalModel(stored, report, true)).toMatchObject({
      context_window: 8192,
      context_source: 'loaded',
      manual: [],
    });
  });

  it('keeps what may have been ticked by hand in an older row', () => {
    const ticked: CustomProviderModel = { ...stored, capabilities: ['vision'] };
    expect(mergeLocalModel(ticked, report, false).capabilities).toEqual(['vision', 'reasoning']);
    expect(mergeLocalModel(ticked, report, true).capabilities).toEqual(['reasoning']);
  });

  it('replaces the stand-in window of a model saved without one', () => {
    const standIn: CustomProviderModel = { model_name: 'm', context_window: 128000 };
    expect(mergeLocalModel(standIn, report, false).context_window).toBe(8192);
  });

  it('never overwrites typed fields', () => {
    const typed: CustomProviderModel = {
      ...stored,
      manual: ['context_window', 'capabilities'],
    };
    expect(mergeLocalModel(typed, report, true)).toEqual(typed);
  });

  it('keeps a running window when the model is unloaded, and follows a reload', () => {
    const running = mergeLocalModel({ ...stored, manual: [] }, report, false);
    const idle = { context_window: 262144, context_source: 'max' as const };
    expect(mergeLocalModel(running, idle, false)).toMatchObject({
      context_window: 8192,
      unsupported: ['vision'],
      reasoning: { efforts: ['none', 'medium'] },
    });
    expect(
      mergeLocalModel(running, { context_window: 32768, context_source: 'loaded' }, false),
    ).toMatchObject({ context_window: 32768 });
  });
});
