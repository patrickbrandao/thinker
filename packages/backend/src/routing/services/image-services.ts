import type {
  ServiceDefinition,
  ServiceOutcome,
  ServiceParseResult,
  ServiceRequest,
} from './service-types';
import { servicePriceSeed } from './service-price-seeds';
import {
  isPlainObject,
  readGeminiUsage,
  readOpenAiUsage,
  round10,
  stringField,
} from './service-wire';

/* ------------------------------------------------------------------ */
/* POST /v1/images/generations and /v1/images/edits (OpenAI shape)     */
/* ------------------------------------------------------------------ */

export interface UploadedImage {
  buffer: Buffer;
  originalname?: string;
  mimetype?: string;
}

export interface ImagesRequest extends ServiceRequest {
  /** JSON fields (generations) or multipart text fields (edits), `model` included. */
  body: Record<string, unknown>;
  prompt: string;
  /** Source images of an edit; empty for a generation. */
  images: UploadedImage[];
  mask: UploadedImage | undefined;
  edit: boolean;
}

const MAX_PROMPT_CHARS = 32_000;
const MAX_EDIT_IMAGES = 16;

function imagesRequest(
  body: Record<string, unknown>,
  images: UploadedImage[],
  mask: UploadedImage | undefined,
  edit: boolean,
  modelOverride?: string,
): ServiceParseResult<ImagesRequest> {
  const model = modelOverride ?? stringField(body.model);
  if (!model) return { ok: false, message: '`model` is required.' };
  const prompt = typeof body.prompt === 'string' ? body.prompt : '';
  if (!prompt.trim()) return { ok: false, message: '`prompt` must be a non-empty string.' };
  if (prompt.length > MAX_PROMPT_CHARS) {
    return { ok: false, message: `\`prompt\` is limited to ${MAX_PROMPT_CHARS} characters.` };
  }
  const n = Number(body.n);
  return {
    ok: true,
    request: {
      model,
      stream: body.stream === true || body.stream === 'true',
      body,
      prompt,
      images,
      mask,
      edit,
      params: {
        ...(Number.isFinite(n) && n > 0 ? { n } : {}),
        ...(typeof body.size === 'string' ? { size: body.size } : {}),
        ...(typeof body.quality === 'string' ? { quality: body.quality } : {}),
        ...(edit ? { images: images.length } : {}),
      },
    },
  };
}

export function parseImageGenerationRequest(
  raw: unknown,
  modelOverride?: string,
): ServiceParseResult<ImagesRequest> {
  if (!isPlainObject(raw)) return { ok: false, message: 'The body must be a JSON object.' };
  return imagesRequest(raw, [], undefined, false, modelOverride);
}

export function parseImageEditRequest(
  fields: Record<string, unknown>,
  images: UploadedImage[],
  mask: UploadedImage | undefined,
  modelOverride?: string,
): ServiceParseResult<ImagesRequest> {
  if (images.length === 0) return { ok: false, message: 'An `image` part is required.' };
  if (images.length > MAX_EDIT_IMAGES) {
    return { ok: false, message: `At most ${MAX_EDIT_IMAGES} images are accepted.` };
  }
  return imagesRequest(fields, images, mask, true, modelOverride);
}

const jsonHeaders = { 'Content-Type': 'application/json' };

const dataUrl = (image: UploadedImage): string =>
  `data:${image.mimetype || 'image/png'};base64,${image.buffer.toString('base64')}`;

const blobOf = (image: UploadedImage): Blob =>
  new Blob([new Uint8Array(image.buffer)], { type: image.mimetype || 'image/png' });

/** Gemini takes an aspect ratio, not pixels: the closest one to an OpenAI `size`. */
const GEMINI_RATIOS: [string, number][] = [
  ['1:1', 1],
  ['3:2', 3 / 2],
  ['2:3', 2 / 3],
  ['4:3', 4 / 3],
  ['3:4', 3 / 4],
  ['16:9', 16 / 9],
  ['9:16', 9 / 16],
];

export function geminiAspectRatio(size: unknown): string | undefined {
  if (typeof size !== 'string') return undefined;
  if (/^\d+:\d+$/.test(size)) return size;
  const match = /^(\d+)x(\d+)$/.exec(size);
  if (!match) return undefined;
  const ratio = Number(match[1]) / Number(match[2]);
  if (!Number.isFinite(ratio) || ratio <= 0) return undefined;
  return GEMINI_RATIOS.reduce((best, entry) =>
    Math.abs(entry[1] - ratio) < Math.abs(best[1] - ratio) ? entry : best,
  )[0];
}

/** xAI bills in ticks of 1e-10 USD (`usage.cost_in_usd_ticks`). */
function xaiReportedCost(json: unknown): number | undefined {
  const ticks = (json as { usage?: { cost_in_usd_ticks?: unknown } } | null)?.usage
    ?.cost_in_usd_ticks;
  return typeof ticks === 'number' && ticks >= 0 ? ticks / 1e10 : undefined;
}

