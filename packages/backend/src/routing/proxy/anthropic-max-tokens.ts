/**
 * Anthropic Messages requires `max_tokens`. When the caller sends none,
 * Thinker picks one (#753): the model's catalog max output, capped for
 * non-streaming calls, else this fallback.
 */
export const FALLBACK_ANTHROPIC_MAX_TOKENS = 4096;

/**
 * Non-streaming calls are capped where Anthropic's SDKs start refusing them
 * (an estimated run over 10 minutes at 128K tokens per hour): a longer
 * non-streaming call risks the connection timing out.
 */
export const NON_STREAMING_MAX_TOKENS_CAP = 21_333;

export function defaultAnthropicMaxTokens(
  modelMaxOutputTokens: number | undefined,
  stream: boolean,
): number {
  if (!modelMaxOutputTokens || modelMaxOutputTokens <= 0) return FALLBACK_ANTHROPIC_MAX_TOKENS;
  return stream
    ? modelMaxOutputTokens
    : Math.min(modelMaxOutputTokens, NON_STREAMING_MAX_TOKENS_CAP);
}
