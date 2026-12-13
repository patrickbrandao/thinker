import type { ServiceDefinition, ServiceParseResult, ServiceRequest } from './service-types';
import { servicePriceSeed } from './service-price-seeds';
import { readOpenAiUsage, round10, stringField } from './service-wire';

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
  form.append(
    'file',
    new Blob([new Uint8Array(request.file.buffer)], {
      type: request.file.mimetype || 'application/octet-stream',
    }),
    request.file.originalname || 'audio',
  );
  for (const [key, value] of Object.entries(request.fields)) {
    if (Array.isArray(value)) value.forEach((v) => form.append(key, String(v)));
    else form.append(key, String(value));
  }
  form.append('model', model);
  return form;
}

/**
 * What an OpenAI-shaped audio answer bills: token usage (gpt-4o-transcribe),
 * or seconds of audio (`usage.seconds`, or `duration` in verbose JSON).
 */
export function readAudioUsage(json: unknown) {
  const body = json as {
    usage?: { type?: unknown; seconds?: unknown };
    duration?: unknown;
    model?: unknown;
  } | null;
  const { usage, reportedCostUsd } = readOpenAiUsage(json);
  const seconds =
    typeof body?.usage?.seconds === 'number'
      ? body.usage.seconds
      : typeof body?.duration === 'number'
        ? body.duration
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
