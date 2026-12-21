import { oneHourCacheCreation } from './anthropic-adapter';

export interface CacheTokenBreakdown {
  cacheRead: number | undefined;
  cacheCreation: number | undefined;
  cacheCreation1h: number;
}

export interface NormalizedUsageTotals {
  shape: 'chat' | 'responses' | 'anthropic';
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  cacheRead: number | undefined;
  cacheCreation: number | undefined;
  cacheCreation1h: number;
  reasoningTokens: number;
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function readNumber(...values: unknown[]): number | undefined {
  for (const v of values) {
    if (typeof v === 'number') return v;
  }
  return undefined;
}

/**
 * Reads 1-hour ephemeral cache creation tokens from either Anthropic's native
 * `cache_creation.ephemeral_1h_input_tokens` shape or our converted/nested
 * `cache_creation_1h_tokens` field.
 */
export function readOneHourCacheCreation(usage: unknown): number {
  const u = asRecord(usage);
  if (!u) return 0;
  const promptDetails = asRecord(u.prompt_tokens_details);
  const inputDetails = asRecord(u.input_tokens_details);
  const direct = readNumber(
    u.cache_creation_1h_tokens,
    promptDetails?.cache_creation_1h_tokens,
    inputDetails?.cache_creation_1h_tokens,
  );
  if (direct !== undefined && direct > 0) return direct;
  return oneHourCacheCreation(u);
}

/**
 * Single source of truth for reading cache read / write / 1h-write token counts
 * across all supported provider usage shapes:
 *   - OpenAI Chat Completions & Responses (`prompt_tokens_details` / `input_tokens_details`)
 *   - Anthropic native (`cache_read_input_tokens`, `cache_creation_input_tokens`, `cache_creation`)
 *   - DeepSeek (`prompt_cache_hit_tokens`), Z.AI / MiniMax / Mistral (`cached_tokens`)
 *   - OpenRouter (`prompt_tokens_details.cached_tokens` / `cache_write_tokens`)
 *   - Requesty (`prompt_tokens_details.caching_tokens`)
 */
export function readCacheTokens(usage: unknown): CacheTokenBreakdown {
  const u = asRecord(usage);
  if (!u) {
    return { cacheRead: undefined, cacheCreation: undefined, cacheCreation1h: 0 };
  }
  const promptDetails = asRecord(u.prompt_tokens_details);
  const inputDetails = asRecord(u.input_tokens_details);

  const cacheRead = readNumber(
    u.cache_read_tokens,
    u.prompt_cache_hit_tokens,
    u.cached_tokens,
    promptDetails?.cached_tokens,
    u.cache_read_input_tokens,
    inputDetails?.cached_tokens,
  );
  const cacheCreation = readNumber(
    u.cache_creation_tokens,
    u.cache_creation_input_tokens,
    promptDetails?.cache_write_tokens,
    promptDetails?.cache_creation_input_tokens,
    // Requesty names cache writes `caching_tokens` (api-requesty).
    promptDetails?.caching_tokens,
    inputDetails?.cache_write_tokens,
    inputDetails?.cache_creation_input_tokens,
    inputDetails?.caching_tokens,
  );
  return {
    cacheRead,
    cacheCreation,
    cacheCreation1h: readOneHourCacheCreation(u),
  };
}

/**
 * Normalizes prompt/completion/cache/reasoning token totals from any provider
 * usage object (Chat Completions, OpenAI Responses, or Anthropic native).
 * Returns `null` when the object has neither `prompt_tokens` nor `input_tokens`.
 */
export function readUsageTotals(usage: unknown): NormalizedUsageTotals | null {
  const u = asRecord(usage);
  if (!u) return null;

  const completionDetails = asRecord(u.completion_tokens_details);
  const outputDetails = asRecord(u.output_tokens_details);
  const reasoningTokens =
    readNumber(completionDetails?.reasoning_tokens, outputDetails?.reasoning_tokens) ?? 0;

  if (typeof u.prompt_tokens === 'number') {
    const cache = readCacheTokens(u);
    const completionTokens = typeof u.completion_tokens === 'number' ? u.completion_tokens : 0;
    const totalTokens =
      typeof u.total_tokens === 'number' ? u.total_tokens : u.prompt_tokens + completionTokens;
    return {
      shape: 'chat',
      promptTokens: u.prompt_tokens,
      completionTokens,
      totalTokens,
      cacheRead: cache.cacheRead,
      cacheCreation: cache.cacheCreation,
      cacheCreation1h: cache.cacheCreation1h,
      reasoningTokens,
    };
  }

  if (typeof u.input_tokens === 'number') {
    // Two shapes share `input_tokens`:
    //   - Anthropic native (`POST /v1/messages` passthrough): cache reads and
    //     creations live at the top level as `cache_read_input_tokens` /
    //     `cache_creation_input_tokens`, and `input_tokens` is the non-cached
    //     portion. Total prompt tokens = input + cache_read + cache_creation.
    //   - OpenAI Responses API: cached count nests under `input_tokens_details`,
    //     and `input_tokens` is already the total. No summing here or we'd
    //     double-count cache.
    const inputDetails = asRecord(u.input_tokens_details);
    const nativeCacheRead =
      typeof u.cache_read_input_tokens === 'number' ? u.cache_read_input_tokens : 0;
    const nativeCacheCreation =
      typeof u.cache_creation_input_tokens === 'number' ? u.cache_creation_input_tokens : 0;
    const isAnthropicNative = nativeCacheRead > 0 || nativeCacheCreation > 0;
    const nestedCacheRead =
      typeof inputDetails?.cached_tokens === 'number' ? inputDetails.cached_tokens : 0;
    const nestedCacheCreation =
      readNumber(
        inputDetails?.cache_write_tokens,
        inputDetails?.cache_creation_input_tokens,
        inputDetails?.caching_tokens,
      ) ?? 0;
    const promptTokens = isAnthropicNative
      ? u.input_tokens + nativeCacheRead + nativeCacheCreation
      : u.input_tokens;
    const completionTokens = typeof u.output_tokens === 'number' ? u.output_tokens : 0;
    const totalTokens =
      typeof u.total_tokens === 'number' ? u.total_tokens : promptTokens + completionTokens;
    const cacheRead = isAnthropicNative ? nativeCacheRead : nestedCacheRead || undefined;
    const cacheCreation = isAnthropicNative ? nativeCacheCreation : nestedCacheCreation;
    const cacheCreation1h = readOneHourCacheCreation(u);

    return {
      shape: isAnthropicNative ? 'anthropic' : 'responses',
      promptTokens,
      completionTokens,
      totalTokens,
      cacheRead,
      cacheCreation,
      cacheCreation1h,
      reasoningTokens,
    };
  }

  return null;
}
