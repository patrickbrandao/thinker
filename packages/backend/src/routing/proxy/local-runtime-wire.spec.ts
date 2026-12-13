import type { ProviderParamSpec } from 'thinker-shared';
import type { CustomProviderModel } from '../../entities/custom-provider.entity';
import type { LocalServerType } from '../../common/constants/local-servers';
import { localRuntimeParams } from '../routing-core/local-runtime-params';
import { applyLocalRuntimeWire, keepEchoedReasoning } from './local-runtime-wire';
import { fitParamsToRoute } from './param-fit';

const specsOf = (type: LocalServerType, model: Partial<CustomProviderModel>) =>
  localRuntimeParams(type, { model_name: 'm', ...model }).map((p): ProviderParamSpec => ({
    provider: 'custom:x',
    authType: 'local',
    model: 'm',
    ...p,
  }));

/** What reaches the server: the runtime dialect, then the per-route fit. */
function wire(
  type: LocalServerType,
  model: Partial<CustomProviderModel>,
  body: Record<string, unknown>,
  messagesBody?: Record<string, unknown>,
) {
  const out = structuredClone(body);
  const specs = specsOf(type, model);
  applyLocalRuntimeWire(out, { type, specs, messagesBody });
  fitParamsToRoute(out, specs);
  return out;
}

const onOff = {
  capabilities: ['reasoning' as const],
  reasoning: { efforts: ['none', 'medium'], default: 'medium' },
};
const graded = {
  capabilities: ['reasoning' as const],
  reasoning: { efforts: ['none', 'low', 'high', 'xhigh'], default: 'high' },
};

describe('vLLM, SGLang and generic servers', () => {
  it('let the effort through while nothing is known about the reasoning', () => {
    for (const type of ['vllm', 'sglang', 'generic'] as const) {
      expect(wire(type, {}, { reasoning_effort: 'high' })).toEqual({ reasoning_effort: 'high' });
      expect(wire(type, {}, { chat_template_kwargs: { enable_thinking: false } })).toEqual({
        reasoning_effort: 'none',
      });
    }
  });

  it('name the repetition penalty the way each runtime reads it', () => {
    for (const type of ['vllm', 'sglang'] as const) {
      expect(wire(type, {}, { repeat_penalty: 1.1 })).toEqual({ repetition_penalty: 1.1 });
      expect(wire(type, {}, { repetition_penalty: 1.1 })).toEqual({ repetition_penalty: 1.1 });
    }
    expect(wire('generic', {}, { repeat_penalty: 1.1 })).toEqual({ repeat_penalty: 1.1 });
    expect(wire('llamacpp', {}, { repetition_penalty: 1.1 })).toEqual({ repeat_penalty: 1.1 });
  });
});

describe('reasoning effort on the wire', () => {
  it('moves the effort to a level the model has', () => {
    expect(wire('lmstudio', onOff, { reasoning_effort: 'max' })).toEqual({
      reasoning_effort: 'medium',
    });
    expect(wire('llamacpp', graded, { reasoning_effort: 'max' })).toEqual({
      reasoning_effort: 'xhigh',
    });
    expect(wire('ollama', graded, { reasoning: { effort: 'low' } })).toEqual({
      reasoning_effort: 'low',
    });
  });

  it('never sends one to a model that does not reason', () => {
    const plain = { unsupported: ['reasoning' as const] };
    for (const type of ['ollama', 'lmstudio', 'llamacpp'] as const) {
      expect(
        wire(type, plain, { reasoning_effort: 'high', thinking: { type: 'enabled' } }),
      ).toEqual({});
    }
  });

  it('only lets llama.cpp receive a level for a model nothing is known about', () => {
    expect(wire('ollama', {}, { reasoning_effort: 'high' })).toEqual({});
    expect(wire('lmstudio', {}, { reasoning_effort: 'max' })).toEqual({});
    expect(wire('llamacpp', {}, { reasoning_effort: 'high' })).toEqual({
      reasoning_effort: 'high',
    });
  });

  it('carries the Anthropic effort and thinking controls', () => {
    const thinking = { type: 'enabled', budget_tokens: 2048 };
    expect(wire('lmstudio', graded, { thinking }, { output_config: { effort: 'low' } })).toEqual({
      reasoning_effort: 'low',
    });
    expect(wire('llamacpp', graded, { thinking })).toEqual({
      reasoning_budget_tokens: 2048,
      thinking_budget_tokens: 2048,
    });
    // Server default off: turning thinking on has to say so.
    const off = { ...onOff, reasoning: { efforts: ['none', 'medium'], default: 'none' } };
    expect(wire('lmstudio', off, { thinking })).toEqual({ reasoning_effort: 'medium' });
    expect(wire('lmstudio', onOff, { thinking })).toEqual({});
  });
});

