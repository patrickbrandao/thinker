import type {
  ServiceDefinition,
  ServiceParseResult,
  ServiceRequest,
  ServiceTarget,
} from './service-types';
import { servicePriceSeed } from './service-price-seeds';
import { isPlainObject, pick, readOpenAiUsage, round10, stringField } from './service-wire';

/* ------------------------------------------------------------------ */
/* POST /v1/completions                                                */
/* ------------------------------------------------------------------ */

export interface CompletionsRequest extends ServiceRequest {
  body: Record<string, unknown>;
}

export function parseCompletionsRequest(raw: unknown): ServiceParseResult<CompletionsRequest> {
  if (!isPlainObject(raw)) return { ok: false, message: 'The request body must be a JSON object.' };
  const model = stringField(raw.model);
  if (!model) return { ok: false, message: '`model` is required.' };
  const prompt = raw.prompt;
  if (typeof prompt !== 'string' && !Array.isArray(prompt)) {
    return { ok: false, message: '`prompt` is required (a string or an array).' };
  }
  return {
    ok: true,
    request: {
      model,
      stream: raw.stream === true,
      body: raw,
      params: {
        ...pick(raw, ['max_tokens', 'temperature', 'top_p', 'n', 'stream']),
        ...(raw.suffix !== undefined && raw.suffix !== null ? { suffix: true } : {}),
      },
    },
  };
}

/** Fields Mistral's FIM route takes; it rejects the rest of a Completions body. */
const MISTRAL_FIM_FIELDS = [
  'prompt',
  'suffix',
  'temperature',
  'top_p',
  'max_tokens',
  'min_tokens',
  'stream',
  'stop',
] as const;

/** Mistral answers FIM in the chat shape; callers of `/v1/completions` read `text`. */
function fimToTextCompletion(json: Record<string, unknown>, streaming: boolean): unknown {
  const choices = Array.isArray(json.choices) ? json.choices : [];
  return {
    ...json,
    object: 'text_completion',
    choices: choices.map((choice) => {
      if (!isPlainObject(choice)) return choice;
      const { message, delta, ...rest } = choice;
      const source = streaming ? delta : message;
      const content = isPlainObject(source) ? source.content : undefined;
      return { ...rest, text: typeof content === 'string' ? content : '' };
    }),
  };
}

/**
 * Text completions and fill-in-the-middle, only where the provider has a real
 * route for them: OpenAI-compatible `/completions`, Mistral `/fim/completions`
 * and DeepSeek's beta FIM. Never emulated through chat.
 */
export const completionsService: ServiceDefinition<CompletionsRequest> = {
  kind: 'completions',
  label: 'text completions',
  upstream(target: ServiceTarget, request) {
    if (target.format !== 'openai') return null;
    if (target.endpointKey === 'mistral') {
      const body: Record<string, unknown> = {
        ...pick(request.body, MISTRAL_FIM_FIELDS),
        model: target.model,
      };
      if (Array.isArray(body.prompt)) body.prompt = body.prompt.join('');
      if (request.body.seed !== undefined) body.random_seed = request.body.seed;
      return {
        url: `${target.apiRoot}/fim/completions`,
        body: JSON.stringify(body),
        dialect: 'mistral-fim',
      };
    }
    const body: Record<string, unknown> = { ...request.body, model: target.model };
    // Ask for the final usage chunk where the endpoint is known to send one.
    if (request.stream && target.streamUsage && body.stream_options === undefined) {
      body.stream_options = { include_usage: true };
    }
    const url =
      target.endpointKey === 'deepseek'
        ? `${target.base}/beta/completions`
        : `${target.apiRoot}/completions`;
    return { url, body: JSON.stringify(body) };
  },
  read(json, ctx) {
    const { usage, reportedCostUsd } = readOpenAiUsage(json);
    const body = json as { id?: unknown; model?: unknown };
    return {
      usage,
      reportedCostUsd,
      ...(typeof body.id === 'string' ? { upstreamId: body.id } : {}),
      ...(typeof body.model === 'string' ? { servedModel: body.model } : {}),
      ...(ctx.upstream.dialect === 'mistral-fim' && isPlainObject(json)
        ? { clientBody: fimToTextCompletion(json, false) }
        : {}),
    };
  },
  streamEvent(json, ctx) {
    const { usage, reportedCostUsd } = readOpenAiUsage(json);
    return {
      usage,
      ...(reportedCostUsd !== null ? { reportedCostUsd } : {}),
      ...(ctx.upstream.dialect === 'mistral-fim'
        ? { client: fimToTextCompletion(json, true) }
        : {}),
    };
  },
};

