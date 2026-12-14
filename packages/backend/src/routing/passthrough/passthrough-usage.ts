import { parseUsageWithEnvelope, type StreamUsage } from '../proxy/stream-writer';

type Json = Record<string, unknown>;

const isRecord = (value: unknown): value is Json =>
  !!value && typeof value === 'object' && !Array.isArray(value);
const num = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined;

/** The model some native APIs name in the path (Gemini, Bedrock, Azure deployments). */
export function modelFromPath(decodedPath: string): string | null {
  const match =
    /\/models\/([^/]+?):[A-Za-z]+$/.exec(decodedPath) ??
    /\/openai\/deployments\/([^/]+)\//.exec(decodedPath) ??
    /^\/model\/(.+)\/(?:converse|converse-stream|invoke|invoke-with-response-stream)$/.exec(
      decodedPath,
    );
  return match ? match[1] : null;
}

/** Gemini counts thinking apart from the answer, and tool prompts apart from the prompt. */
function geminiUsage(meta: Json): StreamUsage | null {
  const prompt = num(meta.promptTokenCount);
  if (prompt === undefined) return null;
  return {
    prompt_tokens: prompt + (num(meta.toolUsePromptTokenCount) ?? 0),
    completion_tokens: (num(meta.candidatesTokenCount) ?? 0) + (num(meta.thoughtsTokenCount) ?? 0),
    cache_read_tokens: num(meta.cachedContentTokenCount),
  };
}

/** Bedrock Converse: `inputTokens` leaves the cached part out. */
function converseUsage(usage: Json): StreamUsage | null {
  const input = num(usage.inputTokens);
  if (input === undefined) return null;
  const read = num(usage.cacheReadInputTokens) ?? 0;
  const write = num(usage.cacheWriteInputTokens) ?? 0;
  return {
    prompt_tokens: input + read + write,
    completion_tokens: num(usage.outputTokens) ?? 0,
    cache_read_tokens: read,
    cache_creation_tokens: write,
  };
}

/** Cohere: `usage` (v2 chat) or `meta` (the other routes) with what it bills. */
function cohereUsage(source: Json): StreamUsage | null {
  const billed = isRecord(source.billed_units) ? source.billed_units : null;
  const input = num(billed?.input_tokens);
  const output = num(billed?.output_tokens);
  if (input === undefined && output === undefined) return null;
  return { prompt_tokens: input ?? 0, completion_tokens: output ?? 0 };
}

/**
 * Collects the model and the usage of one answer from whatever the provider
 * sends: a JSON body, SSE events or JSON lines. A stream may spread its usage
 * over several events (Anthropic) or repeat a running total, so later values
 * replace earlier ones field by field.
 */
export class PassthroughUsageReader {
  private usage: Json = {};
  private envelope: Json = {};
  private native: StreamUsage | null = null;
  private buffer = '';
  model: string | null = null;
  id: string | null = null;

  /** One decoded piece of an SSE or JSON-lines stream. */
  push(text: string): void {
    this.buffer += text;
    const lines = this.buffer.split('\n');
    this.buffer = lines.pop() ?? '';
    for (const line of lines) this.line(line);
  }

  end(): void {
    if (this.buffer) this.line(this.buffer);
    this.buffer = '';
  }

  private line(line: string): void {
    const text = (line.startsWith('data:') ? line.slice(5) : line).trim();
    if (!text.startsWith('{')) return;
    try {
      this.read(JSON.parse(text));
    } catch {
      // Not a JSON event: nothing to read.
    }
  }

  /** A whole JSON answer, or the array Gemini streams without `alt=sse`. */
  read(json: unknown): void {
    if (Array.isArray(json)) {
      for (const item of json) if (isRecord(item)) this.object(item);
    } else if (isRecord(json)) {
      this.object(json);
    }
  }

  private object(json: Json): void {
    const inner = isRecord(json.response)
      ? json.response
      : isRecord(json.message)
        ? json.message
        : {};
    const model = [json.model, inner.model, json.modelVersion].find(
      (m): m is string => typeof m === 'string' && m !== '',
    );
    if (model) this.model = model;
    const id = [json.id, inner.id, json.responseId].find(
      (i): i is string => typeof i === 'string' && i !== '',
    );
    if (id && !this.id) this.id = id;

    for (const usage of [inner.usage, json.usage]) {
      if (!isRecord(usage)) continue;
      const native = converseUsage(usage) ?? cohereUsage(usage);
      if (native) this.native = native;
      for (const [key, value] of Object.entries(usage)) {
        if (value !== null && value !== undefined) this.usage[key] = value;
      }
    }
    for (const key of ['cost', 'copilot_usage']) {
      if (json[key] !== undefined) this.envelope[key] = json[key];
    }
    if (isRecord(json.usageMetadata)) this.native = geminiUsage(json.usageMetadata) ?? this.native;
    if (isRecord(json.meta)) this.native = cohereUsage(json.meta) ?? this.native;
    // Ollama's own API.
    const evaluated = num(json.prompt_eval_count);
    if (evaluated !== undefined) {
      this.native = { prompt_tokens: evaluated, completion_tokens: num(json.eval_count) ?? 0 };
    }
  }

  /** Null when the answer says nothing about tokens. */
  result(): StreamUsage | null {
    return parseUsageWithEnvelope({ ...this.envelope, usage: this.usage }) ?? this.native;
  }
}
