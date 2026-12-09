import type { RerankPriceSeed } from '../../model-prices/rerank-price-seeds';
import type { RerankUsage } from './rerank-wire';

export interface RerankCostInput {
  /** Cost the provider reported in the response (wins when present). */
  reportedCostUsd: number | null;
  usage: RerankUsage;
  /** Local runtimes cost nothing. */
  isLocal: boolean;
  seed?: RerankPriceSeed;
  /** Catalog input price per token (custom provider price, or a catalog entry). */
  catalogInputPricePerToken?: number | null;
}

function round10(value: number): number {
  return Math.round(value * 1e10) / 1e10;
}

/**
 * Cost of one rerank call in USD, or null when nothing prices it (no reported
 * cost, no seed, no catalog price, or a price whose unit the usage lacks).
 */
export function computeRerankCost(input: RerankCostInput): number | null {
  if (input.reportedCostUsd !== null) return round10(input.reportedCostUsd);
  if (input.isLocal) return 0;
  const tokens = input.usage.total_tokens ?? input.usage.prompt_tokens;
  const units = input.usage.search_units;
  const seed = input.seed;
  if (seed?.perSearchUnit !== undefined && units !== undefined) {
    return round10(units * seed.perSearchUnit);
  }
  if (seed?.perMillionTokens !== undefined && tokens !== undefined) {
    return round10((tokens * seed.perMillionTokens) / 1_000_000);
  }
  const perToken = input.catalogInputPricePerToken;
  if (perToken !== undefined && perToken !== null && tokens !== undefined) {
    return round10(tokens * perToken);
  }
  return null;
}
