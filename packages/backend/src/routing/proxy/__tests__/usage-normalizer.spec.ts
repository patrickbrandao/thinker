import { readCacheTokens, readUsageTotals } from '../usage-normalizer';
import { parseUsageObject } from '../stream-writer';
import { chatCompletionsResponseToMessages as toAnthropicResponse } from '../anthropic-messages-adapter';
import { fromChatCompletionResponse as toResponsesResponse } from '../responses-adapter';

describe('usage-normalizer', () => {
  it('normalizes Anthropic native usage including 5m and 1h ephemeral cache creation', () => {
    const usage = {
      input_tokens: 200,
      output_tokens: 50,
      cache_read_input_tokens: 1000,
      cache_creation_input_tokens: 500,
      cache_creation: {
        ephemeral_5m_input_tokens: 200,
        ephemeral_1h_input_tokens: 300,
      },
    };
    expect(readCacheTokens(usage)).toEqual({
      cacheRead: 1000,
      cacheCreation: 500,
      cacheCreation1h: 300,
    });
    expect(readUsageTotals(usage)).toEqual({
      shape: 'anthropic',
      promptTokens: 1700,
      completionTokens: 50,
      totalTokens: 1750,
      cacheRead: 1000,
      cacheCreation: 500,
      cacheCreation1h: 300,
      reasoningTokens: 0,
    });
  });

  it('normalizes OpenAI Chat Completions and Responses API usage shapes', () => {
    const chat = {
      prompt_tokens: 500,
      completion_tokens: 80,
      prompt_tokens_details: { cached_tokens: 300 },
      completion_tokens_details: { reasoning_tokens: 20 },
    };
    expect(readUsageTotals(chat)).toEqual({
      shape: 'chat',
      promptTokens: 500,
      completionTokens: 80,
      totalTokens: 580,
      cacheRead: 300,
      cacheCreation: undefined,
      cacheCreation1h: 0,
      reasoningTokens: 20,
    });

    const responses = {
      input_tokens: 500,
      output_tokens: 80,
      input_tokens_details: { cached_tokens: 300, cache_write_tokens: 100 },
      output_tokens_details: { reasoning_tokens: 15 },
    };
    expect(readUsageTotals(responses)).toEqual({
      shape: 'responses',
      promptTokens: 500,
      completionTokens: 80,
      totalTokens: 580,
      cacheRead: 300,
      cacheCreation: 100,
      cacheCreation1h: 0,
      reasoningTokens: 15,
    });
  });

  it('preserves Requesty caching_tokens through both Anthropic Messages and OpenAI Responses converters', () => {
    const chatResp = {
      id: 'chatcmpl-req',
      model: 'claude-sonnet-4-5',
      choices: [{ index: 0, message: { role: 'assistant', content: 'ok' }, finish_reason: 'stop' }],
      usage: {
        prompt_tokens: 1500,
        completion_tokens: 40,
        prompt_tokens_details: { cached_tokens: 800, caching_tokens: 300 },
      },
    };

    const anthropic = toAnthropicResponse(chatResp, 'claude-sonnet-4-5');
    expect(anthropic.usage).toEqual({
      input_tokens: 400,
      output_tokens: 40,
      cache_creation_input_tokens: 300,
      cache_read_input_tokens: 800,
    });
    expect(parseUsageObject(anthropic.usage)).toEqual({
      prompt_tokens: 1500,
      completion_tokens: 40,
      cache_read_tokens: 800,
      cache_creation_tokens: 300,
    });

    const responses = toResponsesResponse(chatResp, 'claude-sonnet-4-5');
    expect(responses.usage).toEqual({
      input_tokens: 1500,
      input_tokens_details: { cached_tokens: 800, cache_write_tokens: 300 },
      output_tokens: 40,
      output_tokens_details: { reasoning_tokens: 0 },
      total_tokens: 1540,
    });
    expect(parseUsageObject(responses.usage)).toEqual({
      prompt_tokens: 1500,
      completion_tokens: 40,
      cache_read_tokens: 800,
      cache_creation_tokens: 300,
    });
  });

  it('preserves cache_creation_1h_tokens across Anthropic Messages and Responses round-trips', () => {
    const chatResp = {
      id: 'chatcmpl-1h',
      model: 'claude-sonnet-4-5',
      choices: [{ index: 0, message: { role: 'assistant', content: 'ok' }, finish_reason: 'stop' }],
      usage: {
        prompt_tokens: 1200,
        completion_tokens: 25,
        cache_read_tokens: 200,
        cache_creation_tokens: 600,
        cache_creation_1h_tokens: 400,
      },
    };

    const anthropic = toAnthropicResponse(chatResp, 'claude-sonnet-4-5');
    expect(anthropic.usage).toEqual({
      input_tokens: 400,
      output_tokens: 25,
      cache_creation_input_tokens: 600,
      cache_read_input_tokens: 200,
      cache_creation: {
        ephemeral_5m_input_tokens: 200,
        ephemeral_1h_input_tokens: 400,
      },
    });
    expect(parseUsageObject(anthropic.usage)).toEqual({
      prompt_tokens: 1200,
      completion_tokens: 25,
      cache_read_tokens: 200,
      cache_creation_tokens: 600,
      cache_creation_1h_tokens: 400,
    });

    const responses = toResponsesResponse(chatResp, 'claude-sonnet-4-5');
    expect(parseUsageObject(responses.usage)).toEqual({
      prompt_tokens: 1200,
      completion_tokens: 25,
      cache_read_tokens: 200,
      cache_creation_tokens: 600,
      cache_creation_1h_tokens: 400,
    });
  });

  it('normalizes OpenRouter prompt_tokens_details cache_write_tokens and DeepSeek prompt_cache_hit_tokens', () => {
    const openrouter = {
      prompt_tokens: 900,
      completion_tokens: 30,
      prompt_tokens_details: { cached_tokens: 500, cache_write_tokens: 150 },
    };
    expect(parseUsageObject(openrouter)).toEqual({
      prompt_tokens: 900,
      completion_tokens: 30,
      cache_read_tokens: 500,
      cache_creation_tokens: 150,
    });

    const deepseek = {
      prompt_tokens: 700,
      completion_tokens: 10,
      prompt_cache_hit_tokens: 400,
    };
    expect(parseUsageObject(deepseek)).toEqual({
      prompt_tokens: 700,
      completion_tokens: 10,
      cache_read_tokens: 400,
      cache_creation_tokens: undefined,
    });
  });
});
