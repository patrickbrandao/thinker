/**
 * `POST /v1/rerank` wire handling (issue #768): the Cohere/Jina-compatible
 * request Thinker accepts, the per-provider upstream request, and the
 * normalization of every upstream answer back to one response shape.
 *
 * Upstream formats come from the dossiers' `### Formato na rede`:
 * api-openrouter (`/api/v1/rerank`), api-qwen (`/compatible-api/v1/reranks`),
 * api-edenai (`/v3/rerank`) and local-llamacpp (`/v1/rerank`). Atlas Cloud has
 * no rerank route. Custom OpenAI-compatible providers get the same body at
 * `<base>/v1/rerank`.
 */
import { resolveEndpointKey } from '../proxy/provider-endpoints';

export interface RerankRequest {
  model: string;
  query: string;
  /** Documents as plain text, in the caller's order. */
  documents: string[];
  topN?: number;
  /** Undefined: keep whatever the upstream returned. */
  returnDocuments?: boolean;
}

export type RerankParseResult =
  { ok: true; request: RerankRequest } | { ok: false; message: string };

/** Hard cap on documents per call (Qwen 500, Eden 1000; keeps one call bounded). */
export const MAX_RERANK_DOCUMENTS = 1000;

export function parseRerankRequest(body: unknown): RerankParseResult {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, message: 'The body must be a JSON object.' };
  }
  const b = body as Record<string, unknown>;
  if (typeof b.model !== 'string' || !b.model.trim()) {
    return { ok: false, message: '`model` is required.' };
  }
  if (typeof b.query !== 'string' || !b.query.trim()) {
    return { ok: false, message: '`query` must be a non-empty string.' };
  }
  if (!Array.isArray(b.documents) || b.documents.length === 0) {
    return { ok: false, message: '`documents` must be a non-empty array.' };
  }
  if (b.documents.length > MAX_RERANK_DOCUMENTS) {
    return {
      ok: false,
      message: `\`documents\` accepts at most ${MAX_RERANK_DOCUMENTS} items.`,
    };
  }
  const documents: string[] = [];
  for (const [i, doc] of b.documents.entries()) {
    if (typeof doc === 'string') {
      documents.push(doc);
    } else if (
      doc &&
      typeof doc === 'object' &&
      typeof (doc as { text?: unknown }).text === 'string'
    ) {
      documents.push((doc as { text: string }).text);
    } else {
      return {
        ok: false,
        message: `\`documents[${i}]\` must be a string or an object with a string \`text\`.`,
      };
    }
  }
  let topN: number | undefined;
  if (b.top_n !== undefined && b.top_n !== null) {
    if (typeof b.top_n !== 'number' || !Number.isInteger(b.top_n) || b.top_n < 1) {
      return { ok: false, message: '`top_n` must be a positive integer.' };
    }
    topN = b.top_n;
  }
  let returnDocuments: boolean | undefined;
  if (b.return_documents !== undefined && b.return_documents !== null) {
    if (typeof b.return_documents !== 'boolean') {
      return { ok: false, message: '`return_documents` must be a boolean.' };
    }
    returnDocuments = b.return_documents;
  }
  return {
    ok: true,
    request: { model: b.model.trim(), query: b.query, documents, topN, returnDocuments },
  };
}

/** Upstream dialects Thinker speaks for rerank. */
export type RerankDialect = 'openrouter' | 'qwen' | 'edenai' | 'llamacpp' | 'cohere' | 'voyage';

/**
 * Which dialect a built-in provider route uses, or null when the provider has
 * no documented rerank route (Atlas Cloud, every chat-only provider, Qwen's
 * Token Plan subscription).
 */
export function builtInRerankDialect(provider: string, authType: string): RerankDialect | null {
  const key = resolveEndpointKey(provider);
  if (key === 'openrouter') return 'openrouter';
  if (key === 'edenai') return 'edenai';
  if (key === 'llamacpp') return 'llamacpp';
  if (key === 'qwen' && authType === 'api_key') return 'qwen';
  if (key === 'cohere' || key === 'jina') return 'cohere';
  if (key === 'voyage') return 'voyage';
  return null;
}

function trimSlashes(url: string): string {
  let end = url.length;
  while (end > 0 && url.charCodeAt(end - 1) === 47) end--;
  return url.slice(0, end);
}

function stripSuffix(url: string, suffix: string): string {
  return url.endsWith(suffix) ? url.slice(0, -suffix.length) : url;
}

/**
 * The rerank URL from the connection's inference base (built-in default or
 * the connection's override). Custom providers pass their normalized base
 * (without `/v1`) with the `cohere` dialect.
 */
export function rerankUrl(dialect: RerankDialect, inferenceBase: string): string {
  const base = trimSlashes(inferenceBase);
  switch (dialect) {
    case 'openrouter':
      // Built-in base is `https://openrouter.ai`; an override may already end in /api/v1.
      return `${stripSuffix(stripSuffix(base, '/v1'), '/api')}/api/v1/rerank`;
    case 'edenai':
      // Base is `https://api.edenai.run/v3`.
      return `${base}/rerank`;
    case 'qwen':
      // Base is `https://<host>/compatible-mode`; rerank lives at the host root.
      return `${stripSuffix(stripSuffix(base, '/v1'), '/compatible-mode')}/compatible-api/v1/reranks`;
    case 'llamacpp':
    case 'cohere':
    case 'voyage':
      return `${stripSuffix(base, '/v1')}/v1/rerank`;
  }
}

