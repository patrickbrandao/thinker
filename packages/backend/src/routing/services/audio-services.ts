import type { ServiceDefinition, ServiceParseResult, ServiceRequest } from './service-types';
import { servicePriceSeed } from './service-price-seeds';
import { readGeminiUsage, readOpenAiUsage, round10, stringField } from './service-wire';

export interface UploadedAudio {
  buffer: Buffer;
  originalname?: string;
  mimetype?: string;
}

export interface AudioFileRequest extends ServiceRequest {
  file: UploadedAudio;
  /** Multipart text fields, `model` excluded. */
  fields: Record<string, unknown>;
}

export function parseAudioFileRequest(
  fields: Record<string, unknown>,
  file: UploadedAudio | undefined,
  modelOverride?: string,
): ServiceParseResult<AudioFileRequest> {
  if (!file) return { ok: false, message: 'A `file` part is required.' };
  const model = modelOverride ?? stringField(fields.model);
  if (!model) return { ok: false, message: '`model` is required.' };
  const rest: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(fields)) {
    if (key !== 'model' && value !== undefined) rest[key] = value;
  }
  return {
    ok: true,
    request: {
      model,
      stream: rest.stream === 'true' || rest.stream === true,
      file,
      fields: rest,
      params: {
        bytes: file.buffer.length,
        ...(typeof rest.response_format === 'string'
          ? { response_format: rest.response_format }
          : {}),
        ...(typeof rest.language === 'string' ? { language: rest.language } : {}),
      },
    },
  };
}

/** The multipart body of an OpenAI-shaped audio upload. */
export function audioForm(request: AudioFileRequest, model: string): FormData {
  const form = new FormData();
  // Cohere refuses a form whose fields come after the file.
  form.append('model', model);
  for (const [key, value] of Object.entries(request.fields)) {
    if (Array.isArray(value)) value.forEach((v) => form.append(key, String(v)));
    else form.append(key, String(value));
  }
  form.append(
    'file',
    new Blob([new Uint8Array(request.file.buffer)], {
      type: request.file.mimetype || 'application/octet-stream',
    }),
    request.file.originalname || 'audio',
  );
  return form;
}

/**
 * What an OpenAI-shaped audio answer bills: token usage (gpt-4o-transcribe),
 * or seconds of audio (`usage.seconds`, or `duration` in verbose JSON).
 */
export function readAudioUsage(json: unknown) {
  const body = json as {
    usage?: { type?: unknown; seconds?: unknown; prompt_audio_seconds?: unknown };
    duration?: unknown;
    model?: unknown;
  } | null;
  const { usage, reportedCostUsd } = readOpenAiUsage(json);
  const seconds =
    typeof body?.usage?.seconds === 'number'
      ? body.usage.seconds
      : typeof body?.duration === 'number'
        ? body.duration
        : // Mistral's name for it.
          typeof body?.usage?.prompt_audio_seconds === 'number'
          ? body.usage.prompt_audio_seconds
          : undefined;
  return {
    usage,
    reportedCostUsd,
    ...(seconds !== undefined && seconds >= 0
      ? { units: seconds, description: `${Math.round(seconds)} s of audio` }
      : {}),
    ...(typeof body?.model === 'string' ? { servedModel: body.model } : {}),
  };
}

/** Per-minute list price of an audio model, from the seconds the answer reported. */
export function audioMinuteCost(
  endpointKey: string | null,
  model: string,
  seconds: number | undefined,
): number | undefined {
  if (seconds === undefined) return undefined;
  const seed = servicePriceSeed(endpointKey, model);
  if (seed?.perAudioMinute === undefined) return undefined;
  return round10((seconds / 60) * seed.perAudioMinute);
}

/**
 * True when the caller takes the default `{ text }` answer, which carries no
 * duration: the provider is then asked for `verbose_json`, whose `duration`
 * prices the call, and the caller still gets `{ text }`.
 */
function wantsPlainJson(request: AudioFileRequest): boolean {
  const format = request.fields.response_format;
  return format === undefined || format === '' || format === 'json';
}

/** `POST /v1/audio/translations`: speech in any language to English text. */
export const audioTranslationsService: ServiceDefinition<AudioFileRequest> = {
  kind: 'audio_translations',
  label: 'audio translation',
  upstream(target, request) {
    if (target.format !== 'openai') return null;
    const upgraded = wantsPlainJson(request);
    const form = audioForm(
      upgraded
        ? { ...request, fields: { ...request.fields, response_format: 'verbose_json' } }
        : request,
      target.model,
    );
    return {
      url: `${target.apiRoot}/audio/translations`,
      body: form,
      ...(upgraded ? { dialect: 'verbose-upgrade' } : {}),
    };
  },
  read(json, ctx) {
    const outcome = readAudioUsage(json);
    if (ctx.upstream.dialect !== 'verbose-upgrade') return outcome;
    const text = (json as { text?: unknown } | null)?.text;
    return { ...outcome, clientBody: { text: typeof text === 'string' ? text : '' } };
  },
  cost(ctx) {
    if (ctx.outcome.usage?.inputTokens !== undefined) return undefined;
    return audioMinuteCost(ctx.target.endpointKey, ctx.target.model, ctx.outcome.units);
  },
};

/* ------------------------------------------------------------------ */
/* POST /v1/audio/transcriptions                                       */
/* ------------------------------------------------------------------ */

const TRANSCRIBE_PROMPT = 'Transcribe this audio verbatim. Output only the transcript.';

/**
 * A transcript from a provider with its own shape, in the shape the caller
 * asked for: `{ text, usage }`, plain text, verbose JSON, or the two events of
 * an OpenAI transcription stream.
 */
