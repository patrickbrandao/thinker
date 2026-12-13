import { isRecord, type Json } from '../responses-state/responses-items';
import { servicePriceSeed } from '../services/service-price-seeds';
import type { ServiceTarget } from '../services/service-types';

/** Tokens by modality, as the price list splits them. */
export interface RealtimeUsage {
  textIn: number;
  audioIn: number;
  imageIn: number;
  cachedTextIn: number;
  cachedAudioIn: number;
  textOut: number;
  audioOut: number;
  /** Seconds of audio, where the provider bills by time. */
  audioSeconds: number;
}

export interface RealtimeTurn {
  id?: string;
  /** Input transcription runs on a model of its own. */
  kind?: 'transcription';
  status: 'success' | 'failed' | 'cancelled';
  error?: string;
  usage: RealtimeUsage | null;
}

export interface RealtimeDialect {
  /** Providers (endpoint keys) that speak it. */
  serves(target: ServiceTarget): boolean;
  url(target: ServiceTarget, query: URLSearchParams): string;
  /** A client message as the provider must get it; null drops it. */
  fromClient?(event: Json, target: ServiceTarget): Json;
  /** True for the message that shows the provider accepted the session. */
  opened(event: Json): boolean;
  /** Error text of a message that refuses the session. */
  refused?(event: Json): string | null;
  /** A finished turn, when this provider message ends one. */
  turn(event: Json): RealtimeTurn | null;
  /** The client's error message shape. */
  error(message: string, code: string): Json;
}

const num = (value: unknown): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : 0;
const obj = (value: unknown): Json => (isRecord(value) ? value : {});

export const emptyUsage = (): RealtimeUsage => ({
  textIn: 0,
  audioIn: 0,
  imageIn: 0,
  cachedTextIn: 0,
  cachedAudioIn: 0,
  textOut: 0,
  audioOut: 0,
  audioSeconds: 0,
});

/** `usage` of an OpenAI `response.done` or transcription event; xAI reports seconds. */
export function openAiUsage(usage: Json, extra: Json = {}): RealtimeUsage {
  const input = obj(usage.input_token_details);
  const output = obj(usage.output_token_details);
  const cached = obj(input.cached_tokens_details);
  const audioIn = num(input.audio_tokens);
  const imageIn = num(input.image_tokens);
  const audioOut = num(output.audio_tokens);
  const cachedAudioIn = num(cached.audio_tokens);
  const cachedTextIn = Math.max(0, num(input.cached_tokens) - cachedAudioIn);
  const total = num(usage.input_tokens);
  return {
    audioIn: Math.max(0, audioIn - cachedAudioIn),
    imageIn,
    cachedAudioIn,
    cachedTextIn,
    textIn: Math.max(0, total - audioIn - imageIn - cachedTextIn),
    audioOut,
    textOut: Math.max(0, num(usage.output_tokens) - audioOut),
    audioSeconds:
      num(usage.seconds) + num(extra.input_audio_seconds) + num(extra.output_audio_seconds),
  };
}

const REALTIME_PROVIDERS = new Set(['openai', 'xai']);

export const openAiRealtime: RealtimeDialect = {
  serves: (target) =>
    target.authType === 'api_key' && REALTIME_PROVIDERS.has(target.endpointKey ?? ''),
  url: (target, query) => {
    const upstream = new URLSearchParams(query);
    if (upstream.get('intent') === 'transcription') upstream.delete('model');
    else upstream.set('model', target.model);
    return `${target.apiRoot.replace(/^http/, 'ws')}/realtime?${upstream.toString()}`;
  },
  // The route is settled when the socket opens; a virtual model's name in the
  // session would mean nothing to the provider.
  fromClient: (event) => {
    if (event.type !== 'session.update' || !isRecord(event.session)) return event;
    const { model: _model, ...session } = event.session;
    return { ...event, session };
  },
  opened: (event) => event.type !== 'error',
  refused: (event) =>
    event.type === 'error' ? String(obj(event.error).message ?? 'The session was refused.') : null,
  turn: (event) => {
    if (event.type === 'conversation.item.input_audio_transcription.completed') {
      if (!isRecord(event.usage)) return null;
      return {
        id: String(event.item_id),
        kind: 'transcription',
        status: 'success',
        usage: openAiUsage(event.usage),
      };
    }
    if (event.type !== 'response.done') return null;
    const response = obj(event.response);
    const status = String(response.status ?? 'completed');
    const error = obj(obj(response.status_details).error).message;
    return {
      ...(typeof response.id === 'string' ? { id: response.id } : {}),
      status: status === 'failed' ? 'failed' : status === 'cancelled' ? 'cancelled' : 'success',
      ...(error ? { error: String(error) } : {}),
      usage: isRecord(response.usage) ? openAiUsage(response.usage, obj(event.usage)) : null,
    };
  },
  error: (message, code) => ({
    type: 'error',
    error: { type: 'invalid_request_error', code, message, param: null, event_id: null },
  }),
};