function imageCount(json: unknown): number | undefined {
  const data = (json as { data?: unknown } | null)?.data;
  return Array.isArray(data) ? data.length : undefined;
}

function readImages(json: unknown, dialect: string | undefined): ServiceOutcome {
  if (dialect === 'gemini') {
    const parts = (
      json as {
        candidates?: {
          content?: { parts?: { inlineData?: { mimeType?: unknown; data?: unknown } }[] };
        }[];
      } | null
    )?.candidates?.[0]?.content?.parts;
    const data = (Array.isArray(parts) ? parts : [])
      .map((part) => part?.inlineData)
      .filter(
        (inline): inline is { mimeType?: unknown; data: string } =>
          typeof inline?.data === 'string',
      )
      .map((inline) => ({
        b64_json: inline.data,
        ...(typeof inline.mimeType === 'string' ? { mime_type: inline.mimeType } : {}),
      }));
    const usage = readGeminiUsage(json);
    return {
      usage,
      units: data.length,
      description: `${data.length} image(s)`,
      clientBody: {
        created: Math.floor(Date.now() / 1000),
        data,
        usage: {
          input_tokens: usage.inputTokens ?? 0,
          output_tokens: usage.outputTokens ?? 0,
          total_tokens: (usage.inputTokens ?? 0) + (usage.outputTokens ?? 0),
        },
      },
    };
  }
  const { usage, reportedCostUsd } = readOpenAiUsage(json);
  const count = imageCount(json);
  return {
    usage,
    reportedCostUsd: xaiReportedCost(json) ?? reportedCostUsd,
    ...(count !== undefined ? { units: count, description: `${count} image(s)` } : {}),
  };
}

export const imagesService: ServiceDefinition<ImagesRequest> = {
  kind: 'images',
  label: 'image generation',
  timeoutMs: 600_000,
  upstream(target, request) {
    const { body, prompt, images, mask, edit } = request;
    if (target.endpointKey === 'google') {
      const aspectRatio = geminiAspectRatio(body.size);
      return {
        url: `${target.base}/v1beta/models/${encodeURIComponent(target.model)}:generateContent`,
        body: JSON.stringify({
          contents: [
            {
              parts: [
                ...images.map((image) => ({
                  inlineData: {
                    mimeType: image.mimetype || 'image/png',
                    data: image.buffer.toString('base64'),
                  },
                })),
                { text: prompt },
              ],
            },
          ],
          generationConfig: {
            responseModalities: ['IMAGE'],
            ...(aspectRatio ? { imageConfig: { aspectRatio } } : {}),
          },
        }),
        headers: jsonHeaders,
        dialect: 'gemini',
      };
    }
    if (target.format !== 'openai') return null;
    if (!edit) {
      return {
        url: `${target.apiRoot}/images/generations`,
        body: JSON.stringify({ ...body, model: target.model }),
        headers: jsonHeaders,
      };
    }
    // xAI edits take JSON with the image as a data URL, not a multipart upload.
    if (target.endpointKey === 'xai') {
      const sources = images.map((image) => ({ url: dataUrl(image), type: 'image_url' }));
      return {
        url: `${target.apiRoot}/images/edits`,
        body: JSON.stringify({
          model: target.model,
          prompt,
          ...(sources.length === 1 ? { image: sources[0] } : { images: sources }),
          ...(body.n !== undefined ? { n: Number(body.n) } : {}),
          ...(stringField(body.response_format) ? { response_format: body.response_format } : {}),
          ...(stringField(body.aspect_ratio) ? { aspect_ratio: body.aspect_ratio } : {}),
        }),
        headers: jsonHeaders,
      };
    }
    const form = new FormData();
    const field = images.length > 1 ? 'image[]' : 'image';
    images.forEach((image, i) =>
      form.append(field, blobOf(image), image.originalname || `image-${i}.png`),
    );
    if (mask) form.append('mask', blobOf(mask), mask.originalname || 'mask.png');
    for (const [key, value] of Object.entries(body)) {
      if (key === 'model' || value === undefined || value === null) continue;
      form.append(key, String(value));
    }
    form.append('model', target.model);
    return { url: `${target.apiRoot}/images/edits`, body: form };
  },
  read(json, ctx) {
    return readImages(json, ctx.upstream.dialect);
  },
  streamEvent(json) {
    // OpenAI `stream: true`: the completed event carries the token usage.
    if (!isPlainObject(json.usage)) return null;
    return { usage: readOpenAiUsage(json).usage };
  },
  cost(ctx) {
    // A per-image list price beats token arithmetic: catalogs price these
    // models' text tokens, not their image output.
    const seed = servicePriceSeed(ctx.target.endpointKey, ctx.target.model);
    if (seed?.perImage !== undefined) return round10((ctx.outcome.units ?? 1) * seed.perImage);
    return undefined;
  },
};
