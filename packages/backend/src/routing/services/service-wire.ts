import type { PricingEntry } from '../../model-prices/model-pricing-cache.service';
import type { ProviderEndpoint } from '../proxy/provider-endpoints';
import type { ServiceUsage } from './service-types';

function trimSlashes(url: string): string {
  let end = url.length;
  while (end > 0 && url.charCodeAt(end - 1) === 47) end--;
  return url.slice(0, end);
}

/** A connection base without a trailing API version (`/v1`). */
export function versionlessBase(url: string): string {
  return trimSlashes(url).replace(/\/v1$/, '');
}

/**
 * The OpenAI-style API root of a connection (`https://api.openai.com/v1`,
 * `https://openrouter.ai/api/v1`): where `/chat/completions` hangs, so its
 * sibling routes (`/completions`, `/moderations`, `/audio/...`) hang too.
 * Endpoints of another wire format answer their bare base.
 */
export function openAiApiRoot(
  endpoint: Pick<ProviderEndpoint, 'baseUrl' | 'buildPath' | 'format'>,
  model: string,
  baseOverride?: string,
): string {
  let base = trimSlashes(baseOverride ?? endpoint.baseUrl);
  if (endpoint.format !== 'openai') return base;
  const path = endpoint.buildPath(model);
  const suffix = '/chat/completions';
  const prefix = path.endsWith(suffix) ? path.slice(0, -suffix.length) : '';
  // An overridden base may already carry the version the path repeats.
  if (/\/v1$/.test(base) && /^\/v1(?:\/|$)/.test(prefix)) base = base.slice(0, -'/v1'.length);
  return `${base}${prefix}`;
}

function nonNegative(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined;
}

/** Usage of an OpenAI-shaped answer (`usage.prompt_tokens`, `input_tokens`, ...). */
export function readOpenAiUsage(json: unknown): {
  usage: ServiceUsage;
  reportedCostUsd: number | null;
} {
  const usage = (json as { usage?: Record<string, unknown> } | null)?.usage;
  if (!usage || typeof usage !== 'object') return { usage: {}, reportedCostUsd: null };
  const input = nonNegative(usage.prompt_tokens) ?? nonNegative(usage.input_tokens);
  const output = nonNegative(usage.completion_tokens) ?? nonNegative(usage.output_tokens);
  const total = nonNegative(usage.total_tokens);
  return {
    usage: {
      ...(input !== undefined
        ? { inputTokens: input }
        : total !== undefined && output === undefined
          ? { inputTokens: total }
          : {}),
      ...(output !== undefined ? { outputTokens: output } : {}),
    },
    reportedCostUsd: nonNegative(usage.cost) ?? null,
  };
}

/** Usage of a Gemini `generateContent` answer (`usageMetadata`). */
export function readGeminiUsage(json: unknown): ServiceUsage {
  const meta = (json as { usageMetadata?: Record<string, unknown> } | null)?.usageMetadata;
  const input = meta?.promptTokenCount;
  const output = meta?.candidatesTokenCount;
  return {
    ...(typeof input === 'number' ? { inputTokens: input } : {}),
    ...(typeof output === 'number' ? { outputTokens: output } : {}),
  };
}

function round10(value: number): number {
  return Math.round(value * 1e10) / 1e10;
}

/** Token cost from the catalog price, or null when nothing prices the usage. */
export function tokenCost(
  usage: ServiceUsage | undefined,
  pricing: Pick<PricingEntry, 'input_price_per_token' | 'output_price_per_token'> | undefined,
): number | null {
  if (!usage || !pricing) return null;
  const { inputTokens, outputTokens } = usage;
  if (inputTokens === undefined && outputTokens === undefined) return null;
  const inPrice = pricing.input_price_per_token;
  const outPrice = pricing.output_price_per_token;
  if ((inPrice === null || inPrice === undefined) && (outPrice === null || outPrice === undefined))
    return null;
  return round10((inputTokens ?? 0) * (inPrice ?? 0) + (outputTokens ?? 0) * (outPrice ?? 0));
}

/** A body field as a trimmed non-empty string, else undefined. */
export function stringField(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

/** Copies only the named fields that are present. */
export function pick(
  source: Record<string, unknown>,
  fields: readonly string[],
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const field of fields) {
    if (source[field] !== undefined) out[field] = source[field];
  }
  return out;
}

export { round10 };
