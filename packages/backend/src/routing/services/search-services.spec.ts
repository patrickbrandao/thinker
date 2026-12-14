import type { ServiceTarget } from './service-types';
import {
  parseSearchRequest,
  parseWebFetchRequest,
  searchService,
  webFetchService,
} from './search-services';

const tavily = (model: string) =>
  ({
    provider: 'tavily',
    endpointKey: 'tavily',
    model,
    base: 'https://api.tavily.com',
    custom: null,
  }) as ServiceTarget;
const searxng = {
  provider: 'custom:1',
  endpointKey: 'custom:1',
  model: 'searxng',
  base: 'http://search.lan:8080',
  custom: { local_type: 'searxng' },
} as unknown as ServiceTarget;

const parsed = <R>(result: { ok: true; request: R } | { ok: false; message: string }): R => {
  if (!result.ok) throw new Error(result.message);
  return result.request;
};
const search = (body: object) => parsed(parseSearchRequest({ query: 'llm gateway', ...body }));
const body = (target: ServiceTarget, request: object) =>
  JSON.parse(String(searchService.upstream(target, search(request))!.body));
const readSearch = (json: unknown, request: object, dialect: string) =>
  searchService.read!(json, { request: search(request), upstream: { dialect } } as never);

describe('parseSearchRequest', () => {
  it.each([
    [{}, '`query` is required'],
    [{ query: ['a', 'b'] }, 'one query'],
    [{ query: 'a', max_results: 21 }, 'max_results'],
    [{ query: 'a', max_tokens_per_page: 0 }, 'max_tokens_per_page'],
    [{ query: 'a', search_recency_filter: 'decade' }, 'search_recency_filter'],
    [{ query: 'a', topic: 'sports' }, 'topic'],
    [{ query: 'a', search_after_date_filter: '2026' }, 'search_after_date_filter'],
    [{ query: 'a', country: 'Brazil' }, 'country'],
    [{ query: 'a', search_language_filter: ['portuguese'] }, 'search_language_filter'],
  ])('refuses %j', (raw, message) => {
    expect(parseSearchRequest(raw)).toEqual({
      ok: false,
      message: expect.stringContaining(message),
    });
  });

  it('takes a one-entry query array and no model', () => {
    expect(search({ query: ['x'] })).toMatchObject({ query: 'x', model: '', maxResults: 10 });
  });
});

describe('searchService on Tavily', () => {
  it('maps every filter', () => {
    expect(
      body(tavily('search-advanced'), {
        max_results: 5,
        search_domain_filter: ['https://docs.x.com/a', '-y.com'],
        search_recency_filter: 'hour',
        search_after_date_filter: '3/1/2026',
        search_before_date_filter: '2026-04-30',
        country: 'br',
        search_language_filter: ['pt'],
      }),
    ).toEqual({
      query: 'llm gateway',
      search_depth: 'advanced',
      max_results: 5,
      include_published_date: true,
      include_usage: true,
      time_range: 'day',
      start_date: '2026-03-01',
      end_date: '2026-04-30',
      include_domains: ['docs.x.com'],
      exclude_domains: ['y.com'],
      country: 'brazil',
      language: 'pt',
      filter_by_language: true,
    });
  });

  it('sends a country only where Tavily takes it', () => {
    const country = (code: string, topic?: string) =>
      body(tavily('search'), { country: code, topic }).country;
    expect(country('TR')).toBe('turkey');
    expect(country('US')).toBe('united states');
    expect(country('HK')).toBeUndefined();
    expect(country('US', 'news')).toBeUndefined();
  });

  it('refuses a model that is not a search', () => {
    expect(searchService.upstream(tavily('extract'), search({}))).toBeNull();
  });

  it('reads results and bills the reported credits', () => {
    const outcome = readSearch(
      {
        results: [
          { title: 'T', url: 'https://a.com', content: 'abcdefgh', published_date: '2026-03-02' },
          { title: 'U', url: 'https://b.com', content: 'x' },
        ],
        usage: { credits: 2 },
        request_id: 'r1',
      },
      { max_tokens_per_page: 1 },
      'tavily',
    );
    expect(outcome.clientBody).toEqual({
      object: 'search',
      id: 'r1',
      results: [
        {
          title: 'T',
          url: 'https://a.com',
          snippet: 'abcd',
          date: '2026-03-02',
          last_updated: null,
        },
        { title: 'U', url: 'https://b.com', snippet: 'x', date: null, last_updated: null },
      ],
    });
    expect(searchService.cost!({ target: tavily('search'), outcome } as never)).toBe(0.016);
  });
});

