import {
  createSseFrameParser,
  createSsePayloadParser,
  extractSseDataPayloads,
  parseSseFrames,
  parseTransformerPayload,
} from '../sse-parser';
import { createAnthropicStreamTransformer } from '../anthropic-adapter';
import { collectChatGptSseResponse, transformResponsesStreamChunk } from '../chatgpt-adapter';
import {
  collectResponsesSseResponse,
  createResponsesStreamTransformer,
} from '../responses-adapter';
import { createMessagesStreamTransformer } from '../anthropic-messages-adapter';
import { transformGoogleStreamChunk } from '../google-adapter';
import { createReasoningContentStreamTransformer } from '../provider-client-converters';

describe('structured SSE parser and adapter compatibility (134)', () => {
  it('parses CRLF frames with id:, optional space after colon, and multiline data:', () => {
    const raw =
      'event:response.output_text.delta\r\n' +
      'id: evt-1\r\n' +
      'data: {"type":"response.output_text.delta",\r\n' +
      'data: "delta":"hello"}\r\n\r\n' +
      'data: [DONE]\r\n\r\n';

    const frames = parseSseFrames(raw);
    expect(frames).toEqual([
      {
        event: 'response.output_text.delta',
        id: 'evt-1',
        data: '{"type":"response.output_text.delta",\n"delta":"hello"}',
      },
    ]);

    const streaming = createSseFrameParser();
    expect([
      ...streaming.feed(raw.slice(0, 20)),
      ...streaming.feed(raw.slice(20)),
      ...streaming.flush(),
    ]).toEqual(frames);
  });

  it('extractSseDataPayloads strips event: and id: lines and preserves multiline JSON', () => {
    const payload = 'event: message\r\nid: 42\r\n{"choices":[{"delta":{"content":"hi"}}]}';
    expect(extractSseDataPayloads(payload)).toEqual(['{"choices":[{"delta":{"content":"hi"}}]}']);
    expect(parseTransformerPayload(payload)).toEqual({
      event: 'message',
      id: '42',
      data: '{"choices":[{"delta":{"content":"hi"}}]}',
    });
  });

  it('handles id:, CRLF, and multiline data in Anthropic, ChatGPT, Google, Responses, Messages, and reasoning adapters', () => {
    const parser = createSsePayloadParser();

    // 1. Anthropic stream transformer with id: + CRLF + multiline data
    const anthropicSse =
      'event: content_block_delta\r\n' +
      'id: a-1\r\n' +
      'data: {"type":"content_block_delta",\r\n' +
      'data: "index":0,"delta":{"type":"text_delta","text":"Anthropic OK"}}\r\n\r\n';
    const anthropicPayloads = [...parser.feed(anthropicSse), ...parser.flush()];
    const anthropicTx = createAnthropicStreamTransformer('claude-sonnet-4-5');
    const anthropicOut = anthropicPayloads.map((p) => anthropicTx(p)).filter(Boolean);
    expect(anthropicOut.join('')).toContain('Anthropic OK');

    // 2. ChatGPT Responses stream chunk with id: + CRLF + missing event: (fallback to data.type)
    const chatgptChunk = 'id: c-1\r\n{"type":"response.output_text.delta","delta":"Codex OK"}';
    expect(transformResponsesStreamChunk(chatgptChunk, 'gpt-5')).toContain('Codex OK');

    // 3. ChatGPT non-stream SSE collector with CRLF, id:, and no event: header (Bedrock style)
    const chatgptCollected = collectChatGptSseResponse(
      'id: 1\r\ndata: {"type":"response.output_text.delta","delta":"Hello "}\r\n\r\n' +
        'id: 2\r\ndata:{"type":"response.output_text.delta",\r\ndata:"delta":"World"}\r\n\r\n' +
        'data: {"type":"response.completed","response":{"id":"resp-1","status":"completed","output":[]}}\r\n\r\n',
      'gpt-5',
    );
    expect(
      (chatgptCollected.choices as Array<{ message: { content: string } }>)[0]?.message.content,
    ).toBe('Hello World');

    // 4. OpenAI Responses non-stream SSE collector with CRLF, id:, and missing event:
    const responsesCollected = collectResponsesSseResponse(
      'id: r1\r\ndata: {"type":"response.output_text.delta","delta":"Resp "}\r\n\r\n' +
        'event:response.output_text.delta\r\nid: r2\r\ndata:{"delta":"OK"}\r\n\r\n' +
        'data: {"type":"response.completed","response":{"id":"resp-2","status":"completed","output":[]}}\r\n\r\n',
    );
    expect(JSON.stringify(responsesCollected)).toContain('Resp OK');

    // 5. Responses stream transformer + Messages stream transformer with id: prefix
    const respTx = createResponsesStreamTransformer('gpt-5');
    const msgTx = createMessagesStreamTransformer('claude-sonnet-4-5');
    const chatDeltaWithId =
      'event: message\nid: m-9\n{"id":"c1","choices":[{"index":0,"delta":{"content":"Hi"}}]}';
    expect(respTx.transform(chatDeltaWithId)).toContain('Hi');
    expect(msgTx.transform(chatDeltaWithId)).toContain('Hi');

    // 6. Google stream transformer with id: + CRLF
    const googleWithId =
      'event: message\r\nid: g-1\r\n{"candidates":[{"content":{"parts":[{"text":"Gemini OK"}]}}]}';
    expect(transformGoogleStreamChunk(googleWithId, 'gemini-2.5-pro').chunk).toContain('Gemini OK');

    // 7. Reasoning stream transformer does not double-wrap event:/id: lines
    const reasoningTx = createReasoningContentStreamTransformer();
    const reasoningOut = reasoningTx(chatDeltaWithId);
    expect(reasoningOut).toBe(
      'data: {"id":"c1","choices":[{"index":0,"delta":{"content":"Hi"}}]}\n\n',
    );
    expect(reasoningOut).not.toContain('data: event:');
  });
});
