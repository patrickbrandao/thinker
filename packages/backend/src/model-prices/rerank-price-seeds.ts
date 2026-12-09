/**
 * Rerank prices (issue #768) for models the public catalogs leave out: the
 * OpenRouter sync keeps only text-output models, and models.dev lists no
 * rerankers. Scoped per provider, like PROVIDER_PRICE_SEEDS.
 *
 * `perMillionTokens` bills `usage.total_tokens`; `perSearchUnit` bills
 * `usage.search_units`. Providers that report their own cost (OpenRouter
 * `usage.cost`, Eden AI `cost`) need no seed: the reported value wins.
 *
 * Sources: docs/externos/api/api-qwen.md (rerank, International/Singapore
 * prices, 2026-12-09) and api-openrouter.md (catalog `pricing.prompt`,
 * 2026-12-09).
 */
export interface RerankPriceSeed {
  perMillionTokens?: number;
  perSearchUnit?: number;
}

export const RERANK_PRICE_SEEDS: Readonly<
  Record<string, Readonly<Record<string, RerankPriceSeed>>>
> = {
  qwen: {
    'qwen3-rerank': { perMillionTokens: 0.1 },
    'gte-rerank-v2': { perMillionTokens: 0.115 },
    'qwen3-vl-rerank': { perMillionTokens: 0.1 },
  },
  openrouter: {
    'cohere/rerank-5-fast': { perMillionTokens: 0.02 },
    'cohere/rerank-5-pro': { perMillionTokens: 0.05 },
    'mongodb/rerank-2.5': { perMillionTokens: 0.05 },
    'qwen/qwen3-reranker-8b': { perMillionTokens: 0.2 },
  },
};

export function rerankPriceSeed(provider: string, model: string): RerankPriceSeed | undefined {
  return RERANK_PRICE_SEEDS[provider.toLowerCase()]?.[model];
}
