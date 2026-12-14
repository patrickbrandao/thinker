import { toAnthropicRequest } from '../anthropic-adapter';
import { messagesToChatCompletionsRequest } from '../anthropic-messages-adapter';
import { TOOL_ERROR_MARKER } from '../tool-error-marker';

describe('tool_result is_error across translation (#752)', () => {
  const anthropicBody = {
    model: 'm',
    max_tokens: 10,
    messages: [
      {
        role: 'assistant',
        content: [{ type: 'tool_use', id: 'toolu_1', name: 'run', input: {} }],
      },
      {
        role: 'user',
        content: [{ type: 'tool_result', tool_use_id: 'toolu_1', is_error: true, content: 'boom' }],
      },
    ],
  };

  it('marks a failed tool result going to chat completions', () => {
    const chat = messagesToChatCompletionsRequest(anthropicBody) as {
      messages: Array<Record<string, unknown>>;
    };
    const tool = chat.messages.find((m) => m.role === 'tool');
    expect(tool?.content).toBe(`${TOOL_ERROR_MARKER}boom`);
  });

  it('leaves a successful tool result unmarked', () => {
    const ok = JSON.parse(JSON.stringify(anthropicBody));
    delete ok.messages[1].content[0].is_error;
    const chat = messagesToChatCompletionsRequest(ok) as {
      messages: Array<Record<string, unknown>>;
    };
    expect(String(chat.messages.find((m) => m.role === 'tool')?.content)).not.toContain(
      TOOL_ERROR_MARKER,
    );
  });

  it('restores is_error going back to Anthropic', () => {
    const chat = messagesToChatCompletionsRequest(anthropicBody);
    const back = toAnthropicRequest(chat, 'm') as {
      messages: Array<{ content: Array<Record<string, unknown>> }>;
    };
    const result = back.messages.flatMap((m) => m.content).find((b) => b.type === 'tool_result');
    expect(result).toMatchObject({ tool_use_id: 'toolu_1', is_error: true, content: 'boom' });
  });
});
