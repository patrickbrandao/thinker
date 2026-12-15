import {
  healJson,
  inBandFailure,
  repairChatCompletionBody,
  repairHintsFromChatBody,
  repairToolArguments,
  rescueToolCalls,
  servedModelCheckApplies,
  servedModelMismatch,
  splitLeadingThink,
  type RepairHints,
} from '../completion-repair';

const weatherSchema = {
  type: 'object',
  properties: {
    city: { type: 'string' },
    days: { type: 'integer' },
    filters: { type: 'object' },
    tags: { type: 'array' },
  },
};
const tools = new Map<string, Record<string, unknown> | undefined>([
  ['get_weather', weatherSchema],
  ['read_file', { type: 'object', properties: { path: { type: 'string' } } }],
]);
const hints: RepairHints = { tools, wantsJson: false };

describe('completion-repair', () => {
  describe('repairHintsFromChatBody', () => {
    it('reads function tools and JSON mode', () => {
      const h = repairHintsFromChatBody({
        tools: [{ type: 'function', function: { name: 'a', parameters: { type: 'object' } } }],
        response_format: { type: 'json_schema' },
      });
      expect([...h!.tools.keys()]).toEqual(['a']);
      expect(h!.wantsJson).toBe(true);
    });
  });

  describe('splitLeadingThink', () => {
    it('moves a leading block to reasoning', () => {
      expect(splitLeadingThink('  <think>plan it</think>\n\nHello')).toEqual({
        reasoning: 'plan it',
        content: 'Hello',
      });
    });
    it('ignores a block that is not leading or never closes', () => {
      expect(splitLeadingThink('Hi <think>x</think>')).toBeNull();
      expect(splitLeadingThink('<think>never closes')).toBeNull();
    });
  });

  describe('rescueToolCalls', () => {
    it('Qwen/Hermes <tool_call> JSON', () => {
      const r = rescueToolCalls(
        'Let me check.\n<tool_call>\n{"name": "get_weather", "arguments": {"city": "Recife"}}\n</tool_call>',
        tools,
      );
      expect(r).toEqual({
        calls: [{ name: 'get_weather', arguments: '{"city":"Recife"}' }],
        text: 'Let me check.',
      });
    });
    it('Qwen3-Coder <function=><parameter=> XML, typed by the schema', () => {
      const r = rescueToolCalls(
        '<tool_call>\n<function=get_weather>\n<parameter=city>\n123\n</parameter>\n<parameter=days>\n3\n</parameter>\n</function>\n</tool_call>',
        tools,
      );
      expect(JSON.parse(r!.calls[0]!.arguments)).toEqual({ city: '123', days: 3 });
    });
    it('Llama <function=name>{json}</function>', () => {
      const r = rescueToolCalls('<function=read_file>{"path": "a.ts"}</function>', tools);
      expect(r!.calls).toEqual([{ name: 'read_file', arguments: '{"path":"a.ts"}' }]);
    });
    it('Kimi section markers', () => {
      const r = rescueToolCalls(
        '<|tool_calls_section_begin|><|tool_call_begin|>functions.get_weather:0<|tool_call_argument_begin|>{"city":"Natal"}<|tool_call_end|><|tool_calls_section_end|>',
        tools,
      );
      expect(r!.calls).toEqual([{ name: 'get_weather', arguments: '{"city":"Natal"}' }]);
    });
    it('DeepSeek markers with a fenced body', () => {
      const r = rescueToolCalls(
        '<｜tool▁calls▁begin｜><｜tool▁call▁begin｜>function<｜tool▁sep｜>read_file\n```json\n{"path":"x"}\n```<｜tool▁call▁end｜><｜tool▁calls▁end｜>',
        tools,
      );
      expect(r!.calls).toEqual([{ name: 'read_file', arguments: '{"path":"x"}' }]);
    });
    it('Claude-style <function_calls><invoke>', () => {
      const r = rescueToolCalls(
        '<function_calls><invoke name="get_weather"><parameter name="city">Belém</parameter></invoke></function_calls>',
        tools,
      );
      expect(r!.calls).toEqual([{ name: 'get_weather', arguments: '{"city":"Belém"}' }]);
    });
    it('bare or fenced JSON naming a requested tool', () => {
      expect(
        rescueToolCalls('```json\n{"name":"read_file","parameters":{"path":"b"}}\n```', tools)!
          .calls,
      ).toEqual([{ name: 'read_file', arguments: '{"path":"b"}' }]);
    });
    it('leaves unknown tools and plain JSON alone', () => {
      expect(
        rescueToolCalls('<tool_call>{"name":"rm_rf","arguments":{}}</tool_call>', tools),
      ).toBeNull();
      expect(rescueToolCalls('{"name":"Ana","age":3}', tools)).toBeNull();
      expect(rescueToolCalls('just text', tools)).toBeNull();
    });
  });

  describe('repairToolArguments', () => {
    it('decodes a whole object sent as a JSON string', () => {
      expect(repairToolArguments(JSON.stringify('{"city":"Recife"}'), weatherSchema)).toBe(
        '{"city":"Recife"}',
      );
    });
    it('decodes object and array parameters sent as strings, never string parameters', () => {
      const args = JSON.stringify({ city: '{"x":1}', filters: '{"rain":true}', tags: '["a"]' });
      expect(JSON.parse(repairToolArguments(args, weatherSchema))).toEqual({
        city: '{"x":1}',
        filters: { rain: true },
        tags: ['a'],
      });
    });
    it('returns the input when nothing changes', () => {
      expect(repairToolArguments('{"city":"Recife"}', weatherSchema)).toBe('{"city":"Recife"}');
      expect(repairToolArguments('not json', weatherSchema)).toBe('not json');
    });
  });

  describe('healJson', () => {
    it('keeps valid JSON, unwraps fences and prose', () => {
      expect(healJson('{"a":1}')).toBe('{"a":1}');
      expect(healJson('```json\n{"a":1}\n```')).toBe('{"a":1}');
      expect(healJson('Sure! Here it is: {"a":{"b":2}} Hope it helps.')).toBe('{"a":{"b":2}}');
      expect(healJson('Here: [1,2,3].')).toBe('[1,2,3]');
    });
    it('returns null without JSON', () => {
      expect(healJson('no json here')).toBeNull();
    });
  });

  describe('servedModelMismatch', () => {
    it('flags another family', () => {
      expect(servedModelMismatch('qwen/qwen3-coder:free', 'minimax/minimax-m2.5')).toBe(true);
      expect(servedModelMismatch('anthropic/claude-opus-5', 'gpt-4o-mini')).toBe(true);
    });
    it('accepts versions, dates, vendor prefixes and tags of the same model', () => {
      expect(servedModelMismatch('openai/gpt-4o', 'gpt-4o-2024-08-06')).toBe(false);
      expect(servedModelMismatch('openai/gpt-oss-120b:free', 'openai/gpt-oss-120b')).toBe(false);
      expect(servedModelMismatch('qwen/qwen3-coder', 'qwen/qwen3-coder-480b-a35b-07-25')).toBe(
        false,
      );
      expect(servedModelMismatch('meta-llama/llama-3.3-70b-instruct', 'Llama-3.3-70B')).toBe(false);
    });
    it('never flags router aliases or a missing served model', () => {
      expect(servedModelMismatch('openrouter/auto', 'anthropic/claude-sonnet-5')).toBe(false);
      expect(servedModelMismatch('kilo-auto/free', 'nvidia/nemotron')).toBe(false);
      expect(servedModelMismatch('gpt-4o', undefined)).toBe(false);
    });
  });

  describe('servedModelCheckApplies', () => {
    it('defaults to the swapping gateways and honors the env', () => {
      expect(servedModelCheckApplies('openrouter', {})).toBe(true);
      expect(servedModelCheckApplies('openai', {})).toBe(false);
      expect(servedModelCheckApplies('openai', { THINKER_SERVED_MODEL_CHECK: 'all' })).toBe(true);
      expect(servedModelCheckApplies('openrouter', { THINKER_SERVED_MODEL_CHECK: 'off' })).toBe(
        false,
      );
      expect(servedModelCheckApplies('groq', { THINKER_SERVED_MODEL_CHECK: 'groq, kilo' })).toBe(
        true,
      );
      expect(servedModelCheckApplies('openrouter', { THINKER_COMPLETION_REPAIR: 'false' })).toBe(
        false,
      );
    });
  });

  describe('inBandFailure', () => {
    it('spots gateway banners only in short answers', () => {
      expect(inBandFailure('### **Proxy error (HTTP 502)**')).not.toBeNull();
      expect(inBandFailure('Insufficient credits. Please top up your account.')).not.toBeNull();
      expect(inBandFailure('The capital is Canberra.')).toBeNull();
      expect(inBandFailure(`${'x'.repeat(700)} insufficient credits`)).toBeNull();
    });
  });

  describe('repairChatCompletionBody', () => {
    const run = (body: unknown, h: RepairHints | undefined = hints, provider = 'openrouter') =>
      repairChatCompletionBody(body, h, {
        requested: 'qwen/qwen3-coder',
        checkIdentity: provider === 'openrouter',
        env: {},
      });

    it('moves <think> and rescues a text tool call', () => {
      const body = {
        model: 'qwen/qwen3-coder',
        choices: [
          {
            index: 0,
            finish_reason: 'stop',
            message: {
              role: 'assistant',
              content:
                '<think>need weather</think><tool_call>{"name":"get_weather","arguments":"{\\"city\\":\\"Recife\\"}"}</tool_call>',
            },
          },
        ],
      };
      const result = run(body);
      expect(result.failure).toBeUndefined();
      expect(result.changed).toBe(true);
      const choice = body.choices[0] as unknown as Record<string, any>;
      expect(choice.finish_reason).toBe('tool_calls');
      expect(choice.message.reasoning_content).toBe('need weather');
      expect(choice.message.content).toBeNull();
      expect(choice.message.tool_calls[0].function).toEqual({
        name: 'get_weather',
        arguments: '{"city":"Recife"}',
      });
      expect(choice.message.tool_calls[0].id).toMatch(/^call_rescued_/);
    });

    it('repairs double-encoded arguments of real tool calls', () => {
      const body = {
        choices: [
          {
            message: {
              tool_calls: [
                {
                  id: 'c1',
                  type: 'function',
                  function: { name: 'get_weather', arguments: JSON.stringify('{"city":"A"}') },
                },
              ],
            },
          },
        ],
      };
      expect(run(body).changed).toBe(true);
      expect((body.choices[0]!.message.tool_calls[0]!.function as any).arguments).toBe(
        '{"city":"A"}',
      );
    });

    it('rejects another served model on checked providers only', () => {
      const body = { model: 'minimax-m2.5', choices: [{ message: { content: 'hi' } }] };
      expect(run(body).failure?.kind).toBe('served_model_mismatch');
      expect(run(body, hints, 'openai').failure).toBeUndefined();
    });

    it('rejects a gateway banner', () => {
      const body = {
        choices: [{ message: { content: 'Insufficient balance, please recharge your account' } }],
      };
      expect(run(body).failure?.kind).toBe('in_band_failure');
    });

    it('heals JSON, or fails over when there is none', () => {
      const json: RepairHints = { tools: new Map(), wantsJson: true };
      const ok = { choices: [{ finish_reason: 'stop', message: { content: 'Result: {"a":1}' } }] };
      expect(run(ok, json).changed).toBe(true);
      expect(ok.choices[0]!.message.content).toBe('{"a":1}');
      const none = {
        choices: [{ finish_reason: 'stop', message: { content: 'I cannot do that' } }],
      };
      expect(run(none, json).failure?.kind).toBe('json_missing');
      const cut = { choices: [{ finish_reason: 'length', message: { content: '{"a":' } }] };
      expect(run(cut, json).failure).toBeUndefined();
      expect(
        repairChatCompletionBody(none, json, {
          requested: 'x',
          checkIdentity: false,
          env: { THINKER_JSON_FAILOVER: 'false' },
        }).failure,
      ).toBeUndefined();
    });

    it('leaves a normal answer untouched', () => {
      const body = {
        model: 'qwen/qwen3-coder',
        choices: [{ message: { content: 'Hello there' } }],
      };
      expect(run(body)).toEqual({ changed: false, notes: [] });
    });
  });

  describe('linear-time adversarial inputs (ReDoS protection)', () => {
    it('handles unclosed code fences, unclosed XML/marker tags, and many braces in linear time', () => {
      const start = performance.now();

      // Formerly O(N^3) in stripFence
      const unclosedFence = '```' + ' '.repeat(50_000) + 'a';
      expect(healJson(unclosedFence)).toBeNull();
      expect(rescueToolCalls(unclosedFence, tools)).toBeNull();

      // Formerly O(N^2) in unclosed XML/Kimi/DeepSeek/invoke tags
      const unclosedParams = '<function=get_weather>' + '<parameter=city>x'.repeat(5_000);
      expect(rescueToolCalls(unclosedParams, tools)).toBeNull();

      const unclosedInvoke = '<function_calls>' + '<invoke name="get_weather">x'.repeat(5_000);
      expect(rescueToolCalls(unclosedInvoke, tools)).toBeNull();

      const unclosedKimi = '<|tool_call_begin|>get_weather<|tool_call_argument_begin|>x'.repeat(
        5_000,
      );
      expect(rescueToolCalls(unclosedKimi, tools)).toBeNull();

      const unclosedDeepSeek = '<｜tool▁call▁begin｜>function<｜tool▁sep｜>read_file\nx'.repeat(
        5_000,
      );
      expect(rescueToolCalls(unclosedDeepSeek, tools)).toBeNull();

      // Formerly O(N^2) in rescueFunctionEq (missing '>') and rescueDeepSeek (repeated begin)
      expect(rescueToolCalls('<function=a'.repeat(10_000), tools)).toBeNull();
      expect(
        rescueToolCalls('<｜tool▁call▁begin｜>'.repeat(10_000) + '<｜tool▁sep｜>', tools),
      ).toBeNull();

      // Formerly O(N^2) JSON.parse loop in healJson
      const manyBraces = '{' + '"a":1,'.repeat(5_000) + 'x' + '}'.repeat(2_000);
      expect(healJson(manyBraces)).toBeNull();

      expect(performance.now() - start).toBeLessThan(200);
    });

    it('recovers a valid tag or call after a malformed prefix', () => {
      expect(
        rescueToolCalls(
          '<function=get_weather><parameter=bad <parameter=city>Recife</parameter></function>',
          tools,
        )?.calls,
      ).toEqual([{ name: 'get_weather', arguments: '{"city":"Recife"}' }]);

      expect(
        rescueToolCalls(
          '<function_calls><invoke broken\n<invoke name="get_weather"><parameter foo <parameter name="city">Belém</parameter></invoke></function_calls>',
          tools,
        )?.calls,
      ).toEqual([{ name: 'get_weather', arguments: '{"city":"Belém"}' }]);

      expect(
        rescueToolCalls(
          '<|tool_call_begin|>broken<|tool_call_begin|>functions.get_weather:0<|tool_call_argument_begin|>{"city":"Natal"}<|tool_call_end|>',
          tools,
        )?.calls,
      ).toEqual([{ name: 'get_weather', arguments: '{"city":"Natal"}' }]);

      expect(
        rescueToolCalls(
          '<｜tool▁call▁begin｜>function<｜tool▁sep｜>\n<｜tool▁call▁begin｜>function<｜tool▁sep｜>read_file\n{"path":"x"}<｜tool▁call▁end｜>',
          tools,
        )?.calls,
      ).toEqual([{ name: 'read_file', arguments: '{"path":"x"}' }]);
    });
  });
});