/** Tokens of a Gemini Live `usageMetadata`, one per turn. */
export function geminiUsage(usage: Json): RealtimeUsage {
  const count = (details: unknown, modality: string): number =>
    Array.isArray(details)
      ? details
          .filter(isRecord)
          .filter((entry) => entry.modality === modality)
          .reduce((sum, entry) => sum + num(entry.tokenCount), 0)
      : 0;
  const audioIn = count(usage.promptTokensDetails, 'AUDIO');
  const imageIn =
    count(usage.promptTokensDetails, 'IMAGE') + count(usage.promptTokensDetails, 'VIDEO');
  const audioOut = count(usage.responseTokensDetails, 'AUDIO');
  return {
    ...emptyUsage(),
    audioIn,
    imageIn,
    textIn: Math.max(0, num(usage.promptTokenCount) - audioIn - imageIn),
    audioOut,
    textOut: Math.max(0, num(usage.responseTokenCount) - audioOut) + num(usage.thoughtsTokenCount),
  };
}

export const geminiLive: RealtimeDialect = {
  serves: (target) => target.authType === 'api_key' && target.endpointKey === 'google',
  url: (target) =>
    `${target.base.replace(/^http/, 'ws')}/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent`,
  fromClient: (event, target) =>
    isRecord(event.setup)
      ? { ...event, setup: { ...event.setup, model: `models/${target.model}` } }
      : event,
  opened: (event) => 'setupComplete' in event,
  turn: (event) =>
    isRecord(event.usageMetadata)
      ? { status: 'success', usage: geminiUsage(event.usageMetadata) }
      : null,
  error: (message, code) => ({ error: { code: 400, status: code, message } }),
};

interface RealtimePrice {
  provider: string;
  model: RegExp;
  /** USD per million tokens. */
  textIn?: number;
  audioIn?: number;
  imageIn?: number;
  cachedTextIn?: number;
  cachedAudioIn?: number;
  textOut?: number;
  audioOut?: number;
  perAudioMinute?: number;
}

/**
 * List prices by modality, which no catalog carries. Read on 2026-12-13: xAI
 * from docs.grok.com/developers/pricing, OpenAI and Gemini from LiteLLM's price
 * list. The first match wins.
 */
const PRICES: readonly RealtimePrice[] = [
  {
    provider: 'openai',
    model: /^gpt-realtime.*mini/i,
    textIn: 0.6,
    audioIn: 10,
    imageIn: 0.8,
    cachedTextIn: 0.06,
    cachedAudioIn: 0.3,
    textOut: 2.4,
    audioOut: 20,
  },
  { provider: 'openai', model: /^gpt-realtime-translate/i, perAudioMinute: 0.034 },
  { provider: 'openai', model: /^gpt-realtime-whisper/i, perAudioMinute: 0.017 },
  {
    provider: 'openai',
    model: /^gpt-realtime-2/i,
    textIn: 4,
    audioIn: 32,
    imageIn: 5,
    cachedTextIn: 0.4,
    cachedAudioIn: 0.4,
    textOut: 24,
    audioOut: 64,
  },
  {
    provider: 'openai',
    model: /^gpt-realtime/i,
    textIn: 4,
    audioIn: 32,
    imageIn: 5,
    cachedTextIn: 0.4,
    cachedAudioIn: 0.4,
    textOut: 16,
    audioOut: 64,
  },
  { provider: 'xai', model: /^grok-voice/i, perAudioMinute: 0.08 },
  {
    provider: 'google',
    model: /^gemini-2\.5-flash.*native-audio/i,
    textIn: 0.5,
    audioIn: 3,
    imageIn: 3,
    textOut: 2,
    audioOut: 12,
  },
  {
    provider: 'google',
    model: /live-translate/i,
    textIn: 3.5,
    audioIn: 3.5,
    textOut: 21,
    audioOut: 21,
  },
  { provider: 'google', model: /^gemini-3\.5-transcribe/i, textIn: 3.5, audioIn: 3.5, textOut: 21 },
  { provider: 'google', model: /^gemini-transcribe/i, textIn: 2.5, audioIn: 2.5, textOut: 15 },
  {
    provider: 'google',
    model: /live/i,
    textIn: 0.75,
    audioIn: 3,
    imageIn: 1,
    textOut: 4.5,
    audioOut: 12,
  },
];

/** Cost of one turn in USD, or null when no list price is known. */
export function realtimeCost(
  provider: string | null,
  model: string,
  usage: RealtimeUsage | null,
): number | null {
  const seed = servicePriceSeed(provider, model);
  const price: RealtimePrice | undefined =
    PRICES.find((entry) => entry.provider === provider && entry.model.test(model)) ??
    // Transcription models are priced like their file route.
    (seed && {
      ...seed,
      textIn: seed.perMillionInputTokens,
      audioIn: seed.perMillionInputTokens,
      textOut: seed.perMillionOutputTokens,
    });
  if (!price || !usage) return null;
  const tokens =
    usage.textIn * (price.textIn ?? 0) +
    usage.audioIn * (price.audioIn ?? 0) +
    usage.imageIn * (price.imageIn ?? price.textIn ?? 0) +
    usage.cachedTextIn * (price.cachedTextIn ?? price.textIn ?? 0) +
    usage.cachedAudioIn * (price.cachedAudioIn ?? price.audioIn ?? 0) +
    usage.textOut * (price.textOut ?? 0) +
    usage.audioOut * (price.audioOut ?? 0);
  const total = tokens / 1_000_000 + (usage.audioSeconds / 60) * (price.perAudioMinute ?? 0);
  return Math.round(total * 1e10) / 1e10;
}
