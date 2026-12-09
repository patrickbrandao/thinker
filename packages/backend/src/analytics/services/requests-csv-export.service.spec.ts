import {
  CSV_EXPORT_PAGE_SIZE,
  RequestsCsvExportService,
  csvExportFilename,
  csvField,
  csvRecord,
} from './requests-csv-export.service';
import type { MessagesQueryService } from './messages-query.service';

async function collect(gen: AsyncGenerator<string>): Promise<string> {
  let out = '';
  for await (const chunk of gen) out += chunk;
  return out;
}

function row(id: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id,
    timestamp: new Date('2026-12-09T10:00:00.000Z'),
    agent_name: 'claude-code',
    model: 'gpt-5',
    provider: 'openai',
    status: 'ok',
    input_tokens: 10,
    output_tokens: 5,
    cache_read_tokens: 1,
    cache_creation_tokens: 0,
    cost: 0.0125,
    duration_ms: 900,
    ...extra,
  };
}

describe('csv escaping (RFC 4180)', () => {
  it('leaves plain values alone and blanks null/undefined', () => {
    expect(csvField('abc')).toBe('abc');
    expect(csvField(42)).toBe('42');
    expect(csvField(null)).toBe('');
    expect(csvField(undefined)).toBe('');
  });

  it('quotes commas, quotes and line breaks, doubling inner quotes', () => {
    expect(csvField('a,b')).toBe('"a,b"');
    expect(csvField('say "hi"')).toBe('"say ""hi"""');
    expect(csvField('line1\nline2')).toBe('"line1\nline2"');
    expect(csvField('cr\rhere')).toBe('"cr\rhere"');
  });

  it('ends each record with CRLF', () => {
    expect(csvRecord(['a', null, 'b,c'])).toBe('a,,"b,c"\r\n');
  });

  it('names the file by UTC date', () => {
    expect(csvExportFilename(new Date('2026-12-09T23:30:00Z'))).toBe(
      'thinker-requests-2026-12-09.csv',
    );
  });
});

describe('RequestsCsvExportService', () => {
  function make(pages: Array<{ items: Record<string, unknown>[]; next_cursor: string | null }>) {
    const getMessages = jest.fn();
    for (const page of pages) getMessages.mockResolvedValueOnce(page);
    const service = new RequestsCsvExportService({
      getMessages,
    } as unknown as MessagesQueryService);
    return { service, getMessages };
  }

  it('writes the header and one record per request, with ISO timestamps', async () => {
    const { service } = make([
      {
        items: [row('r1', { error_message: 'bad, "very"', provider_key_label: 'Work' })],
        next_cursor: null,
      },
    ]);
    const csv = await collect(service.lines({ tenantId: 't1' }));
    const [header, first, rest] = csv.split('\r\n');
    expect(header.split(',').slice(0, 4)).toEqual([
      'timestamp',
      'request_id',
      'harness',
      'virtual_model',
    ]);
    expect(first.startsWith('2026-12-09T10:00:00.000Z,r1,claude-code,,openai,Work,gpt-5,')).toBe(
      true,
    );
    expect(first).toContain(',200,10,5,1,0,0.0125,900,');
    expect(first).toContain('"bad, ""very"""');
    expect(rest).toBe('');
  });

  it('follows the keyset cursor and stops at max_rows', async () => {
    const { service, getMessages } = make([
      { items: [row('r1'), row('r2')], next_cursor: 'c1' },
      { items: [row('r3')], next_cursor: 'c2' },
    ]);
    const csv = await collect(service.lines({ tenantId: 't1', status: 'failed' }, 3));
    expect(csv.trim().split('\r\n')).toHaveLength(4);
    expect(getMessages).toHaveBeenCalledTimes(2);
    expect(getMessages.mock.calls[0][0]).toMatchObject({
      tenantId: 't1',
      status: 'failed',
      limit: 3,
      cursor: undefined,
      include_total: false,
      include_filter_options: false,
      export_fields: true,
    });
    expect(getMessages.mock.calls[1][0]).toMatchObject({ tenantId: 't1', limit: 1, cursor: 'c1' });
  });

  it('pages at most CSV_EXPORT_PAGE_SIZE rows at a time', async () => {
    const { service, getMessages } = make([{ items: [], next_cursor: null }]);
    await collect(service.lines({ tenantId: 't1' }));
    expect(getMessages.mock.calls[0][0].limit).toBe(CSV_EXPORT_PAGE_SIZE);
  });

  it('never queries without a tenant: header only', async () => {
    const { service, getMessages } = make([]);
    const csv = await collect(service.lines({ tenantId: null }));
    expect(csv.split('\r\n').filter(Boolean)).toHaveLength(1);
    expect(getMessages).not.toHaveBeenCalled();
  });

  it('passes the caller tenant on every page', async () => {
    const { service, getMessages } = make([
      { items: [row('r1')], next_cursor: 'c1' },
      { items: [row('r2')], next_cursor: null },
    ]);
    await collect(service.lines({ tenantId: 'tenant-a' }));
    for (const [params] of getMessages.mock.calls) expect(params.tenantId).toBe('tenant-a');
  });
});