function transcriptOutcome(
  request: AudioFileRequest,
  text: string,
  seconds: number | undefined,
  language: string | undefined,
) {
  const usage =
    seconds !== undefined ? { usage: { type: 'duration', seconds: Math.round(seconds) } } : {};
  const format = request.fields.response_format;
  if (request.stream) {
    return {
      clientEvents: [
        { type: 'transcript.text.delta', delta: text },
        { type: 'transcript.text.done', text, ...usage },
      ],
    };
  }
  if (format === 'text') {
    return { clientBinary: { contentType: 'text/plain; charset=utf-8', body: Buffer.from(text) } };
  }
  if (format === 'verbose_json') {
    return {
      clientBody: {
        task: 'transcribe',
        text,
        ...(language ? { language } : {}),
        ...(seconds !== undefined ? { duration: seconds } : {}),
        ...usage,
      },
    };
  }
  return { clientBody: { text, ...usage } };
}

const secondsNote = (seconds: number | undefined) =>
  seconds !== undefined ? { units: seconds, description: `${Math.round(seconds)} s of audio` } : {};

/** `POST /v1/audio/transcriptions`: speech to text in the spoken language. */
export const transcriptionsService: ServiceDefinition<AudioFileRequest> = {
  kind: 'transcriptions',
  label: 'transcription',
  upstream(target, request) {
    const { file, fields } = request;
    const language = stringField(fields.language);
    switch (target.endpointKey) {
      case 'google': {
        const prompt = stringField(fields.prompt);
        return {
          url: `${target.base}/v1beta/models/${encodeURIComponent(target.model)}:generateContent`,
          body: JSON.stringify({
            contents: [
              {
                parts: [
                  {
                    inlineData: {
                      mimeType: file.mimetype || 'audio/wav',
                      data: file.buffer.toString('base64'),
                    },
                  },
                  { text: prompt ? `${TRANSCRIBE_PROMPT}\n\n${prompt}` : TRANSCRIBE_PROMPT },
                ],
              },
            ],
            generationConfig: { temperature: 0 },
          }),
          headers: { 'Content-Type': 'application/json' },
          dialect: 'gemini',
        };
      }
      case 'deepgram': {
        const query = new URLSearchParams({ model: target.model, smart_format: 'true' });
        if (language) query.set('language', language);
        else query.set('detect_language', 'true');
        return {
          url: `${target.base}/v1/listen?${query.toString()}`,
          body: file.buffer,
          headers: { 'Content-Type': file.mimetype || 'application/octet-stream' },
          dialect: 'deepgram',
        };
      }
      case 'elevenlabs': {
        const form = new FormData();
        form.append(
          'file',
          new Blob([new Uint8Array(file.buffer)], {
            type: file.mimetype || 'application/octet-stream',
          }),
          file.originalname || 'audio',
        );
        form.append('model_id', target.model);
        if (language) form.append('language_code', language);
        return { url: `${target.base}/v1/speech-to-text`, body: form, dialect: 'elevenlabs' };
      }
      default:
        if (target.format !== 'openai') return null;
        return {
          url: `${target.apiRoot}/audio/transcriptions`,
          body: audioForm(request, target.model),
        };
    }
  },
  read(json, ctx) {
    const { request, upstream } = ctx;
    if (upstream.dialect === 'gemini') {
      const parts = (
        json as { candidates?: { content?: { parts?: { text?: unknown }[] } }[] } | null
      )?.candidates?.[0]?.content?.parts;
      const text = (Array.isArray(parts) ? parts : [])
        .map((part) => (typeof part?.text === 'string' ? part.text : ''))
        .join('')
        .trim();
      return {
        usage: readGeminiUsage(json),
        ...transcriptOutcome(request, text, undefined, undefined),
      };
    }
    if (upstream.dialect === 'deepgram') {
      const body = json as {
        metadata?: { duration?: unknown; request_id?: unknown };
        results?: {
          channels?: { detected_language?: unknown; alternatives?: { transcript?: unknown }[] }[];
        };
      } | null;
      const channel = body?.results?.channels?.[0];
      const transcript = channel?.alternatives?.[0]?.transcript;
      const seconds =
        typeof body?.metadata?.duration === 'number' ? body.metadata.duration : undefined;
      return {
        ...secondsNote(seconds),
        ...(typeof body?.metadata?.request_id === 'string'
          ? { upstreamId: body.metadata.request_id }
          : {}),
        ...transcriptOutcome(
          request,
          typeof transcript === 'string' ? transcript : '',
          seconds,
          typeof channel?.detected_language === 'string' ? channel.detected_language : undefined,
        ),
      };
    }
    if (upstream.dialect === 'elevenlabs') {
      const body = json as {
        text?: unknown;
        language_code?: unknown;
        audio_duration_secs?: unknown;
        transcription_id?: unknown;
      } | null;
      const seconds =
        typeof body?.audio_duration_secs === 'number' ? body.audio_duration_secs : undefined;
      return {
        ...secondsNote(seconds),
        ...(typeof body?.transcription_id === 'string'
          ? { upstreamId: body.transcription_id }
          : {}),
        ...transcriptOutcome(
          request,
          typeof body?.text === 'string' ? body.text : '',
          seconds,
          typeof body?.language_code === 'string' ? body.language_code : undefined,
        ),
      };
    }
    return readAudioUsage(json);
  },
  streamEvent(json) {
    // OpenAI `stream: true`: `transcript.text.done` carries the usage.
    if (json.type !== 'transcript.text.done') return null;
    return { usage: readOpenAiUsage(json).usage };
  },
  cost(ctx) {
    // Per-minute list prices first: a duration answer has no priced tokens.
    const perMinute = audioMinuteCost(ctx.target.endpointKey, ctx.target.model, ctx.outcome.units);
    if (perMinute !== undefined) return perMinute;
    return undefined;
  },
};
