import { referencedFileIds } from './gateway-files.store';
import {
  asCompactionResponse,
  asSummaryRequest,
  expandSummaries,
  inputItems,
  type Json,
  replayItems,
  responseEvents,
  ResponsesStreamTap,
} from './responses-items';

const text = (value: string) => [{ type: 'input_text', text: value }];

describe('inputItems', () => {
  it('types a string and a bare message, and gives each item an id', () => {
    expect(inputItems('hi')).toEqual([
      { id: expect.stringMatching(/^msg_/), type: 'message', role: 'user', content: text('hi') },
    ]);
    expect(inputItems([{ role: 'assistant', content: 'yo' }])[0]).toMatchObject({
      type: 'message',
      content: [{ type: 'output_text', text: 'yo' }],
    });
    expect(inputItems([{ id: 'rs_1', type: 'reasoning' }])[0].id).toBe('rs_1');
  });
});

describe('replayItems', () => {
  it('keeps only what an upstream without storage can read', () => {
    const items: Json[] = [
      { id: 'msg_1', type: 'message', role: 'user', content: text('a'), status: 'completed' },
      { id: 'rs_1', type: 'reasoning', summary: [] },
      { id: 'rs_2', type: 'reasoning', summary: [], encrypted_content: 'x' },
      { id: 'fc_1', type: 'function_call', call_id: 'c', name: 'f', arguments: '{}' },
      { id: 'ig_1', type: 'image_generation_call', result: 'AA' },
    ];
    expect(replayItems(items)).toEqual([
      { type: 'message', role: 'user', content: text('a') },
      items[2],
      { type: 'function_call', call_id: 'c', name: 'f', arguments: '{}' },
      items[4],
    ]);
  });

  it('starts at the last compaction', () => {
    const items: Json[] = [
      { type: 'message', role: 'user', content: text('old') },
      { id: 'cmp_1', type: 'compaction', encrypted_content: 'x' },
      { type: 'message', role: 'user', content: text('new') },
    ];
    expect(replayItems(items)).toHaveLength(2);
  });
});

describe('compaction', () => {
  it('round-trips a summary written by any model', () => {
    const request = asSummaryRequest({
      model: 'm',
      text: { format: { type: 'json_object' } },
      input: [
        { type: 'message', role: 'user', content: text('a') },
        { type: 'compaction_trigger' },
      ],
    });
    expect(request.text).toBeUndefined();
    expect(request.tool_choice).toBe('none');
    expect(JSON.stringify(request.input)).not.toContain('compaction_trigger');

    const answer = asCompactionResponse({
      id: 'resp_1',
      output: [{ type: 'message', content: [{ type: 'output_text', text: 'Olá, resumo' }] }],
    });
    const [item] = answer.output as Json[];
    expect(item.type).toBe('compaction');
    expect(JSON.stringify(expandSummaries([item]))).toContain('Olá, resumo');
  });

  it('leaves a sealed summary of the provider alone', () => {
    const item = { id: 'cmp_1', type: 'compaction', encrypted_content: 'gAAAA' };
    expect(asCompactionResponse({ output: [{ type: 'reasoning' }, item] }).output).toEqual([item]);
    const input = [item];
    expect(expandSummaries(input)).toBe(input);
  });
});

describe('ResponsesStreamTap', () => {
  it('rewrites lifecycle events only, however the bytes are cut', () => {
    const response = { id: 'resp_1', object: 'response', status: 'completed', output: [] };
    const delta =
      'event: response.output_text.delta\ndata: {"type":"response.output_text.delta","delta":"\\"type\\":\\"response.completed\\""}\n\n';
    const stream =
      responseEvents(response)
        .map((event) => `event: ${String(event.type)}\ndata: ${JSON.stringify(event)}\n\n`)
        .join('') + delta;
    for (const size of [1, 7, 64, stream.length]) {
      const seen: string[] = [];
      const tap = new ResponsesStreamTap((value, type) => {
        seen.push(type);
        return { ...value, store: true };
      });
      let out = '';
      for (let i = 0; i < stream.length; i += size) out += tap.feed(stream.slice(i, i + size));
      out += tap.flush();
      expect(seen).toEqual(['response.created', 'response.in_progress', 'response.completed']);
      expect(out.match(/"store":true/g)).toHaveLength(3);
      expect(out.endsWith(delta)).toBe(true);
    }
  });
});

describe('referencedFileIds', () => {
  it('finds file ids in the three protocols', () => {
    expect(
      referencedFileIds({
        messages: [
          { role: 'user', content: [{ type: 'file', file: { file_id: 'file-1' } }] },
          {
            role: 'user',
            content: [{ type: 'document', source: { type: 'file', file_id: 'file_2' } }],
          },
        ],
        input: [
          { role: 'user', content: [{ type: 'input_file', file_id: 'file-3' }] },
          { type: 'function_call_output', output: [{ type: 'input_image', file_id: 'file-4' }] },
        ],
      }),
    ).toEqual(['file-1', 'file_2', 'file-3', 'file-4']);
    expect(referencedFileIds({ messages: 'x' })).toEqual([]);
  });
});
