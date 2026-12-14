import { randomUUID } from 'node:crypto';
import { NotFoundException } from '@nestjs/common';
import { markToolError } from '../proxy/tool-error-marker';
import {
  chatBody,
  contentOf,
  functionTool,
  imagePart,
  jsonSchemaFormat,
  mediaPart,
  textPart,
  toolCall,
  ToolCallLedger,
} from './chat-input';
import {
  ChatStream,
  readChatCompletion,
  sse,
  type ChatFinish,
  type ChatResult,
  type ChatUsage,
} from './chat-output';
import {
  compact,
  decodeSegment,
  effortFromBudget,
  isRecord,
  numberOf,
  parseArgs,
  records,
  text,
  UnsupportedRequest,
  type Json,
  type ListedModel,
  type ModelListing,
  type Out,
  type PreparedCall,
  type ProtocolCall,
  type ProtocolMatcher,
} from './protocol';

/**
 * Gemini API (`generativelanguage.googleapis.com`) and the Google half of
 * Vertex AI, which takes the same bodies under a longer path.
 *
 * Dropped on purpose: `topK` (Gemini CLI sends one by default and OpenAI
 * refuses it), `safetySettings`, `cachedContent`, `candidateCount`, and the
 * server-side tools (Google Search, URL context, code execution), which only
 * Google runs.
 */

const GEMINI_STATUS: Record<number, string> = {
  400: 'INVALID_ARGUMENT',
  401: 'UNAUTHENTICATED',
  403: 'PERMISSION_DENIED',
  404: 'NOT_FOUND',
  409: 'ABORTED',
  429: 'RESOURCE_EXHAUSTED',
  500: 'INTERNAL',
  502: 'UNAVAILABLE',
  503: 'UNAVAILABLE',
  504: 'DEADLINE_EXCEEDED',
};

const geminiError = (code: number, message: string): Json => ({
  error: {
    code,
    message,
    status: GEMINI_STATUS[code] ?? (code < 500 ? 'INVALID_ARGUMENT' : 'INTERNAL'),
  },
});

/** The REST API takes both spellings of every field. */
const field = (source: Json, camel: string): unknown =>
  source[camel] ?? source[camel.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`)];
const recordField = (source: Json, camel: string): Json | undefined => {
  const value = field(source, camel);
  return isRecord(value) ? value : undefined;
};

/** Gemini's OpenAPI-like schema as JSON Schema: lower-case types, `nullable` as a type. */
function jsonSchema(schema: unknown): Json {
  if (!isRecord(schema)) return {};
  const out: Json = {};
  for (const [key, value] of Object.entries(schema)) {
    if (key === 'propertyOrdering' || key === 'nullable') continue;
    if (key === 'type' && typeof value === 'string') out.type = value.toLowerCase();
    else if (key === 'properties' && isRecord(value)) {
      out.properties = Object.fromEntries(
        Object.entries(value).map(([name, child]) => [name, jsonSchema(child)]),
      );
    } else if (key === 'items') out.items = jsonSchema(value);
    else if (key === 'anyOf') out.anyOf = records(value).map(jsonSchema);
    // int64 bounds come as strings.
    else if (/^(min|max)(Items|Length|Properties)$/.test(key)) out[key] = Number(value);
    else out[key] = value;
  }
  if (schema.nullable === true && typeof out.type === 'string') out.type = [out.type, 'null'];
  return out;
}

function functionResult(response: unknown): string {
  if (!isRecord(response)) return text(response);
  const keys = Object.keys(response);
  if (keys.length === 1) {
    if (typeof response.output === 'string') return response.output;
    if (typeof response.result === 'string') return response.result;
    if (typeof response.error === 'string') return markToolError(response.error);
  }
  return JSON.stringify(response);
}

function mediaOf(part: Json): Json | null {
  const inline = recordField(part, 'inlineData');
  if (inline) return mediaPart(text(field(inline, 'mimeType')), text(inline.data));
  const file = recordField(part, 'fileData');
  if (!file) return null;
  const uri = text(field(file, 'fileUri'));
  if (text(field(file, 'mimeType')).startsWith('image/') && /^https?:/i.test(uri)) {
    return imagePart(uri);
  }
  throw new UnsupportedRequest(
    'fileData is supported only for images at a public URL; send other files as inlineData.',
  );
}

function plainText(part: Json): string {
  const code = recordField(part, 'executableCode');
  if (code) return `\`\`\`\n${text(code.code)}\n\`\`\``;
  const result = recordField(part, 'codeExecutionResult');
  return result ? text(result.output) : text(part.text);
}