describe('requests a runtime refuses', () => {
  const tool = (name: string) => ({ type: 'function', function: { name } });

  it('keeps the thinking budget below max_tokens', () => {
    expect(
      wire('llamacpp', graded, {
        max_tokens: 2048,
        thinking: { type: 'enabled', budget_tokens: 31999 },
      }),
    ).toMatchObject({ max_tokens: 2048, reasoning_budget_tokens: 1024 });
  });

  it('turns the template switch into none next to a level', () => {
    expect(
      wire('lmstudio', onOff, {
        reasoning_effort: 'medium',
        chat_template_kwargs: { enable_thinking: false },
      }),
    ).toEqual({ reasoning_effort: 'none' });
  });

  it('keeps reasoning on when the asked level is below every one the model has', () => {
    expect(wire('ollama', onOff, { reasoning_effort: 'minimal' })).toEqual({
      reasoning_effort: 'medium',
    });
  });

  it('does not send llama.cpp a JSON format next to tools, and says so', () => {
    const body: Record<string, unknown> = {
      tools: [tool('a')],
      response_format: { type: 'json_object' },
    };
    expect(applyLocalRuntimeWire(body, { type: 'llamacpp', specs: [] })).toEqual([
      'response_format removed (not accepted with tools)',
    ]);
    expect(body).toEqual({ tools: [tool('a')] });
  });

  it('gives Ollama the tools its missing tool_choice would have selected', () => {
    const tools = [tool('a'), tool('b')];
    expect(wire('ollama', onOff, { tools, tool_choice: 'none' })).toEqual({});
    expect(wire('ollama', onOff, { tools, tool_choice: tool('b') })).toEqual({
      tools: [tool('b')],
    });
    expect(wire('ollama', onOff, { tools, tool_choice: 'auto' })).toEqual({ tools });
  });

  it('sends a unitless keep_alive as a number', () => {
    expect(wire('ollama', onOff, { keep_alive: '-1' })).toEqual({ keep_alive: -1 });
    expect(wire('ollama', onOff, { keep_alive: '10m' })).toEqual({ keep_alive: '10m' });
  });

  it('leaves one system message, the first', () => {
    const out = wire('llamacpp', onOff, {
      messages: [
        { role: 'system', content: 'one' },
        { role: 'developer', content: [{ type: 'text', text: 'two' }] },
        { role: 'user', content: 'hi' },
        { role: 'developer', content: 'three' },
      ],
    });
    expect(out.messages).toEqual([
      { role: 'system', content: 'one\n\ntwo' },
      { role: 'user', content: 'hi' },
      { role: 'user', content: 'three' },
    ]);
  });

  it('sends an answer cut while reasoning with empty content', () => {
    const messages = [{ role: 'assistant', content: null, reasoning_content: 'why' }];
    expect(wire('ollama', onOff, { messages }).messages).toEqual([
      { role: 'assistant', content: '', reasoning: 'why' },
    ]);
    const calls = [{ role: 'assistant', content: null, tool_calls: [{ id: '1' }] }];
    expect(wire('ollama', onOff, { messages: calls }).messages).toEqual(calls);
  });

  it('keeps the cap and the reasoning the shared sanitizer renames or drops', () => {
    expect(wire('ollama', onOff, { max_completion_tokens: 9 })).toEqual({ max_tokens: 9 });
    expect(
      keepEchoedReasoning({ messages: [{ role: 'assistant', reasoning: 'why' }] }).messages,
    ).toEqual([{ role: 'assistant', reasoning: 'why', reasoning_content: 'why' }]);
  });
});

describe('other fields', () => {
  it('keeps only the sampling params the runtime honours', () => {
    const body = { temperature: 0.5, top_k: 20, min_p: 0.1, repetition_penalty: 1.1 };
    expect(wire('ollama', onOff, body)).toEqual({ temperature: 0.5 });
    const { repetition_penalty, ...rest } = body;
    expect(wire('lmstudio', onOff, body)).toEqual({ ...rest, repeat_penalty: repetition_penalty });
  });

  it('rewrites the forms LM Studio refuses', () => {
    const tool = (name: string) => ({ type: 'function', function: { name } });
    const out = wire('lmstudio', onOff, {
      response_format: { type: 'json_object' },
      tools: [tool('a'), tool('b')],
      tool_choice: tool('b'),
    });
    expect(out).toMatchObject({
      response_format: { type: 'json_schema', json_schema: { schema: { type: 'object' } } },
      tools: [tool('b')],
      tool_choice: 'required',
    });
    expect(wire('llamacpp', onOff, { tool_choice: tool('b') })).toEqual({ tool_choice: tool('b') });
  });

  it('names the reasoning of earlier turns the way each runtime reads it', () => {
    const body = {
      messages: [
        { role: 'assistant', content: 'a', reasoning_content: 'why' },
        { role: 'assistant', content: 'b', reasoning_content: null },
      ],
    };
    expect(wire('ollama', onOff, body).messages).toEqual([
      { role: 'assistant', content: 'a', reasoning: 'why' },
      { role: 'assistant', content: 'b' },
    ]);
    expect(wire('llamacpp', onOff, body).messages).toEqual([
      body.messages[0],
      { role: 'assistant', content: 'b' },
    ]);
  });
});
