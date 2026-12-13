import type { ServiceDefinition, ServiceParseResult, ServiceRequest } from './service-types';
import { isPlainObject, readOpenAiUsage, stringField } from './service-wire';

/* ------------------------------------------------------------------ */
/* POST /v1/embeddings (OpenAI shape)                                  */
/* ------------------------------------------------------------------ */

export interface EmbeddingsRequest extends ServiceRequest {
  body: Record<string, unknown>;
  /** The inputs as text, or null when they are token arrays. */
  texts: string[] | null;
  base64: boolean;
  dimensions: number | undefined;
}

const MAX_EMBEDDING_INPUTS = 2048;

export function parseEmbeddingsRequest(
  raw: unknown,
  modelOverride?: string,
): ServiceParseResult<EmbeddingsRequest> {
  if (!isPlainObject(raw)) return { ok: false, message: 'The body must be a JSON object.' };
  const model = modelOverride ?? stringField(raw.model);
  if (!model) return { ok: false, message: '`model` is required.' };
  const input = raw.input;
  let texts: string[] | null = null;
  let count = 1;
  if (typeof input === 'string') {
    texts = [input];
  } else if (Array.isArray(input) && input.length > 0) {
    if (input.every((item) => typeof item === 'string')) texts = input as string[];
    count = typeof input[0] === 'number' ? 1 : input.length;
  } else {
    return { ok: false, message: '`input` must be a string or a non-empty array.' };
  }
  if (count > MAX_EMBEDDING_INPUTS) {
    return { ok: false, message: `\`input\` is limited to ${MAX_EMBEDDING_INPUTS} items.` };
  }
  const dimensions =
    typeof raw.dimensions === 'number' && raw.dimensions > 0 ? raw.dimensions : undefined;
  return {
    ok: true,
    request: {
      model,
      stream: false,
      body: raw,
      texts,
      base64: raw.encoding_format === 'base64',
      dimensions,
      params: {
        inputs: count,
        ...(dimensions ? { dimensions } : {}),
        ...(typeof raw.encoding_format === 'string'
          ? { encoding_format: raw.encoding_format }
          : {}),
      },
    },
  };
}

/** A vector the way `encoding_format: "base64"` carries it: little-endian float32. */
export function embeddingToBase64(values: readonly number[]): string {
  const buffer = Buffer.alloc(values.length * 4);
  values.forEach((value, i) => buffer.writeFloatLE(value, i * 4));
  return buffer.toString('base64');
}

function openAiList(
  vectors: readonly (readonly number[])[],
  model: string,
  promptTokens: number,
  base64: boolean,
) {
  return {
    object: 'list',
    data: vectors.map((vector, index) => ({
      object: 'embedding',
      index,
      embedding: base64 ? embeddingToBase64(vector) : vector,
    })),
    model,
    usage: { prompt_tokens: promptTokens, total_tokens: promptTokens },
  };
}

/** About four characters per token, for providers that report no usage. */
const estimateTokens = (texts: readonly string[]): number =>
  Math.ceil(texts.reduce((sum, text) => sum + text.length, 0) / 4);

const isVector = (value: unknown): value is number[] =>
  Array.isArray(value) && value.every((n) => typeof n === 'number');

const jsonHeaders = { 'Content-Type': 'application/json' };

export const embeddingsService: ServiceDefinition<EmbeddingsRequest> = {
  kind: 'embeddings',
  label: 'embeddings',
  upstream(target, request) {
    const { body, texts, dimensions } = request;
    switch (target.endpointKey) {
      case 'google': {
        if (!texts) return null;
        const model = `models/${target.model}`;
        const taskType = stringField(body.task_type) ?? stringField(body.input_type);
        return {
          url: `${target.base}/v1beta/${model}:batchEmbedContents`,
          body: JSON.stringify({
            requests: texts.map((text) => ({
              model,
              content: { parts: [{ text }] },
              ...(dimensions ? { outputDimensionality: dimensions } : {}),
              ...(taskType ? { taskType: taskType.toUpperCase() } : {}),
            })),
          }),
          headers: jsonHeaders,
          dialect: 'gemini',
        };
      }
      case 'cohere': {
        if (!texts) return null;
        return {
          url: `${target.base}/v2/embed`,
          body: JSON.stringify({
            model: target.model,
            texts,
            input_type: stringField(body.input_type) ?? 'search_document',
            embedding_types: ['float'],
            ...(dimensions ? { output_dimension: dimensions } : {}),
          }),
          headers: jsonHeaders,
          dialect: 'cohere',
        };
      }
      case 'voyage': {
        if (!texts) return null;
        return {
          url: `${target.apiRoot}/embeddings`,
          body: JSON.stringify({
            model: target.model,
            input: texts,
            ...(stringField(body.input_type) ? { input_type: body.input_type } : {}),
            ...(dimensions ? { output_dimension: dimensions } : {}),
            ...(request.base64 ? { encoding_format: 'base64' } : {}),
          }),
          headers: jsonHeaders,
        };
      }
      case 'jina': {
        const { encoding_format: _encoding, user: _user, ...rest } = body;
        return {
          url: `${target.apiRoot}/embeddings`,
          body: JSON.stringify({
            ...rest,
            model: target.model,
            ...(request.base64 ? { embedding_type: 'base64' } : {}),
          }),
          headers: jsonHeaders,
        };
      }
      default:
        if (target.format !== 'openai') return null;
        return {
          url: `${target.apiRoot}/embeddings`,
          body: JSON.stringify({ ...body, model: target.model }),
          headers: jsonHeaders,
        };
    }
  },
  read(json, ctx) {
    const { request, upstream, target } = ctx;
    if (upstream.dialect === 'gemini') {
      const embeddings = (json as { embeddings?: { values?: unknown }[] } | null)?.embeddings;
      const vectors = Array.isArray(embeddings)
        ? embeddings.map((e) => e?.values).filter(isVector)
        : [];
      const tokens = estimateTokens(request.texts ?? []);
      return {
        usage: { inputTokens: tokens },
        clientBody: openAiList(vectors, target.model, tokens, request.base64),
      };
    }
    if (upstream.dialect === 'cohere') {
      const body = json as {
        id?: unknown;
        embeddings?: { float?: unknown };
        meta?: { billed_units?: { input_tokens?: unknown } };
      } | null;
      const float = body?.embeddings?.float;
      const vectors = Array.isArray(float) ? float.filter(isVector) : [];
      const billed = body?.meta?.billed_units?.input_tokens;
      const tokens = typeof billed === 'number' ? billed : estimateTokens(request.texts ?? []);
      return {
        usage: { inputTokens: tokens },
        ...(typeof body?.id === 'string' ? { upstreamId: body.id } : {}),
        clientBody: openAiList(vectors, target.model, tokens, request.base64),
      };
    }
    const { usage, reportedCostUsd } = readOpenAiUsage(json);
    const model = (json as { model?: unknown } | null)?.model;
    return {
      usage,
      reportedCostUsd,
      // Voyage reports `total_tokens` only; OpenAI clients read `prompt_tokens`.
      ...(target.endpointKey === 'voyage' && usage.inputTokens !== undefined && isPlainObject(json)
        ? {
            clientBody: {
              ...json,
              usage: { prompt_tokens: usage.inputTokens, total_tokens: usage.inputTokens },
            },
          }
        : {}),
      ...(typeof model === 'string' ? { servedModel: model } : {}),
    };
  },
};
