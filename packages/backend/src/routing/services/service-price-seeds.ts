/**
 * List prices of services no catalog prices per token (OCR pages, audio
 * minutes, characters, images) or that the catalogs do not carry at all.
 * Matched by provider endpoint key and a model pattern; the first match wins.
 * Read from each provider's pricing page on 2026-12-13.
 */
export interface ServicePriceSeed {
  provider: string;
  model: RegExp;
  /** USD per page processed (OCR). */
  perPage?: number;
  /** USD per page when the request asks for annotations (OCR). */
  perAnnotatedPage?: number;
  /** USD per minute of audio (transcription, translation). */
  perAudioMinute?: number;
  /** USD per character of input text (speech). */
  perCharacter?: number;
  /** USD per generated image, when the provider reports no token usage. */
  perImage?: number;
  /** USD per million input tokens, when the catalog has no price. */
  perMillionInputTokens?: number;
  /** USD per million output tokens, when the catalog has no price. */
  perMillionOutputTokens?: number;
}

const perHour = (usd: number) => usd / 60;
const per1kChars = (usd: number) => usd / 1_000;
const per1mChars = (usd: number) => usd / 1_000_000;

export const SERVICE_PRICE_SEEDS: readonly ServicePriceSeed[] = [
  // Mistral: docs.mistral.ai/models (OCR 3, OCR 4.1, Voxtral 3).
  {
    provider: 'mistral',
    model: /^mistral-ocr-(?:2512|3)/i,
    perPage: 0.002,
    perAnnotatedPage: 0.003,
  },
  { provider: 'mistral', model: /^mistral-ocr/i, perPage: 0.004, perAnnotatedPage: 0.005 },
  { provider: 'mistral', model: /^voxtral-small-transcribe/i, perAudioMinute: 0.004 },
  { provider: 'mistral', model: /^voxtral-mini-tts/i, perCharacter: per1mChars(13) },
  { provider: 'mistral', model: /^voxtral-mini/i, perAudioMinute: 0.0035 },
  { provider: 'mistral', model: /^mistral-moderation/i, perMillionInputTokens: 0 },

  // OpenAI: developers.openai.com/api/docs/pricing.
  { provider: 'openai', model: /^whisper-1$/i, perAudioMinute: 0.006 },
  { provider: 'openai', model: /^gpt-transcribe/i, perAudioMinute: 0.0045 },
  {
    provider: 'openai',
    model: /^gpt-4o-mini-transcribe/i,
    perMillionInputTokens: 1.25,
    perMillionOutputTokens: 5,
  },
  {
    provider: 'openai',
    model: /^gpt-4o-transcribe/i,
    perMillionInputTokens: 2.5,
    perMillionOutputTokens: 10,
  },
  { provider: 'openai', model: /^tts-1-hd/i, perCharacter: per1mChars(30) },
  { provider: 'openai', model: /^tts-1/i, perCharacter: per1mChars(15) },
  {
    provider: 'openai',
    model: /^gpt-4o-mini-tts/i,
    perMillionInputTokens: 0.6,
    perMillionOutputTokens: 12,
  },
  {
    provider: 'openai',
    model: /^gpt-image-/i,
    perMillionInputTokens: 5,
    perMillionOutputTokens: 30,
  },

  // xAI: docs.grok.com/developers/pricing.
  { provider: 'xai', model: /^grok-imagine-image-2/i, perImage: 0.04 },
  { provider: 'xai', model: /image/i, perImage: 0.02 },
  { provider: 'xai', model: /tts/i, perCharacter: per1mChars(15) },

  // Google Gemini API: aistudio.google.com/docs/pricing.
  {
    provider: 'google',
    model: /^gemini-3\.8-flash-lite-tts/i,
    perMillionInputTokens: 0.5,
    perMillionOutputTokens: 6,
  },
  {
    provider: 'google',
    model: /^gemini-3\.8-flash-tts/i,
    perMillionInputTokens: 0.5,
    perMillionOutputTokens: 9,
  },
  {
    provider: 'google',
    model: /^gemini-2\.5-flash-preview-tts/i,
    perMillionInputTokens: 0.5,
    perMillionOutputTokens: 10,
  },
  {
    provider: 'google',
    model: /-tts/i,
    perMillionInputTokens: 1,
    perMillionOutputTokens: 20,
  },
  {
    provider: 'google',
    model: /^gemini-3-pro-image/i,
    perMillionInputTokens: 2,
    perMillionOutputTokens: 120,
  },
  {
    provider: 'google',
    model: /^gemini-3\.1-flash-lite-image/i,
    perMillionInputTokens: 0.25,
    perMillionOutputTokens: 30,
  },
  {
    provider: 'google',
    model: /^gemini-3\.1-flash-image/i,
    perMillionInputTokens: 0.5,
    perMillionOutputTokens: 60,
  },
  {
    provider: 'google',
    model: /^gemini-nano-banana/i,
    perMillionInputTokens: 1.5,
    perMillionOutputTokens: 30,
  },
  { provider: 'google', model: /^gemini-2\.5-flash-image/i, perImage: 0.039 },
  { provider: 'google', model: /^gemini-embedding-2/i, perMillionInputTokens: 0.2 },
  { provider: 'google', model: /^gemini-embedding/i, perMillionInputTokens: 0.15 },

  // Groq: console.groq.com/docs/models (published per hour).
  { provider: 'groq', model: /^whisper-large-v3-turbo/i, perAudioMinute: perHour(0.04) },
  { provider: 'groq', model: /^whisper-large-v3/i, perAudioMinute: perHour(0.111) },
  { provider: 'groq', model: /orpheus-arabic/i, perCharacter: per1mChars(40) },
  { provider: 'groq', model: /orpheus/i, perCharacter: per1mChars(22) },

  // ElevenLabs: elevenlabs.io/pricing/api.
  { provider: 'elevenlabs', model: /^scribe/i, perAudioMinute: perHour(0.2) },
  { provider: 'elevenlabs', model: /flash|turbo|conversational/i, perCharacter: per1kChars(0.04) },
  { provider: 'elevenlabs', model: /^eleven_/i, perCharacter: per1kChars(0.08) },

  // Deepgram: deepgram.com/pricing (pay as you go).
  { provider: 'deepgram', model: /^nova-3/i, perAudioMinute: 0.0043 },
  { provider: 'deepgram', model: /^nova/i, perAudioMinute: 0.0043 },
  { provider: 'deepgram', model: /^whisper/i, perAudioMinute: 0.0048 },
  { provider: 'deepgram', model: /^aura-2/i, perCharacter: per1kChars(0.03) },
  { provider: 'deepgram', model: /^aura/i, perCharacter: per1kChars(0.015) },

  // Voyage AI: docs.voyageai.com/docs/pricing.
  { provider: 'voyage', model: /^voyage-(?:3(?:\.5)?|4)-lite$/i, perMillionInputTokens: 0.02 },
  { provider: 'voyage', model: /^voyage-(?:3|3\.5|4)$/i, perMillionInputTokens: 0.06 },
  { provider: 'voyage', model: /^voyage-(?:3-large|code-3)/i, perMillionInputTokens: 0.18 },
  { provider: 'voyage', model: /^voyage-/i, perMillionInputTokens: 0.12 },
  { provider: 'voyage', model: /^rerank-.*lite/i, perMillionInputTokens: 0.02 },
  { provider: 'voyage', model: /^rerank-/i, perMillionInputTokens: 0.05 },

  // Jina AI: api.jina.ai/v1/models.
  { provider: 'jina', model: /nano/i, perMillionInputTokens: 0.02 },
  { provider: 'jina', model: /^jina-/i, perMillionInputTokens: 0.05 },

  // Cohere: cohere.com/pricing (Embed 5, Rerank 5; older ids are unpriced there).
  { provider: 'cohere', model: /^embed-v5\.0-fast/i, perMillionInputTokens: 0.08 },
  { provider: 'cohere', model: /^embed-v[45]/i, perMillionInputTokens: 0.12 },
  { provider: 'cohere', model: /^embed-/i, perMillionInputTokens: 0.1 },
  { provider: 'cohere', model: /^rerank-v5\.0-fast/i, perMillionInputTokens: 0.02 },
  { provider: 'cohere', model: /^rerank-v5/i, perMillionInputTokens: 0.05 },
];

export function servicePriceSeed(
  provider: string | null,
  model: string,
  seeds: readonly ServicePriceSeed[] = SERVICE_PRICE_SEEDS,
): ServicePriceSeed | undefined {
  if (!provider) return undefined;
  return seeds.find((seed) => seed.provider === provider && seed.model.test(model));
}
