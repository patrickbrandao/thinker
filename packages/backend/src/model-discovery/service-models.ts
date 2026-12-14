import type { ModelModality } from 'thinker-shared';
import type { DiscoveredModel } from './model-fetcher';

/**
 * Models that answer a Thinker route of their own instead of chat:
 * `/v1/embeddings`, `/v1/rerank`, `/v1/audio/transcriptions`,
 * `/v1/moderations`, `/v1/ocr`, `/v1/audio/speech`, `/v1/images/*`,
 * `/v1/search` and `/v1/web/fetch`.
 */
export const SERVICE_OUTPUTS = [
  'embeddings',
  'rerank',
  'transcription',
  'moderation',
  'ocr',
  'speech',
  'images',
  'search',
  'web_fetch',
] as const;

export type ServiceOutput = (typeof SERVICE_OUTPUTS)[number];

const EMBEDDINGS_RE = /embed/i;
/** Speech recognition over HTTP: the realtime variants only answer a WebSocket. */
const TRANSCRIPTION_RE = /^(?!.*(?:realtime|live)).*(?:whisper|transcribe)/i;
const MODERATION_RE = /moderation/i;
// `text-moderation-*` is the retired generation.
const OPENAI_MODERATION_RE = /^omni-moderation/i;
const MISTRAL_OCR_RE = /^mistral-ocr/i;
const SPEECH_RE = /(?:^|[-/])tts(?:-|$)|orpheus/i;

/**
 * Which of those routes reach each provider (keys of `PROVIDER_CONFIGS`). A
 * pattern names the models in a listing that only gives ids; `true` trusts the
 * type the listing states. Anything absent here has no route, so its models
 * stay out of the catalog.
 */
const SERVED: Readonly<
  Record<string, Readonly<Partial<Record<ServiceOutput, RegExp | true>>> | undefined>
> = {
  cohere: { embeddings: true, rerank: true, transcription: true },
  deepgram: { transcription: true, speech: true },
  elevenlabs: { transcription: true, speech: true },
  fireworks: { embeddings: EMBEDDINGS_RE },
  jina: { embeddings: true, rerank: true },
  // Gemini's image models also answer chat, so they stay chat models.
  gemini: { speech: SPEECH_RE },
  groq: { transcription: TRANSCRIPTION_RE, speech: SPEECH_RE },
  mistral: {
    embeddings: EMBEDDINGS_RE,
    transcription: TRANSCRIPTION_RE,
    moderation: MODERATION_RE,
    ocr: MISTRAL_OCR_RE,
    speech: SPEECH_RE,
  },
  nous: { embeddings: true },
  nvidia: { embeddings: EMBEDDINGS_RE },
  openai: {
    embeddings: EMBEDDINGS_RE,
    transcription: TRANSCRIPTION_RE,
    moderation: OPENAI_MODERATION_RE,
    speech: SPEECH_RE,
    images: /^(?:gpt-image|dall-e)/i,
  },
  openrouter: { embeddings: true, rerank: true, transcription: true },
  // The only two rerankers of the compatible path the proxy calls (api-qwen).
  qwen: { rerank: /^(?:qwen3-rerank|qwen3\.7-text-rerank)$/i },
  requesty: { embeddings: true, transcription: true },
  tavily: { search: true, web_fetch: true },
  voyage: { embeddings: true, rerank: true },
  xai: { images: /imagine-image/i },
};

/** The service a model was listed for, or null for chat and decision models. */
export function serviceOutputOf(
  model: Pick<DiscoveredModel, 'outputModalities'> | null | undefined,
): ServiceOutput | null {
  return SERVICE_OUTPUTS.find((output) => model?.outputModalities?.includes(output)) ?? null;
}

/**
 * The service a bare id names at this provider, for listings without a type.
 * Null when the id is not one, or when no Thinker route reaches it.
 */
export function serviceOutputFromId(configKey: string, modelId: string): ServiceOutput | null {
  const served = SERVED[configKey];
  if (!served) return null;
  return (
    SERVICE_OUTPUTS.find((output) => {
      const pattern = served[output];
      return pattern instanceof RegExp && pattern.test(modelId);
    }) ?? null
  );
}

/** True when a Thinker route reaches this service at the provider. */
export function providerServes(configKey: string, output: ServiceOutput): boolean {
  return SERVED[configKey]?.[output] !== undefined;
}

/** The catalog entry of a service model: its type, and nothing that is about chat. */
export function asServiceModel(model: DiscoveredModel, output: ServiceOutput): DiscoveredModel {
  const inputModalities: readonly ModelModality[] | undefined =
    output === 'transcription' ? ['audio'] : output === 'ocr' ? ['image'] : model.inputModalities;
  return {
    ...model,
    capabilityReasoning: false,
    capabilityCode: false,
    capabilities: [output],
    ...(inputModalities ? { inputModalities } : {}),
    outputModalities: [output],
    // Billed per second, page or character in most listings, never per token.
    ...(output === 'transcription' ||
    output === 'ocr' ||
    output === 'speech' ||
    output === 'search' ||
    output === 'web_fetch'
      ? { inputPricePerToken: null, outputPricePerToken: null }
      : {}),
  };
}