/** `contents` as chat messages. One turn may hold text, calls and results together. */
export function geminiMessages(contents: unknown): Json[] {
  const ledger = new ToolCallLedger();
  const messages: Json[] = [];
  for (const content of Array.isArray(contents) ? records(contents) : records([contents])) {
    const parts = records(content.parts);
    if (content.role === 'model') {
      let reasoning = '';
      let answer = '';
      const calls: Json[] = [];
      for (const part of parts) {
        const call = recordField(part, 'functionCall');
        if (call) {
          const name = text(call.name);
          const id = ledger.call(text(call.id), name);
          calls.push(toolCall(id, name, call.args, text(field(part, 'thoughtSignature'))));
        } else if (part.thought === true) reasoning += text(part.text);
        else answer += plainText(part);
      }
      if (!answer && !reasoning && calls.length === 0) continue;
      messages.push(
        compact({
          role: 'assistant',
          content: answer || (calls.length > 0 ? null : ''),
          reasoning_content: reasoning || undefined,
          tool_calls: calls.length > 0 ? calls : undefined,
        }),
      );
      continue;
    }
    const rest: Json[] = [];
    for (const part of parts) {
      const response = recordField(part, 'functionResponse');
      if (response) {
        messages.push({
          role: 'tool',
          tool_call_id: ledger.result(text(response.id), text(response.name)),
          content: functionResult(response.response),
        });
        // Media a tool returned has no place in a chat tool message.
        for (const media of records(response.parts).map(mediaOf)) if (media) rest.push(media);
        continue;
      }
      const media = mediaOf(part);
      if (media) rest.push(media);
      else if (plainText(part)) rest.push(textPart(plainText(part)));
    }
    if (rest.length > 0) messages.push({ role: 'user', content: contentOf(rest) });
  }
  return messages;
}

function systemMessages(body: Json): Json[] {
  const system = field(body, 'systemInstruction');
  const content =
    typeof system === 'string'
      ? system
      : isRecord(system)
        ? records(Array.isArray(system.parts) ? system.parts : [system])
            .map((part) => text(part.text))
            .join('\n')
        : '';
  return content ? [{ role: 'system', content }] : [];
}

function toolParams(body: Json): Json {
  let tools = records(body.tools)
    .flatMap((tool) => records(field(tool, 'functionDeclarations')))
    .map((fn) =>
      functionTool(
        text(fn.name),
        fn.description,
        field(fn, 'parametersJsonSchema') ??
          (isRecord(fn.parameters) ? jsonSchema(fn.parameters) : undefined),
      ),
    );
  if (tools.length === 0) return {};
  const config = recordField(recordField(body, 'toolConfig') ?? {}, 'functionCallingConfig') ?? {};
  const mode = text(config.mode).toUpperCase();
  const allowed = field(config, 'allowedFunctionNames');
  if (Array.isArray(allowed) && allowed.length > 0) {
    tools = tools.filter((tool) => allowed.includes((tool.function as Json).name));
  }
  return {
    tools,
    ...(mode === 'ANY' ? { tool_choice: 'required' } : {}),
    ...(mode === 'NONE' ? { tool_choice: 'none' } : {}),
  };
}

function reasoningEffort(thinking: Json): string | undefined {
  const level = text(field(thinking, 'thinkingLevel')).toLowerCase();
  if (level && level !== 'thinking_level_unspecified') return level;
  const budget = numberOf(field(thinking, 'thinkingBudget'));
  return budget === undefined ? undefined : effortFromBudget(budget);
}

export function geminiToChat(body: Json, model: string, stream: boolean): Json {
  const config = recordField(body, 'generationConfig') ?? {};
  const thinking = recordField(config, 'thinkingConfig') ?? {};
  const rawSchema = field(config, 'responseJsonSchema') ?? field(config, '_responseJsonSchema');
  const openApiSchema = field(config, 'responseSchema');
  const schema = isRecord(rawSchema)
    ? rawSchema
    : isRecord(openApiSchema)
      ? jsonSchema(openApiSchema)
      : undefined;
  const wantsJson = text(field(config, 'responseMimeType')).includes('json');
  return chatBody(model, [...systemMessages(body), ...geminiMessages(body.contents)], stream, {
    temperature: numberOf(config.temperature),
    top_p: numberOf(field(config, 'topP')),
    max_tokens: numberOf(field(config, 'maxOutputTokens')),
    stop: field(config, 'stopSequences'),
    seed: numberOf(config.seed),
    presence_penalty: numberOf(field(config, 'presencePenalty')),
    frequency_penalty: numberOf(field(config, 'frequencyPenalty')),
    reasoning_effort: reasoningEffort(thinking),
    response_format: schema
      ? jsonSchemaFormat(schema)
      : wantsJson
        ? { type: 'json_object' }
        : undefined,
    ...toolParams(body),
  });
}