describe('searchService on SearXNG', () => {
  const form = (request: object) => {
    const call = searchService.upstream(searxng, search(request))!;
    expect(call.url).toBe('http://search.lan:8080/search');
    return Object.fromEntries(new URLSearchParams(String(call.body)));
  };

  it('puts the domains in the query', () => {
    expect(
      form({
        search_domain_filter: ['a.com', 'b.com', '-c.com'],
        search_recency_filter: 'week',
        search_language_filter: ['pt'],
        country: 'BR',
        topic: 'news',
      }),
    ).toEqual({
      q: 'llm gateway (site:a.com OR site:b.com) -site:c.com',
      format: 'json',
      time_range: 'week',
      language: 'pt-BR',
      categories: 'news',
    });
  });

  it('enforces domains, dates and the count on the answer', () => {
    const results = [
      {
        title: '1',
        url: 'https://docs.a.com/x',
        content: 'c',
        publishedDate: '2026-05-02T10:00:00',
      },
      { title: '2', url: 'https://nota.com/x', content: 'c', publishedDate: '2026-05-02T10:00:00' },
      { title: '3', url: 'https://a.com/old', content: 'c', publishedDate: '2025-01-01T10:00:00' },
      { title: '4', url: 'https://a.com/undated', content: 'c', publishedDate: null },
      { title: '5', url: 'https://a.com/y', content: 'c', publishedDate: '2026-05-03T10:00:00' },
    ];
    const titles = (request: object) =>
      (
        readSearch({ results }, request, 'searxng').clientBody as { results: { title: string }[] }
      ).results.map((r) => r.title);
    expect(
      titles({ search_domain_filter: ['a.com'], search_after_date_filter: '2026-01-01' }),
    ).toEqual(['1', '5']);
    expect(titles({ search_domain_filter: ['-a.com'] })).toEqual(['2']);
    expect(titles({ max_results: 2 })).toEqual(['1', '2']);
  });

  it('fails over when no engine answered, and only then', () => {
    expect(
      readSearch({ results: [], unresponsive_engines: [['brave', 'timeout']] }, {}, 'searxng'),
    ).toEqual({ failure: { status: 502, message: expect.stringContaining('brave (timeout)') } });
    expect(
      readSearch({ results: [], unresponsive_engines: [] }, {}, 'searxng').failure,
    ).toBeUndefined();
  });
});

describe('webFetchService', () => {
  const request = (raw: object) => parsed(parseWebFetchRequest(raw));
  const read = (json: unknown, raw: object) =>
    webFetchService.read!(json, { request: request(raw) } as never);

  it.each([
    [{}, '`url`'],
    [{ url: 'file:///etc/passwd' }, 'http://'],
    [{ urls: Array(21).fill('https://a.com') }, 'at most 20'],
    [{ url: 'https://a.com', format: 'pdf' }, '`format`'],
  ])('refuses %j', (raw, message) => {
    expect(parseWebFetchRequest(raw)).toEqual({
      ok: false,
      message: expect.stringContaining(message),
    });
  });

  it('asks Tavily for the pages', () => {
    const call = webFetchService.upstream(
      tavily('extract-advanced'),
      request({ url: 'https://a.com', query: 'price' }),
    )!;
    expect(call.url).toBe('https://api.tavily.com/extract');
    expect(JSON.parse(String(call.body))).toMatchObject({
      urls: ['https://a.com'],
      extract_depth: 'advanced',
      format: 'markdown',
      query: 'price',
    });
    expect(webFetchService.upstream(searxng, request({ url: 'https://a.com' }))).toBeNull();
  });

  it('repeats a single page at the top and keeps the failed ones', () => {
    const page = { url: 'https://a.com', raw_content: '# A' };
    expect(
      read({ results: [page], usage: { credits: 1 } }, { url: 'https://a.com' }),
    ).toMatchObject({
      units: 1,
      clientBody: { object: 'web_fetch', url: 'https://a.com', content: '# A' },
    });
    const many = read(
      { results: [page], failed_results: [{ url: 'https://b.com', error: 'timeout' }] },
      { urls: ['https://a.com', 'https://b.com'] },
    ).clientBody as Record<string, unknown>;
    expect(many.url).toBeUndefined();
    expect(many.failed_results).toEqual([{ url: 'https://b.com', error: 'timeout' }]);
  });

  it('is an error when no page was read', () => {
    expect(
      read(
        { results: [], failed_results: [{ url: 'x', error: 'blocked' }] },
        { url: 'https://x.y' },
      ),
    ).toEqual({ failure: { status: 502, message: 'No page could be read: blocked' } });
  });
});