/* ------------------------------------------------------------------ */
/* POST /v1/moderations                                                */
/* ------------------------------------------------------------------ */

export interface ModerationsRequest extends ServiceRequest {
  body: Record<string, unknown>;
}

/** OpenAI's own default when a moderation request names no model. */
export const DEFAULT_MODERATION_MODEL = 'omni-moderation-latest';

export function parseModerationsRequest(raw: unknown): ServiceParseResult<ModerationsRequest> {
  if (!isPlainObject(raw)) return { ok: false, message: 'The request body must be a JSON object.' };
  const input = raw.input;
  if (typeof input !== 'string' && !Array.isArray(input)) {
    return { ok: false, message: '`input` is required (a string or an array).' };
  }
  return {
    ok: true,
    request: {
      model: stringField(raw.model) ?? DEFAULT_MODERATION_MODEL,
      stream: false,
      body: raw,
      params: { inputs: Array.isArray(input) ? input.length : 1 },
    },
  };
}

/** Mistral answers categories without OpenAI's `flagged` summary. */
function withFlagged(json: Record<string, unknown>): Record<string, unknown> {
  if (!Array.isArray(json.results)) return json;
  let changed = false;
  const results = json.results.map((result) => {
    if (!isPlainObject(result) || typeof result.flagged === 'boolean') return result;
    const categories = isPlainObject(result.categories) ? result.categories : {};
    changed = true;
    return { flagged: Object.values(categories).some((v) => v === true), ...result };
  });
  return changed ? { ...json, results } : json;
}

export const moderationsService: ServiceDefinition<ModerationsRequest> = {
  kind: 'moderations',
  label: 'moderation',
  timeoutMs: 60_000,
  upstream(target, request) {
    if (target.format !== 'openai') return null;
    return {
      url: `${target.apiRoot}/moderations`,
      body: JSON.stringify({ ...request.body, model: target.model }),
    };
  },
  read(json) {
    const { usage, reportedCostUsd } = readOpenAiUsage(json);
    const body = json as { id?: unknown; model?: unknown };
    const client = isPlainObject(json) ? withFlagged(json) : json;
    return {
      usage,
      reportedCostUsd,
      ...(typeof body.id === 'string' ? { upstreamId: body.id } : {}),
      ...(typeof body.model === 'string' ? { servedModel: body.model } : {}),
      ...(client !== json ? { clientBody: client } : {}),
    };
  },
  cost(ctx) {
    // OpenAI's moderation endpoint is free of charge.
    if (ctx.target.endpointKey === 'openai') return 0;
    return undefined;
  },
};

/* ------------------------------------------------------------------ */
/* POST /v1/ocr (Mistral OCR shape)                                    */
/* ------------------------------------------------------------------ */

export interface OcrRequest extends ServiceRequest {
  body: Record<string, unknown>;
}

export function parseOcrRequest(raw: unknown): ServiceParseResult<OcrRequest> {
  if (!isPlainObject(raw)) return { ok: false, message: 'The request body must be a JSON object.' };
  const model = stringField(raw.model);
  if (!model) return { ok: false, message: '`model` is required.' };
  const document = raw.document;
  if (!isPlainObject(document) || typeof document.type !== 'string') {
    return {
      ok: false,
      message: '`document` is required (`document_url`, `image_url` or `file`).',
    };
  }
  return {
    ok: true,
    request: {
      model,
      stream: false,
      body: raw,
      params: {
        document_type: document.type,
        ...(Array.isArray(raw.pages) ? { pages: raw.pages.length } : {}),
        ...(raw.include_image_base64 === true ? { include_image_base64: true } : {}),
        ...(raw.document_annotation_format !== undefined || raw.bbox_annotation_format !== undefined
          ? { annotations: true }
          : {}),
      },
    },
  };
}

function pagesProcessed(json: unknown): number | undefined {
  const info = (json as { usage_info?: { pages_processed?: unknown } } | null)?.usage_info;
  const pages = info?.pages_processed;
  return typeof pages === 'number' && pages >= 0 ? pages : undefined;
}

