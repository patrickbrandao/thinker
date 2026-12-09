import { toChatCompletionsRequest } from '../responses-adapter';

describe('Responses tool output with media (#762)', () => {
  const img = 'data:image/png;base64,AAAA';
  const body = {
    model: 'm',
    input: [
      { type: 'function_call', call_id: 'c1', name: 'shot', arguments: '{}' },
      { type: 'function_call', call_id: 'c2', name: 'ls', arguments: '{}' },
      {
        type: 'function_call_output',
        call_id: 'c1',
        output: [
          { type: 'input_text', text: 'screenshot taken' },
          { type: 'input_image', image_url: img },
        ],
      },
      { type: 'function_call_output', call_id: 'c2', output: 'a.txt' },
      { type: 'message', role: 'user', content: 'what now?' },
    ],
  };

  it('keeps the image out of the tool text and sends it after the tool results', () => {
    const chat = toChatCompletionsRequest(body) as { messages: Array<Record<string, unknown>> };
    const roles = chat.messages.map((m) => m.role);
    expect(roles).toEqual(['assistant', 'tool', 'tool', 'user', 'user']);
    expect(chat.messages[1].content).toBe('screenshot taken\n[image attached below]');
    expect(String(chat.messages[1].content)).not.toContain('base64');
    expect(chat.messages[3].content).toEqual([{ type: 'image_url', image_url: { url: img } }]);
    expect(chat.messages[4].content).toBe('what now?');
  });

  it('flushes trailing media at the end of the input', () => {
    const chat = toChatCompletionsRequest({ ...body, input: body.input.slice(0, 4) }) as {
      messages: Array<Record<string, unknown>>;
    };
    expect(chat.messages.at(-1)).toEqual({
      role: 'user',
      content: [{ type: 'image_url', image_url: { url: img } }],
    });
  });
});
