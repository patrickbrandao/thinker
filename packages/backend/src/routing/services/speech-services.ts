import type { ServiceDefinition, ServiceParseResult, ServiceRequest } from './service-types';
import { servicePriceSeed } from './service-price-seeds';
import {
  isPlainObject,
  readGeminiUsage,
  readOpenAiUsage,
  round10,
  stringField,
} from './service-wire';

/* ------------------------------------------------------------------ */
/* POST /v1/audio/speech (OpenAI shape)                                */
/* ------------------------------------------------------------------ */

export interface SpeechRequest extends ServiceRequest {
  body: Record<string, unknown>;
  input: string;
  voice: string | undefined;
  /** `mp3` (default), `opus`, `aac`, `flac`, `wav` or `pcm`. */
  format: string;
}

const SPEECH_FORMATS = new Set(['mp3', 'opus', 'aac', 'flac', 'wav', 'pcm']);
/** OpenAI caps `input` at 4096 characters; other providers take more. */
const MAX_SPEECH_INPUT_CHARS = 100_000;

export function parseSpeechRequest(
  raw: unknown,
  modelOverride?: string,
): ServiceParseResult<SpeechRequest> {
  if (!isPlainObject(raw)) return { ok: false, message: 'The body must be a JSON object.' };
  const model = modelOverride ?? stringField(raw.model);
  if (!model) return { ok: false, message: '`model` is required.' };
  if (typeof raw.input !== 'string' || raw.input.length === 0) {
    return { ok: false, message: '`input` must be a non-empty string.' };
  }
  if (raw.input.length > MAX_SPEECH_INPUT_CHARS) {
    return { ok: false, message: `\`input\` is limited to ${MAX_SPEECH_INPUT_CHARS} characters.` };
  }
  const voice =
    typeof raw.voice === 'string'
      ? stringField(raw.voice)
      : isPlainObject(raw.voice)
        ? stringField(raw.voice.id)
        : undefined;
  const format = stringField(raw.response_format)?.toLowerCase() ?? 'mp3';
  if (!SPEECH_FORMATS.has(format)) {
    return { ok: false, message: '`response_format` must be mp3, opus, aac, flac, wav or pcm.' };
  }
  return {
    ok: true,
    request: {
      model,
      stream: raw.stream_format === 'sse',
      body: raw,
      input: raw.input,
      voice,
      format,
      params: {
        characters: raw.input.length,
        response_format: format,
        ...(voice ? { voice } : {}),
        ...(typeof raw.speed === 'number' ? { speed: raw.speed } : {}),
      },
    },
  };
}

const FORMAT_MIME: Record<string, string> = {
  mp3: 'audio/mpeg',
  opus: 'audio/ogg',
  aac: 'audio/aac',
  flac: 'audio/flac',
  wav: 'audio/wav',
  pcm: 'audio/pcm',
};

export function speechMimeType(format: string): string {
  return FORMAT_MIME[format] ?? 'audio/mpeg';
}

/** OpenAI voice names, which other providers do not have. */
const OPENAI_VOICES = new Set([
  'alloy',
  'ash',
  'ballad',
  'cedar',
  'coral',
  'echo',
  'fable',
  'marin',
  'nova',
  'onyx',
  'sage',
  'shimmer',
  'verse',
]);

/** The caller's voice when it is the provider's own, else the provider default. */
function providerVoice(voice: string | undefined, fallback: string): string {
  return voice && !OPENAI_VOICES.has(voice.toLowerCase()) ? voice : fallback;
}

