import { ExtractionError, extractionFromChat, extractionToChat } from './extraction';

const STATE = 'Invoice #4471 from Acme Tools. Total $174.00, due in 30 days.';
const body = {
  model: 'auto',
  state: STATE,
  fields: {
    vendor: { type: 'text', instructions: 'Who sent the invoice?' },
    total: { type: 'number', unit: 'USD', decimals: 1 },
    items: { type: 'list', items: 'text' },
    due: { type: 'date' },
  },
};
const answer = (content: string, finish = 'stop') => ({
  model: 'm',
  choices: [{ message: { content }, finish_reason: finish }],
  usage: { prompt_tokens: 10, completion_tokens: 5 },
});

describe('extraction', () => {
  it('asks for every field, typed and nullable', () => {
    const chat = extractionToChat(body);
    const schema = (chat.response_format as { json_schema: { schema: Record<string, any> } })
      .json_schema.schema;
    expect(schema.required).toEqual(['vendor', 'total', 'items', 'due']);
    expect(schema.properties.vendor.type).toEqual(['string', 'null']);
    expect(schema.properties.total.description).toContain('in USD');
    expect(schema.properties.items).toMatchObject({
      type: ['array', 'null'],
      items: { type: 'string' },
    });
  });

  it('sends images as parts', () => {
    const chat = extractionToChat({
      ...body,
      state: '',
      images: [{ content_type: 'image/png', base64: 'AAAA' }],
    });
    expect((chat.messages as { content: unknown }[])[1].content).toEqual([
      { type: 'image_url', image_url: { url: 'data:image/png;base64,AAAA' } },
    ]);
  });

  it.each([
    [{ ...body, fields: {} }],
    [{ ...body, state: ' ' }],
    [{ ...body, model: undefined }],
    [{ ...body, fields: { 'a b': { type: 'text' } } }],
    [{ ...body, fields: { a: { type: 'list' } } }],
    [{ ...body, fields: { a: { type: 'forecast' } } }],
    [{ ...body, fields: { a: { type: 'constructor' } } }],
    [{ ...body, images: ['https://example.com/a.png'] }],
  ])('refuses an invalid request', (invalid) => {
    expect(() => extractionToChat(invalid)).toThrow(ExtractionError);
  });

  it('returns typed answers with spans only where the text really is', () => {
    const out = extractionFromChat(
      body,
      answer('```json\n{"vendor":"Acme Tools","total":174.04,"items":["Nope"],"due":null}\n```'),
    );
    expect(out).toEqual({
      model: 'm',
      answers: {
        vendor: { type: 'text', value: 'Acme Tools', span: [19, 29] },
        total: { type: 'number', value: 174 },
        items: { type: 'list', value: ['Nope'] },
        due: { type: 'date', value: null },
      },
      truncated: false,
      usage: { input_tokens: 10, output_tokens: 5 },
    });
  });

  it('is null when the model did not answer JSON', () => {
    expect(extractionFromChat(body, answer('sorry'))).toBeNull();
  });
});
