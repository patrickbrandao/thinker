import {
  builtInRerankDialect,
  normalizeRerankResponse,
  parseRerankRequest,
  rerankClientBody,
  rerankUpstreamBody,
  rerankUrl,
} from './rerank-wire';
import { computeRerankCost } from './rerank-cost';

describe('parseRerankRequest', () => {
  it('accepts strings and {text} objects and flattens them to strings', () => {
    const parsed = parseRerankRequest({
      model: ' m ',
      query: 'q',
      documents: ['a', { text: 'b' }],
      top_n: 1,
      return_documents: true,
    });
    expect(parsed).toEqual({
      ok: true,
      request: { model: 'm', query: 'q', documents: ['a', 'b'], topN: 1, returnDocuments: true },
    });
  });

  it.each([
    [{ query: 'q', documents: ['a'] }, '`model`'],
    [{ model: 'm', query: '', documents: ['a'] }, '`query`'],
    [{ model: 'm', query: 'q', documents: [] }, '`documents`'],
    [{ model: 'm', query: 'q', documents: [{ image: 'x' }] }, '`documents[0]`'],
    [{ model: 'm', query: 'q', documents: ['a'], top_n: 1.5 }, '`top_n`'],
    [{ model: 'm', query: 'q', documents: ['a'], return_documents: 'yes' }, '`return_documents`'],
  ])('rejects %j', (body, field) => {
    const parsed = parseRerankRequest(body);
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(parsed.message).toContain(field);
  });
});

describe('builtInRerankDialect', () => {
  it('maps the providers whose dossiers document rerank', () => {
    expect(builtInRerankDialect('openrouter', 'api_key')).toBe('openrouter');
    expect(builtInRerankDialect('edenai', 'api_key')).toBe('edenai');
    expect(builtInRerankDialect('qwen', 'api_key')).toBe('qwen');
    expect(builtInRerankDialect('llamacpp', 'local')).toBe('llamacpp');
  });

  it('has no route for Atlas Cloud, chat-only providers or the Qwen subscription', () => {
    expect(builtInRerankDialect('atlascloud', 'api_key')).toBeNull();
    expect(builtInRerankDialect('openai', 'api_key')).toBeNull();
    expect(builtInRerankDialect('qwen', 'subscription')).toBeNull();
  });
});

describe('rerankUrl', () => {
  it('builds each provider path from its inference base', () => {
    expect(rerankUrl('openrouter', 'https://openrouter.ai')).toBe(
      'https://openrouter.ai/api/v1/rerank',
    );
    expect(rerankUrl('openrouter', 'https://proxy.example/api/v1/')).toBe(
      'https://proxy.example/api/v1/rerank',
    );
    expect(rerankUrl('edenai', 'https://api.edenai.run/v3')).toBe(
      'https://api.edenai.run/v3/rerank',
    );
    expect(rerankUrl('qwen', 'https://dashscope-intl.aliyuncs.com/compatible-mode')).toBe(
      'https://dashscope-intl.aliyuncs.com/compatible-api/v1/reranks',
    );
    expect(rerankUrl('llamacpp', 'http://host:9931')).toBe('http://host:9931/v1/rerank');
    expect(rerankUrl('cohere', 'http://host:8080/v1/')).toBe('http://host:8080/v1/rerank');
  });
});

describe('rerankUpstreamBody', () => {
  const request = { model: 'x', query: 'q', documents: ['a'], topN: 2, returnDocuments: true };
  it('sends return_documents only where the provider accepts it', () => {
    expect(rerankUpstreamBody('qwen', request, 'qwen3-rerank')).toEqual({
      model: 'qwen3-rerank',
      query: 'q',
      documents: ['a'],
      top_n: 2,
      return_documents: true,
    });
    expect(rerankUpstreamBody('openrouter', request, 'm')).not.toHaveProperty('return_documents');
    expect(rerankUpstreamBody('llamacpp', request, 'm')).not.toHaveProperty('return_documents');
  });
});