/** A 16-bit mono PCM stream wrapped in a WAV container. */
export function pcmToWav(pcm: Buffer, sampleRate: number, channels = 1): Buffer {
  const header = Buffer.alloc(44);
  const byteRate = sampleRate * channels * 2;
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(channels * 2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

const ELEVENLABS_FORMAT: Record<string, string> = {
  mp3: 'mp3_44100_128',
  opus: 'opus_48000_96',
  pcm: 'pcm_24000',
  // `wav_44100` needs the Pro tier (api-elevenlabs).
  wav: 'wav_24000',
};
/** ElevenLabs "George", one of its default library voices. */
const ELEVENLABS_DEFAULT_VOICE = 'JBFqnCBsd6RMkjVDRZzb';

/** A neutral voice of Mistral's preset library. */
const MISTRAL_DEFAULT_VOICE = 'en_paul_neutral';

const DEEPGRAM_ENCODING: Record<string, string> = {
  mp3: 'mp3',
  opus: 'opus',
  aac: 'aac',
  flac: 'flac',
  wav: 'linear16',
  pcm: 'linear16',
};

/** Gemini answers 16-bit PCM; the rate comes in the mime (`...;rate=24000`). */
function geminiAudio(json: unknown): { pcm: Buffer; rate: number } | null {
  const parts = (
    json as {
      candidates?: {
        content?: { parts?: { inlineData?: { mimeType?: unknown; data?: unknown } }[] };
      }[];
    } | null
  )?.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) return null;
  const chunks: Buffer[] = [];
  let rate = 24_000;
  for (const part of parts) {
    const data = part?.inlineData?.data;
    if (typeof data !== 'string') continue;
    chunks.push(Buffer.from(data, 'base64'));
    const match = /rate=(\d+)/.exec(String(part.inlineData?.mimeType ?? ''));
    if (match) rate = Number(match[1]);
  }
  return chunks.length > 0 ? { pcm: Buffer.concat(chunks), rate } : null;
}

export const speechService: ServiceDefinition<SpeechRequest> = {
  kind: 'speech',
  label: 'speech',
  upstream(target, request) {
    const { body, input, voice, format } = request;
    switch (target.endpointKey) {
      case 'google': {
        const instructions = stringField(body.instructions);
        return {
          url: `${target.base}/v1beta/models/${encodeURIComponent(target.model)}:generateContent`,
          body: JSON.stringify({
            contents: [{ parts: [{ text: instructions ? `${instructions}\n\n${input}` : input }] }],
            generationConfig: {
              responseModalities: ['AUDIO'],
              speechConfig: {
                voiceConfig: { prebuiltVoiceConfig: { voiceName: providerVoice(voice, 'Kore') } },
              },
            },
          }),
          headers: { 'Content-Type': 'application/json' },
          dialect: 'gemini',
        };
      }
      case 'xai':
        return {
          url: `${target.base}/v1/tts`,
          body: JSON.stringify({
            text: input,
            voice_id: providerVoice(voice, 'ara'),
            language: stringField(body.language) ?? 'auto',
          }),
          headers: { 'Content-Type': 'application/json' },
          dialect: 'xai',
        };
      case 'elevenlabs': {
        const outputFormat = ELEVENLABS_FORMAT[format] ?? ELEVENLABS_FORMAT.mp3;
        const voiceId = providerVoice(voice, ELEVENLABS_DEFAULT_VOICE);
        return {
          url: `${target.base}/v1/text-to-speech/${encodeURIComponent(voiceId)}?output_format=${outputFormat}`,
          body: JSON.stringify({
            text: input,
            model_id: target.model,
            ...(typeof body.speed === 'number' ? { voice_settings: { speed: body.speed } } : {}),
            ...(stringField(body.language) ? { language_code: stringField(body.language) } : {}),
          }),
          headers: { 'Content-Type': 'application/json' },
          dialect: 'elevenlabs',
        };
      }
      case 'deepgram': {
        const query = new URLSearchParams({ model: target.model });
        query.set('encoding', DEEPGRAM_ENCODING[format] ?? 'mp3');
        if (format === 'wav') query.set('container', 'wav');
        if (format === 'pcm') query.set('container', 'none');
        return {
          url: `${target.base}/v1/speak?${query.toString()}`,
          body: JSON.stringify({ text: input }),
          headers: { 'Content-Type': 'application/json' },
          dialect: 'deepgram',
        };
      }
      case 'mistral':
        // Mistral has its own voices and answers `{ audio_data }` in base64.
        return {
          url: `${target.apiRoot}/audio/speech`,
          body: JSON.stringify({
            ...body,
            model: target.model,
            ...(body.ref_audio === undefined
              ? { voice: providerVoice(voice, MISTRAL_DEFAULT_VOICE) }
              : {}),
          }),
          headers: { 'Content-Type': 'application/json' },
          dialect: 'mistral',
        };
      default:
        if (target.format !== 'openai') return null;
        return {
          url: `${target.apiRoot}/audio/speech`,
          body: JSON.stringify({ ...body, model: target.model }),
          headers: { 'Content-Type': 'application/json' },
        };
    }
  },
  read(json, ctx) {
    if (ctx.upstream.dialect === 'mistral') {
      const data = (json as { audio_data?: unknown } | null)?.audio_data;
      const characters = ctx.request.input.length;
      return {
        units: characters,
        description: `${characters} character(s)`,
        ...(typeof data === 'string'
          ? {
              clientBinary: {
                contentType: speechMimeType(ctx.request.format),
                body: Buffer.from(data, 'base64'),
              },
            }
          : {}),
      };
    }
    if (ctx.upstream.dialect !== 'gemini') return {};
    const audio = geminiAudio(json);
    const usage = readGeminiUsage(json);
    if (!audio) return { usage };
    const raw = ctx.request.format === 'pcm';
    return {
      usage,
      units: ctx.request.input.length,
      description: `${ctx.request.input.length} character(s)`,
      clientBinary: {
        contentType: raw ? `audio/L16;codec=pcm;rate=${audio.rate}` : 'audio/wav',
        body: raw ? audio.pcm : pcmToWav(audio.pcm, audio.rate),
      },
    };
  },
  streamEvent(json) {
    // OpenAI `stream_format: "sse"`: the last event carries the token usage.
    if (json.type !== 'speech.audio.done') return null;
    return { usage: readOpenAiUsage(json).usage };
  },
  readBinary(ctx) {
    // ElevenLabs' `character-cost` header counts plan credits, not characters.
    const characters = ctx.request.input.length;
    return { units: characters, description: `${characters} character(s)` };
  },
  cost(ctx) {
    if (ctx.outcome.usage?.inputTokens !== undefined) return undefined;
    const seed = servicePriceSeed(ctx.target.endpointKey, ctx.target.model);
    if (seed?.perCharacter === undefined) return undefined;
    return round10((ctx.outcome.units ?? ctx.request.input.length) * seed.perCharacter);
  },
};
