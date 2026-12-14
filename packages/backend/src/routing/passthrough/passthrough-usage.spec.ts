import { modelFromPath, PassthroughUsageReader } from './passthrough-usage';

const read = (json: unknown) => {
  const reader = new PassthroughUsageReader();
  reader.read(json);
  return reader;
};

describe('modelFromPath', () => {
  it('reads the model native APIs put in the path', () => {
    expect(modelFromPath('/v1beta/models/gemini-3-flash:streamGenerateContent')).toBe(
      'gemini-3-flash',
    );
    expect(modelFromPath('/model/anthropic.claude-sonnet-4-6-v1:0/converse-stream')).toBe(
      'anthropic.claude-sonnet-4-6-v1:0',
    );
    expect(modelFromPath('/openai/deployments/dep/chat/completions')).toBe('dep');
    expect(modelFromPath('/v1/chat/completions')).toBeNull();
    expect(modelFromPath('/v1/models/gpt-5')).toBeNull();
  });
});

describe('PassthroughUsageReader', () => {
  it('reads OpenAI, Gemini, Converse, Cohere and Ollama answers', () => {
    expect(
      read({
        id: 'c',
        model: 'gpt-5-mini',
        usage: {
          prompt_tokens: 10,
          completion_tokens: 5,
          prompt_tokens_details: { cached_tokens: 4 },
        },
      }).result(),
    ).toMatchObject({ prompt_tokens: 10, completion_tokens: 5, cache_read_tokens: 4 });

    const gemini = read({
      modelVersion: 'gemini-3-flash',
      usageMetadata: {
        promptTokenCount: 10,
        cachedContentTokenCount: 6,
        candidatesTokenCount: 3,
        thoughtsTokenCount: 7,
      },
    });
    expect(gemini.model).toBe('gemini-3-flash');
    expect(gemini.result()).toEqual({
      prompt_tokens: 10,
      completion_tokens: 10,
      cache_read_tokens: 6,
    });

    expect(
      read({ usage: { inputTokens: 5, outputTokens: 2, cacheReadInputTokens: 20 } }).result(),
    ).toMatchObject({ prompt_tokens: 25, completion_tokens: 2, cache_read_tokens: 20 });
    expect(
      read({ meta: { billed_units: { input_tokens: 8, output_tokens: 1 } } }).result(),
    ).toEqual({ prompt_tokens: 8, completion_tokens: 1 });
    expect(read({ model: 'l', prompt_eval_count: 4, eval_count: 9 }).result()).toEqual({
      prompt_tokens: 4,
      completion_tokens: 9,
    });
    expect(read({ object: 'list', data: [] }).result()).toBeNull();
  });

  it('joins the usage Anthropic spreads over its events, across chunk borders', () => {
    const sse = [
      'event: message_start',
      'data: {"type":"message_start","message":{"id":"m","model":"claude-x","usage":{"input_tokens":3,"cache_read_input_tokens":100,"cache_creation_input_tokens":0,"output_tokens":1}}}',
      '',
      'event: message_delta',
      'data: {"type":"message_delta","usage":{"output_tokens":42}}',
      '',
      '',
    ].join('\n');
    const reader = new PassthroughUsageReader();
    for (let i = 0; i < sse.length; i += 7) reader.push(sse.slice(i, i + 7));
    reader.end();
    expect(reader.model).toBe('claude-x');
    expect(reader.id).toBe('m');
    expect(reader.result()).toMatchObject({
      prompt_tokens: 103,
      completion_tokens: 42,
      cache_read_tokens: 100,
    });
  });

  it('reads the Responses API final event and Gemini array streams', () => {
    const reader = new PassthroughUsageReader();
    reader.push(
      'data: {"type":"response.completed","response":{"id":"r","model":"gpt-5","usage":{"input_tokens":9,"output_tokens":2,"input_tokens_details":{"cached_tokens":1}}}}\n\n',
    );
    expect(reader.result()).toMatchObject({ prompt_tokens: 9, completion_tokens: 2 });
    expect(
      read([
        { usageMetadata: { promptTokenCount: 4, candidatesTokenCount: 1 } },
        { usageMetadata: { promptTokenCount: 4, candidatesTokenCount: 6 } },
      ]).result(),
    ).toMatchObject({ prompt_tokens: 4, completion_tokens: 6 });
  });
});