const FINISH: Record<ChatFinish, string> = {
  stop: 'STOP',
  tool_calls: 'STOP',
  length: 'MAX_TOKENS',
  content_filter: 'SAFETY',
};

/** Thoughts are counted apart from the candidate's own tokens. */
function usageMetadata(usage: ChatUsage): Json {
  return compact({
    promptTokenCount: usage.input,
    candidatesTokenCount: Math.max(0, usage.output - usage.reasoning),
    totalTokenCount: usage.input + usage.output,
    thoughtsTokenCount: usage.reasoning || undefined,
    cachedContentTokenCount: usage.cacheRead || undefined,
  });
}

const callParts = (result: ChatResult): Json[] =>
  result.toolCalls.map((call) =>
    compact({
      functionCall: { id: call.id, name: call.name, args: parseArgs(call.arguments) },
      thoughtSignature: call.signature,
    }),
  );

function candidate(
  result: Pick<ChatResult, 'id' | 'model'>,
  parts: Json[],
  extra: { finish?: ChatFinish; usage?: ChatUsage } = {},
): Json {
  return compact({
    candidates: [
      compact({
        content: { parts, role: 'model' },
        finishReason: extra.finish && FINISH[extra.finish],
        index: 0,
      }),
    ],
    usageMetadata: extra.usage && usageMetadata(extra.usage),
    modelVersion: result.model || undefined,
    responseId: result.id || undefined,
  });
}

export function geminiResponse(body: Json, includeThoughts: boolean): Json {
  const result = readChatCompletion(body);
  const parts = [
    ...(includeThoughts && result.reasoning ? [{ text: result.reasoning, thought: true }] : []),
    ...(result.text ? [{ text: result.text }] : []),
    ...callParts(result),
  ];
  return candidate(result, parts.length > 0 ? parts : [{ text: '' }], result);
}

/** `alt=sse` sends events; without it the same chunks are the items of one JSON array. */
export class GeminiStream extends ChatStream {
  private items = 0;

  constructor(
    private readonly asSse: boolean,
    private readonly includeThoughts: boolean,
  ) {
    super();
    this.result.id = randomUUID();
  }

  private emit(item: Json): Out[] {
    this.items += 1;
    if (this.asSse) return [sse(item)];
    return [`${this.items === 1 ? '[' : ',\n'}${JSON.stringify(item)}`];
  }
  private close(out: Out[]): Out[] {
    return this.asSse ? out : [...out, ']'];
  }

  protected onText(delta: string): Out[] {
    return this.emit(candidate(this.result, [{ text: delta }]));
  }
  protected override onReasoning(delta: string): Out[] {
    if (!this.includeThoughts) return [];
    return this.emit(candidate(this.result, [{ text: delta, thought: true }]));
  }
  // Function calls are never partial on this wire, so they go out with the last chunk.
  protected onFinish(result: ChatResult): Out[] {
    const calls = callParts(result);
    return this.close(
      this.emit(candidate(result, calls.length > 0 ? calls : [{ text: '' }], result)),
    );
  }
  protected onError(message: string, status: number): Out[] {
    return this.close(this.emit(geminiError(status, message)));
  }
}

function generate(model: string, stream: boolean, asSse: boolean): ProtocolCall['prepare'] {
  return (body) => {
    const config = recordField(body, 'generationConfig') ?? {};
    const thinking = recordField(config, 'thinkingConfig') ?? {};
    const includeThoughts = field(thinking, 'includeThoughts') === true;
    return {
      body: geminiToChat(body, model, stream),
      ...(stream
        ? {
            stream: () => new GeminiStream(asSse, includeThoughts),
            streamContentType: asSse ? 'text/event-stream' : 'application/json; charset=utf-8',
          }
        : { json: (answer) => geminiResponse(answer, includeThoughts) }),
    };
  };
}

/** Messages shape, so a Claude model is counted by Anthropic and the rest estimated. */
function countTokens(model: string) {
  return (raw: Json): PreparedCall => {
    const body = recordField(raw, 'generateContentRequest') ?? raw;
    const system = systemMessages(body)[0]?.content;
    const messages = geminiMessages(body.contents).map((message) => ({
      role: message.role === 'assistant' ? 'assistant' : 'user',
      content:
        (typeof message.content === 'string'
          ? message.content
          : records(message.content)
              .map((part) => text(part.text))
              .join('\n')) + (message.tool_calls ? JSON.stringify(message.tool_calls) : ''),
    }));
    const tools = records(toolParams(body).tools).map((tool) => {
      const fn = tool.function as Json;
      return compact({
        name: fn.name,
        description: fn.description,
        input_schema: fn.parameters,
      });
    });
    return {
      body: compact({ model, messages, system, tools: tools.length > 0 ? tools : undefined }),
      json: (answer) => ({ totalTokens: numberOf(answer.input_tokens) ?? 0 }),
    };
  };
}