/** The body sent upstream. Documents always travel as strings. */
export function rerankUpstreamBody(
  dialect: RerankDialect,
  request: RerankRequest,
  upstreamModel: string,
): Record<string, unknown> {
  const body: Record<string, unknown> = {
    model: upstreamModel,
    query: request.query,
    documents: request.documents,
  };
  // Voyage calls it `top_k` and rejects unknown fields.
  if (request.topN !== undefined) body[dialect === 'voyage' ? 'top_k' : 'top_n'] = request.topN;
  // OpenRouter has no return_documents (always returns them); llama-server
  // ignores it. The rest accept it.
  if (request.returnDocuments !== undefined && dialect !== 'openrouter' && dialect !== 'llamacpp') {
    body.return_documents = request.returnDocuments;
  }
  return body;
}

export interface RerankResult {
  index: number;
  relevance_score: number;
  document?: { text: string };
}

export interface RerankUsage {
  prompt_tokens?: number;
  total_tokens?: number;
  search_units?: number;
}

export interface NormalizedRerank {
  id: string | null;
  servedModel: string | null;
  servedProvider: string | null;
  results: RerankResult[];
  usage: RerankUsage;
  /** Cost in USD the provider reported (OpenRouter `usage.cost`, Eden `cost`). */
  reportedCostUsd: number | null;
}

function finiteNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function nonNegativeInt(value: unknown): number | undefined {
  const n = finiteNumber(value);
  return n !== undefined && n >= 0 ? Math.round(n) : undefined;
}

function documentText(value: unknown): string | undefined {
  if (typeof value === 'string') return value;
  if (
    value &&
    typeof value === 'object' &&
    typeof (value as { text?: unknown }).text === 'string'
  ) {
    return (value as { text: string }).text;
  }
  return undefined;
}

/**
 * Normalize an upstream rerank answer: Cohere/Jina `{results, usage}`,
 * DashScope native `{output: {results}}`, or TEI's bare `[{index, score}]`.
 * Null when the body carries no usable result list.
 */
export function normalizeRerankResponse(raw: unknown): NormalizedRerank | null {
  const obj =
    raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const list: unknown = Array.isArray(raw)
    ? raw
    : Array.isArray(obj.results)
      ? obj.results
      : Array.isArray((obj.output as Record<string, unknown> | undefined)?.results)
        ? (obj.output as Record<string, unknown>).results
        : Array.isArray(obj.data)
          ? obj.data
          : null;
  if (!Array.isArray(list)) return null;

  const results: RerankResult[] = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    const index = nonNegativeInt(r.index);
    const score = finiteNumber(r.relevance_score) ?? finiteNumber(r.score);
    if (index === undefined || score === undefined) continue;
    const result: RerankResult = { index, relevance_score: score };
    const text = documentText(r.document) ?? documentText(r.text);
    if (text !== undefined) result.document = { text };
    results.push(result);
  }

  const usageObj = (obj.usage ?? {}) as Record<string, unknown>;
  const billed = ((obj.meta as Record<string, unknown> | undefined)?.billed_units ?? {}) as Record<
    string,
    unknown
  >;
  const usage: RerankUsage = {};
  const promptTokens =
    nonNegativeInt(usageObj.prompt_tokens) ??
    nonNegativeInt(usageObj.input_tokens) ??
    // Cohere's Rerank 5 bills tokens instead of searches.
    nonNegativeInt(billed.input_tokens);
  const totalTokens = nonNegativeInt(usageObj.total_tokens);
  const searchUnits = nonNegativeInt(usageObj.search_units) ?? nonNegativeInt(billed.search_units);
  if (promptTokens !== undefined) usage.prompt_tokens = promptTokens;
  if (totalTokens !== undefined) usage.total_tokens = totalTokens;
  else if (promptTokens !== undefined) usage.total_tokens = promptTokens;
  if (searchUnits !== undefined) usage.search_units = searchUnits;

  const reported = finiteNumber(usageObj.cost) ?? finiteNumber(obj.cost);
  return {
    id:
      typeof obj.id === 'string'
        ? obj.id
        : typeof obj.request_id === 'string'
          ? obj.request_id
          : null,
    servedModel: typeof obj.model === 'string' ? obj.model : null,
    servedProvider: typeof obj.provider === 'string' ? obj.provider : null,
    results,
    usage,
    reportedCostUsd: reported !== undefined && reported >= 0 ? reported : null,
  };
}

/** The response body sent to the caller. */
export function rerankClientBody(
  request: RerankRequest,
  normalized: NormalizedRerank,
  fallbackId: string,
): Record<string, unknown> {
  let results = [...normalized.results].sort((a, b) => b.relevance_score - a.relevance_score);
  if (request.topN !== undefined) results = results.slice(0, request.topN);
  results = results.map((r) => {
    if (request.returnDocuments === false)
      return { index: r.index, relevance_score: r.relevance_score };
    if (request.returnDocuments === true && !r.document) {
      const text = request.documents[r.index];
      return text === undefined ? r : { ...r, document: { text } };
    }
    return r;
  });
  return {
    id: normalized.id ?? fallbackId,
    model: request.model,
    results,
    usage: normalized.usage,
  };
}