describe('normalizeRerankResponse', () => {
  it('reads OpenRouter results, usage and cost', () => {
    const n = normalizeRerankResponse({
      id: 'gen-1',
      model: 'cohere/rerank-v3.5',
      provider: 'Cohere',
      results: [{ index: 1, relevance_score: 0.5, document: { text: 'b' } }],
      usage: { search_units: 1, total_tokens: 12, cost: 0.002 },
    });
    expect(n).toEqual({
      id: 'gen-1',
      servedModel: 'cohere/rerank-v3.5',
      servedProvider: 'Cohere',
      results: [{ index: 1, relevance_score: 0.5, document: { text: 'b' } }],
      usage: { total_tokens: 12, search_units: 1 },
      reportedCostUsd: 0.002,
    });
  });

  it('reads Eden AI top-level cost and ignores null usage fields', () => {
    const n = normalizeRerankResponse({
      results: [{ index: 0, relevance_score: 0.9 }],
      usage: { search_units: null, total_tokens: 7 },
      cost: null,
    });
    expect(n?.usage).toEqual({ total_tokens: 7 });
    expect(n?.reportedCostUsd).toBeNull();
  });

  it('reads llama-server prompt_tokens and a TEI bare array', () => {
    expect(
      normalizeRerankResponse({
        results: [{ index: 0, relevance_score: -2 }],
        usage: { prompt_tokens: 9, total_tokens: 9 },
      })?.usage,
    ).toEqual({ prompt_tokens: 9, total_tokens: 9 });
    expect(normalizeRerankResponse([{ index: 1, score: 0.3, text: 'b' }])?.results).toEqual([
      { index: 1, relevance_score: 0.3, document: { text: 'b' } },
    ]);
  });

  it('reads Cohere billed search units and DashScope native output', () => {
    expect(
      normalizeRerankResponse({ results: [], meta: { billed_units: { search_units: 2 } } })?.usage,
    ).toEqual({ search_units: 2 });
    expect(
      normalizeRerankResponse({
        request_id: 'r',
        output: { results: [{ index: 0, relevance_score: 1 }] },
      })?.results,
    ).toHaveLength(1);
  });

  it('returns null without a result list', () => {
    expect(normalizeRerankResponse({ error: 'x' })).toBeNull();
  });
});

describe('rerankClientBody', () => {
  const normalized = {
    id: null,
    servedModel: null,
    servedProvider: null,
    results: [
      { index: 2, relevance_score: 0.1 },
      { index: 0, relevance_score: 0.9 },
    ],
    usage: { total_tokens: 3 },
    reportedCostUsd: null,
  };

  it('sorts by score, applies top_n and fills documents on request', () => {
    const body = rerankClientBody(
      { model: 'm', query: 'q', documents: ['a', 'b', 'c'], topN: 1, returnDocuments: true },
      normalized,
      'rerank-x',
    );
    expect(body).toEqual({
      id: 'rerank-x',
      model: 'm',
      results: [{ index: 0, relevance_score: 0.9, document: { text: 'a' } }],
      usage: { total_tokens: 3 },
    });
  });
});

describe('computeRerankCost', () => {
  const usage = { total_tokens: 2_000_000, search_units: 3 };
  it('prefers the reported cost, then local zero, then seeds, then the catalog', () => {
    expect(computeRerankCost({ reportedCostUsd: 0.5, usage, isLocal: true })).toBe(0.5);
    expect(computeRerankCost({ reportedCostUsd: null, usage, isLocal: true })).toBe(0);
    expect(
      computeRerankCost({
        reportedCostUsd: null,
        usage,
        isLocal: false,
        seed: { perSearchUnit: 0.002 },
      }),
    ).toBe(0.006);
    expect(
      computeRerankCost({
        reportedCostUsd: null,
        usage,
        isLocal: false,
        seed: { perMillionTokens: 0.1 },
      }),
    ).toBe(0.2);
    expect(
      computeRerankCost({
        reportedCostUsd: null,
        usage,
        isLocal: false,
        catalogInputPricePerToken: 1e-7,
      }),
    ).toBe(0.2);
  });

  it('is null without any price or without usage in the priced unit', () => {
    expect(computeRerankCost({ reportedCostUsd: null, usage, isLocal: false })).toBeNull();
    expect(
      computeRerankCost({
        reportedCostUsd: null,
        usage: { search_units: 1 },
        isLocal: false,
        seed: { perMillionTokens: 0.1 },
      }),
    ).toBeNull();
  });
});