/**
 * OCR in Mistral's shape: Mistral itself, and custom OpenAI-format endpoints
 * that serve the same `/v1/ocr` route (another gateway, a self-hosted OCR).
 */
export const ocrService: ServiceDefinition<OcrRequest> = {
  kind: 'ocr',
  label: 'OCR',
  upstream(target, request) {
    if (target.format !== 'openai') return null;
    if (target.endpointKey !== 'mistral' && !target.custom) return null;
    return {
      url: `${target.apiRoot}/ocr`,
      body: JSON.stringify({ ...request.body, model: target.model }),
    };
  },
  read(json) {
    const pages = pagesProcessed(json);
    const model = (json as { model?: unknown } | null)?.model;
    return {
      ...(typeof model === 'string' ? { servedModel: model } : {}),
      ...(pages !== undefined ? { units: pages, description: `${pages} page(s)` } : {}),
    };
  },
  cost(ctx) {
    const pages = ctx.outcome.units;
    if (pages === undefined) return undefined;
    const seed = servicePriceSeed(ctx.target.endpointKey, ctx.target.model);
    if (seed?.perPage === undefined) return undefined;
    const rate =
      ctx.request.params.annotations === true && seed.perAnnotatedPage !== undefined
        ? seed.perAnnotatedPage
        : seed.perPage;
    return round10(pages * rate);
  },
};

/* ------------------------------------------------------------------ */
/* POST /v1/classify and /v1/segment (Jina shape)                      */
/* ------------------------------------------------------------------ */

export interface JsonServiceRequest extends ServiceRequest {
  body: Record<string, unknown>;
}

export function parseClassifyRequest(raw: unknown): ServiceParseResult<JsonServiceRequest> {
  if (!isPlainObject(raw)) return { ok: false, message: 'The body must be a JSON object.' };
  const model = stringField(raw.model);
  if (!model) return { ok: false, message: '`model` is required.' };
  if (!Array.isArray(raw.input) || raw.input.length === 0) {
    return { ok: false, message: '`input` must be a non-empty array.' };
  }
  if (!Array.isArray(raw.labels) || raw.labels.length === 0) {
    return { ok: false, message: '`labels` must be a non-empty array.' };
  }
  return {
    ok: true,
    request: {
      model,
      stream: false,
      body: raw,
      params: { inputs: raw.input.length, labels: raw.labels.length },
    },
  };
}

/** Jina's segmenter needs no model; routing does, so it defaults to Jina's. */
export const DEFAULT_SEGMENT_MODEL = 'jina/segmenter';

export function parseSegmentRequest(raw: unknown): ServiceParseResult<JsonServiceRequest> {
  if (!isPlainObject(raw)) return { ok: false, message: 'The body must be a JSON object.' };
  if (typeof raw.content !== 'string' || !raw.content) {
    return { ok: false, message: '`content` must be a non-empty string.' };
  }
  return {
    ok: true,
    request: {
      model: stringField(raw.model) ?? DEFAULT_SEGMENT_MODEL,
      stream: false,
      body: raw,
      params: { characters: raw.content.length },
    },
  };
}

function jinaStyleService(
  kind: 'classify' | 'segment',
  label: string,
): ServiceDefinition<JsonServiceRequest> {
  return {
    kind,
    label,
    upstream(target, request) {
      // Jina's own API, or a custom OpenAI-compatible server that mirrors it.
      if (target.endpointKey !== 'jina' && !target.custom) return null;
      if (target.format !== 'openai') return null;
      const { model: _model, ...rest } = request.body;
      return {
        url: `${target.apiRoot}/${kind}`,
        // The segmenter takes no `model`; classification does.
        body: JSON.stringify(kind === 'segment' ? rest : { ...rest, model: target.model }),
        headers: { 'Content-Type': 'application/json' },
      };
    },
    read(json) {
      const { usage, reportedCostUsd } = readOpenAiUsage(json);
      const tokens = (json as { usage?: { tokens?: unknown } } | null)?.usage?.tokens;
      return {
        usage:
          usage.inputTokens === undefined && typeof tokens === 'number'
            ? { inputTokens: tokens }
            : usage,
        reportedCostUsd,
      };
    },
  };
}

export const classifyService = jinaStyleService('classify', 'classification');
export const segmentService = jinaStyleService('segment', 'segmentation');