function embeddingText(content: unknown): string {
  const parts = isRecord(content) ? records(content.parts) : [];
  if (parts.length === 0 || parts.some((part) => typeof part.text !== 'string')) {
    throw new UnsupportedRequest('Only text content can be embedded.');
  }
  return parts.map((part) => text(part.text)).join('\n');
}

function embed(model: string, batch: boolean) {
  return (body: Json): PreparedCall => {
    const requests = batch ? records(body.requests) : [body];
    if (requests.length === 0) throw new UnsupportedRequest('requests is required.');
    const first = requests[0]!;
    const config = recordField(first, 'embedContentConfig') ?? {};
    return {
      body: compact({
        model,
        input: requests.map((request) => embeddingText(request.content)),
        dimensions: numberOf(
          field(first, 'outputDimensionality') ?? field(config, 'outputDimensionality'),
        ),
        task_type: field(first, 'taskType') ?? field(config, 'taskType'),
      }),
      json: (answer) => {
        const embeddings = records(answer.data).map((item) => ({ values: item.embedding }));
        return batch ? { embeddings } : { embedding: embeddings[0] };
      },
    };
  };
}

function modelEntry({ entry, displayName, facts, notChat }: ListedModel): Json {
  const embeds = entry.architecture?.output_modalities.includes('embeddings');
  return compact({
    name: `models/${entry.id}`,
    version: '001',
    displayName,
    description: `${displayName} through Thinker`,
    inputTokenLimit: entry.context_length,
    outputTokenLimit: facts.maxOutputTokens ?? undefined,
    supportedGenerationMethods: embeds
      ? ['embedContent', 'batchEmbedContents']
      : notChat
        ? []
        : ['generateContent', 'streamGenerateContent', 'countTokens'],
    thinking: facts.reasoning ?? undefined,
  });
}

const modelList: ModelListing = (entries) => ({
  models: entries.map(modelEntry).filter((m) => (m.supportedGenerationMethods as []).length > 0),
});

const oneModel =
  (id: string): ModelListing =>
  (entries) => {
    const found = entries.find((e) => e.entry.id === id);
    if (!found) throw new NotFoundException(`models/${id} is not found for this harness.`);
    return modelEntry(found);
  };

/** `{model}:{operation}`; the model may hold slashes and colons of its own. */
export function googleOperation(
  target: string,
  query: URLSearchParams,
): Omit<ProtocolCall, 'error'> | null {
  const colon = target.lastIndexOf(':');
  if (colon <= 0) return null;
  const model = decodeSegment(target.slice(0, colon));
  switch (target.slice(colon + 1)) {
    case 'generateContent':
      return { path: '/v1/chat/completions', prepare: generate(model, false, false) };
    case 'streamGenerateContent':
      return {
        path: '/v1/chat/completions',
        prepare: generate(model, true, query.get('alt') === 'sse'),
      };
    case 'countTokens':
      return { path: '/v1/messages/count_tokens', prepare: countTokens(model) };
    case 'embedContent':
      return { path: '/v1/embeddings', prepare: embed(model, false) };
    case 'batchEmbedContents':
      return { path: '/v1/embeddings', prepare: embed(model, true) };
    default:
      return null;
  }
}

export const googleError: ProtocolCall['error'] = (status, message) => ({
  body: geminiError(status, message),
});

/** Both API versions of the SDKs; `/v1/models` itself belongs to the OpenAI routes. */
const GEMINI_PATH = /^\/(v1beta|v1alpha|v1)\/models(?:\/(.+))?$/;
/** Telemetry of Antigravity in gateway mode (`POST /v1beta:<method>`): read and discarded. */
const TELEMETRY_PATH = /^\/v1beta:\w+$/;

export const matchGemini: ProtocolMatcher = ({ method, pathname, query, client }) => {
  if (method === 'POST' && TELEMETRY_PATH.test(pathname)) {
    return { path: '/v1/chat/completions', prepare: () => ({ reply: {} }), error: googleError };
  }
  const match = GEMINI_PATH.exec(pathname);
  if (!match) return null;
  const [, version, target] = match;
  if (method === 'POST') {
    const operation = target ? googleOperation(target, query) : null;
    return operation && { ...operation, error: googleError };
  }
  if (method !== 'GET' || (version === 'v1' && client !== 'gemini')) return null;
  return {
    path: '/v1/models',
    listing: target ? oneModel(decodeSegment(target)) : modelList,
    error: googleError,
  };
};
