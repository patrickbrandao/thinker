/**
 * Converts between OpenAI chat completion format and Google Gemini format.
 * Only used when the resolved provider is Google; all other providers
 * accept the OpenAI format directly.
 */

import { createHash, randomUUID } from 'crypto';

import {
  chatImagePart,
  omittedFileNote,
  readAudioPart,
  readFilePart,
  toDataUrl,
  wantsImageOutput,
} from './media-parts';
import { OpenAIMessage, SignatureLookup } from './proxy-types';
import { parseTransformerPayload } from './sse-parser';

interface GeminiContent {
  role: string;
  parts: GeminiPart[];
}

interface GeminiFunctionCall {
  name: string;
  args: Record<string, unknown>;
  // Present on model-emitted functionCalls. Must round-trip to the paired
  // functionResponse so Google can correlate parallel tool calls.
  id?: string;
}

interface GeminiFunctionResponse {
  name: string;
  response: Record<string, unknown>;
  // Mirrors the id on the originating functionCall. Required for parallel
  // tool calling — without it, Google pairs responses by position instead
  // of id, which breaks when call and response order differ.
  id?: string;
}

interface GeminiPart {
  text?: string;
  inlineData?: { mimeType: string; data: string };
  fileData?: { fileUri: string };
  functionCall?: GeminiFunctionCall;
  functionResponse?: GeminiFunctionResponse;
  // Google attaches thoughtSignature at the Part level (sibling of functionCall),
  // not inside the functionCall object. Gemini 3 rejects tool-use follow-ups
  // that don't round-trip this field.
  thoughtSignature?: string;
}

const DATA_IMAGE_URL_RE = /^data:([^;,]+)(?:;[^,]*)?;base64,(.*)$/is;

/**
 * JSON Schema fields not supported by the Gemini API.
 * These must be stripped recursively before sending tool parameters.
 */
const UNSUPPORTED_SCHEMA_FIELDS = new Set([
  'patternProperties',
  'propertyNames',
  'additionalProperties',
  'additionalItems',
  'prefixItems',
  'uniqueItems',
  'multipleOf',
  'contains',
  'minContains',
  'maxContains',
  '$schema',
  '$id',
  '$ref',
  // Some tool emitters strip the `$` prefix to satisfy parsers that reject
  // dollar-prefixed field names (Protobuf is one of them). Treat the
  // dollar-less variant as equivalent so it doesn't leak through to Google.
  'ref',
  '$defs',
  'definitions',
  'allOf',
  'anyOf',
  'oneOf',
  'not',
  'if',
  'then',
  'else',
  'dependentSchemas',
  'dependentRequired',
  'unevaluatedProperties',
  'unevaluatedItems',
  'contentMediaType',
  'contentEncoding',
  'examples',
  'default',
  'const',
  'title',
  'exclusiveMinimum',
  'exclusiveMaximum',
  'readOnly',
  'writeOnly',
  'deprecated',
  '$comment',
  '$anchor',
  '$dynamicRef',
  '$dynamicAnchor',
  '$vocabulary',
]);

function sanitizeSchema(schema: unknown, isPropertiesMap = false): unknown {
  if (schema === null || schema === undefined || typeof schema !== 'object') {
    return schema;
  }

  if (Array.isArray(schema)) {
    return schema.map((item) => sanitizeSchema(item));
  }

  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(schema as Record<string, unknown>)) {
    // Inside a `properties` map, keys are user-defined property names
    // (e.g. "title", "default"), not JSON Schema keywords — keep them all.
    // Their values are sub-schemas, so recurse normally (not as properties map).
    if (!isPropertiesMap && UNSUPPORTED_SCHEMA_FIELDS.has(key)) continue;
    if (key === 'type' && Array.isArray(value)) {
      const types = value.filter((item): item is string => typeof item === 'string');
      const nonNullTypes = types.filter((item) => item !== 'null');
      if (nonNullTypes.length > 0) {
        // Gemini doesn't accept JSON Schema type arrays. Preserve the common
        // nullable-union case with its OpenAPI-style `nullable` flag; if a
        // schema lists multiple concrete types, keep the first as best-effort.
        result.type = nonNullTypes[0];
      }
      if (types.includes('null')) result.nullable = true;
      continue;
    }
    result[key] = sanitizeSchema(value, key === 'properties');
  }
  return result;
}

function safeParseArgs(args: string | undefined): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(args || '{}');
    // Gemini requires a Struct: `null`, arrays and scalars are rejected.
    return isRecord(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function cloneRecord(value: Record<string, unknown>): Record<string, unknown> {
  return JSON.parse(JSON.stringify(value)) as Record<string, unknown>;
}

/* ── Request conversion ── */

function mapRole(role: string): string {
  if (role === 'assistant') return 'model';
  if (role === 'system') return 'user'; // Gemini treats system as user
  return 'user';
}

function extractImageUrl(imageUrl: unknown): string | null {
  if (typeof imageUrl === 'string') return imageUrl;
  if (!isRecord(imageUrl) || typeof imageUrl.url !== 'string') return null;
  return imageUrl.url;
}

function imageUrlToGooglePart(imageUrl: unknown): GeminiPart | null {
  const url = extractImageUrl(imageUrl);
  if (!url) return null;

  const dataUrl = DATA_IMAGE_URL_RE.exec(url);
  if (dataUrl) {
    const mimeType = dataUrl[1] || 'image/png';
    if (!mimeType.toLowerCase().startsWith('image/')) return null;
    return { inlineData: { mimeType, data: dataUrl[2] } };
  }

  return { fileData: { fileUri: url } };
}

/**
 * Scan the message list for assistant tool_calls and build a map from
 * tool_call_id to function name. Needed because OpenAI's tool-response
 * messages reference the call by id only — Gemini needs the function name
 * (and the id, for parallel calls) on the functionResponse Part.
 */
function buildToolCallNameMap(messages: OpenAIMessage[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const msg of messages) {
    if (msg.role !== 'assistant' || !Array.isArray(msg.tool_calls)) continue;
    for (const tc of msg.tool_calls) {
      if (tc && typeof tc.id === 'string' && tc.function?.name) {
        map.set(tc.id, tc.function.name);
      }
    }
  }
  return map;
}

function messageToContent(
  msg: OpenAIMessage,
  toolNamesById: Map<string, string>,
  signatureLookup?: SignatureLookup,
): GeminiContent | null {
  const parts: GeminiPart[] = [];

  if (typeof msg.content === 'string') {
    parts.push({ text: msg.content });
  } else if (Array.isArray(msg.content)) {
    for (const block of msg.content as Array<Record<string, unknown>>) {
      if (
        typeof block.text === 'string' &&
        (block.type === 'text' || block.type === 'input_text' || block.type === 'output_text')
      ) {
        parts.push({ text: block.text });
      } else if (block.type === 'image_url' || block.type === 'input_image') {
        const imagePart = imageUrlToGooglePart(block.image_url);
        if (imagePart) parts.push(imagePart);
      } else if (block.type === 'file') {
        const file = readFilePart(block);
        if (file?.inline) parts.push({ inlineData: file.inline });
        else if (file?.url) parts.push({ fileData: { fileUri: file.url } });
        else parts.push({ text: omittedFileNote(file) });
      } else if (block.type === 'input_audio') {
        const audio = readAudioPart(block);
        if (audio) parts.push({ inlineData: { mimeType: audio.mimeType, data: audio.data } });
      }
    }
  }

  // Handle tool calls from assistant
  if (Array.isArray(msg.tool_calls)) {
    for (const tc of msg.tool_calls) {
      const functionCall: GeminiFunctionCall = {
        name: tc.function.name,
        args: safeParseArgs(tc.function.arguments),
      };
      // Echo the originating id back so Google can pair this call with its
      // response on the next turn (parallel tool calling).
      const hasId = typeof tc.id === 'string' && tc.id !== '';
      if (hasId) functionCall.id = tc.id;
      const part: GeminiPart = { functionCall };
      // Preserve thought_signature from the client (if it echoed it back), or
      // re-inject it from the cache. On the Google wire, the field lives at
      // the Part level as `thoughtSignature`, not inside functionCall.
      const echoed = (tc as Record<string, unknown>).thought_signature;
      const cached = hasId && signatureLookup ? signatureLookup(tc.id) : null;
      const signature = typeof echoed === 'string' && echoed !== '' ? echoed : cached;
      // Gemini 3.x requires a thoughtSignature on every functionCall part.
      // When the history comes from another model (fallback) or the cache has
      // expired, inject the documented dummy signature so the request isn't
      // rejected with "Function call is missing a thought_signature".
      part.thoughtSignature =
        typeof signature === 'string' && signature !== ''
          ? signature
          : 'context_engineering_is_the_way_to_go';
      parts.push(part);
    }
  }

  // A text-only assistant reply: put back the signature Gemini attached to
  // its last part, when the cache still has it.
  if (
    msg.role === 'assistant' &&
    signatureLookup &&
    !parts.some((p) => p.functionCall) &&
    parts.length > 0
  ) {
    const text = parts.map((p) => p.text ?? '').join('');
    const last = parts[parts.length - 1]!;
    if (text && typeof last.text === 'string' && !last.thoughtSignature) {
      const signature = signatureLookup(textSignatureKey(text));
      if (typeof signature === 'string' && signature) last.thoughtSignature = signature;
    }
  }

  // Handle tool response. Chat completions also accepts a tool message's
  // content as an array of text parts; it still has to become a
  // functionResponse, or the preceding functionCall is left unanswered.
  const toolResult =
    msg.role !== 'tool'
      ? null
      : typeof msg.content === 'string'
        ? msg.content
        : Array.isArray(msg.content)
          ? parts.map((part) => part.text ?? '').join('')
          : null;
  if (toolResult !== null) {
    const toolCallId = (msg.tool_call_id as string) || '';
    // Resolve the real function name from the tool_call history. Falling back
    // to the id (or 'unknown') is wrong semantically but avoids hard failures
    // for clients that drop tool_calls from history; Gemini 2.x tolerates it.
    const functionName = toolNamesById.get(toolCallId);
    // Gemini 3.x/4 require every functionResponse to match an earlier call by
    // id and name (api-gemini G3). A result whose call is gone from the
    // history (pruned, compacted, another model's turn) goes in as text.
    if (!functionName) {
      const label = toolCallId ? ` ${toolCallId}` : '';
      return { role: 'user', parts: [{ text: `Tool result${label}:\n${toolResult}` }] };
    }
    const functionResponse: GeminiFunctionResponse = {
      name: functionName,
      response: { result: toolResult },
    };
    if (toolCallId) functionResponse.id = toolCallId;
    return { role: 'user', parts: [{ functionResponse }] };
  }

  if (parts.length === 0) return null;
  return { role: mapRole(msg.role), parts };
}

function convertTools(tools?: Record<string, unknown>[]): Record<string, unknown>[] | undefined {
  if (!tools || tools.length === 0) return undefined;

  const declarations = tools
    .map((t) => {
      const fn = t.function as
        { name: string; description?: string; parameters?: unknown } | undefined;
      if (!fn) return null;
      return {
        name: fn.name,
        description: fn.description,
        parameters: fn.parameters ? sanitizeSchema(fn.parameters) : undefined,
      };
    })
    .filter(Boolean);

  if (declarations.length === 0) return undefined;
  return [{ functionDeclarations: declarations }];
}

/**
 * chat_completions `tool_choice` → Gemini `toolConfig`. A named function is
 * forced with mode `ANY` limited to that one function.
 */
function toGoogleToolConfig(choice: unknown): Record<string, unknown> | undefined {
  let functionCallingConfig: Record<string, unknown> | undefined;
  if (choice === 'auto') functionCallingConfig = { mode: 'AUTO' };
  else if (choice === 'none') functionCallingConfig = { mode: 'NONE' };
  else if (choice === 'required') functionCallingConfig = { mode: 'ANY' };
  else if (
    isRecord(choice) &&
    choice.type === 'function' &&
    isRecord(choice.function) &&
    typeof choice.function.name === 'string'
  ) {
    functionCallingConfig = { mode: 'ANY', allowedFunctionNames: [choice.function.name] };
  }
  return functionCallingConfig ? { functionCallingConfig } : undefined;
}

function applyResponseFormatToGenerationConfig(
  genConfig: Record<string, unknown>,
  responseFormat: unknown,
): void {
  if (!isRecord(responseFormat)) return;

  if (responseFormat.type === 'json_object') {
    genConfig.responseMimeType = 'application/json';
    delete genConfig.responseSchema;
    return;
  }
  if (responseFormat.type !== 'json_schema') return;

  genConfig.responseMimeType = 'application/json';
  const jsonSchema = isRecord(responseFormat.json_schema) ? responseFormat.json_schema : null;
  if (!jsonSchema || jsonSchema.schema === undefined) {
    delete genConfig.responseSchema;
    return;
  }

  // Gemini rejects several OpenAI-compatible JSON Schema keywords. In
  // particular, dropping `additionalProperties: false` means strict mode is
  // best-effort here, not identical to OpenAI's constrained output.
  genConfig.responseSchema = sanitizeSchema(jsonSchema.schema);
}

const IMAGE_CONFIG_FIELDS = { aspect_ratio: 'aspectRatio', image_size: 'imageSize' } as const;

/**
 * Chat `modalities` and OpenRouter's `image_config` → `responseModalities` and
 * `imageConfig`. Only for image output: text is Gemini's default, and audio
 * output has no translation.
 */
function applyImageOutputToGenerationConfig(
  genConfig: Record<string, unknown>,
  body: Record<string, unknown>,
): void {
  if (!wantsImageOutput(body)) return;
  genConfig.responseModalities = (body.modalities as unknown[])
    .filter((modality) => modality === 'text' || modality === 'image')
    .map((modality) => String(modality).toUpperCase());
  if (!isRecord(body.image_config)) return;
  const imageConfig = isRecord(genConfig.imageConfig) ? genConfig.imageConfig : {};
  for (const [from, to] of Object.entries(IMAGE_CONFIG_FIELDS)) {
    if (body.image_config[from] !== undefined) imageConfig[to] = body.image_config[from];
  }
  if (Object.keys(imageConfig).length > 0) genConfig.imageConfig = imageConfig;
}

/** The images of a Gemini answer, without the drafts of its thinking. */
function generatedImages(parts: Array<Record<string, unknown>>): Record<string, unknown>[] {
  return parts.flatMap((part) => {
    const inline = part.inlineData as { mimeType?: unknown; data?: unknown } | undefined;
    if (part.thought || typeof inline?.data !== 'string') return [];
    const mimeType = typeof inline.mimeType === 'string' ? inline.mimeType : 'image/png';
    if (!mimeType.startsWith('image/')) return [];
    return [chatImagePart(toDataUrl({ mimeType, data: inline.data }))];
  });
}

/**
 * System prompts may arrive as content-part arrays (OpenAI SDK clients,
 * translated Responses `developer` items), not only as plain strings.
 */
function systemContentText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content
    .filter(
      (part): part is { text: string } =>
        isRecord(part) &&
        typeof part.text === 'string' &&
        (part.type === 'text' || part.type === 'input_text'),
    )
    .map((part) => part.text)
    .join('\n');
}

/**
 * Cache key for a thoughtSignature that Gemini put on a text part (a reply
 * with no function calls). Clients echo the reply back only as plain
 * `content`, so the signature is found again by a hash of that text; sending
 * it back lets Gemini 3.5+ reuse the earlier turn's reasoning (api-gemini G2).
 */
export function textSignatureKey(text: string): string {
  return `text:${createHash('sha256').update(text).digest('hex').slice(0, 32)}`;
}

/** Extracted thought_signature entries from a Gemini response. */
export interface ExtractedSignature {
  toolCallId: string;
  signature: string;
}

export function toGoogleRequest(
  body: Record<string, unknown>,
  _model: string,
  signatureLookup?: SignatureLookup,
): Record<string, unknown> {
  const messages = (body.messages as OpenAIMessage[]) || [];
  const contents: GeminiContent[] = [];
  const toolNamesById = buildToolCallNameMap(messages);

  // Extract system instruction
  const isSystem = (m: OpenAIMessage) => m.role === 'system' || m.role === 'developer';
  const systemMsgs = messages.filter(isSystem);
  const systemText = systemMsgs
    .map((m) => systemContentText(m.content))
    .filter(Boolean)
    .join('\n');

  for (const msg of messages) {
    if (isSystem(msg)) continue;
    const content = messageToContent(msg, toolNamesById, signatureLookup);
    if (content) contents.push(content);
  }

  // Merge consecutive user-role turns that contain only functionResponse parts
  // into a single turn. Gemini requires that N functionCall parts in a model
  // turn be answered by exactly N functionResponse parts in one user turn —
  // separate turns trigger "number of function response parts is not equal".
  const merged: GeminiContent[] = [];
  for (const content of contents) {
    const prev = merged[merged.length - 1];
    const allFunctionResponses =
      content.role === 'user' && content.parts.every((p) => p.functionResponse);
    if (
      allFunctionResponses &&
      prev &&
      prev.role === 'user' &&
      prev.parts.every((p) => p.functionResponse)
    ) {
      prev.parts.push(...content.parts);
    } else {
      merged.push(content);
    }
  }

  // Gemini 3.6+ (and the 2.5 ids from 2026-12-01) reject `contents` ending in
  // a non-empty model turn (prefill). Move a trailing text-only model turn into
  // the system instruction instead (api-gemini G5).
  let instructionText = systemText;
  const last = merged[merged.length - 1];
  if (
    merged.length > 1 &&
    last.role === 'model' &&
    last.parts.every((p) => typeof p.text === 'string')
  ) {
    merged.pop();
    const prefill = last.parts.map((p) => p.text).join('');
    if (prefill.trim()) {
      const note = `Begin your response with exactly this text, then continue it:\n${prefill}`;
      instructionText = instructionText ? `${instructionText}\n\n${note}` : note;
    }
  }

  const result: Record<string, unknown> = { contents: merged };

  if (instructionText) {
    result.systemInstruction = {
      parts: [{ text: instructionText }],
    };
  }

  const tools = convertTools(body.tools as Record<string, unknown>[] | undefined);
  if (tools) {
    result.tools = tools;
    const toolConfig = toGoogleToolConfig(body.tool_choice);
    if (toolConfig) result.toolConfig = toolConfig;
  }

  const genConfig: Record<string, unknown> = isRecord(body.generationConfig)
    ? cloneRecord(body.generationConfig)
    : {};
  // OpenAI SDKs send the output cap as `max_completion_tokens` (the
  // replacement for the deprecated `max_tokens`); accept either.
  const maxTokens = body.max_tokens ?? body.max_completion_tokens;
  if (maxTokens !== undefined) genConfig.maxOutputTokens = maxTokens;
  if (body.temperature !== undefined) genConfig.temperature = body.temperature;
  if (body.top_p !== undefined) genConfig.topP = body.top_p;
  // chat_completions `stop` accepts a string or string[]; Gemini
  // `stopSequences` is always an array. An explicit empty `stop` ([] or '')
  // means "no stop sequences", so it also clears native ones.
  if (Array.isArray(body.stop) && body.stop.length > 0) {
    genConfig.stopSequences = body.stop;
  } else if (typeof body.stop === 'string' && body.stop) {
    genConfig.stopSequences = [body.stop];
  } else if (Array.isArray(body.stop) || body.stop === '') {
    delete genConfig.stopSequences;
  }
  applyResponseFormatToGenerationConfig(genConfig, body.response_format);
  applyImageOutputToGenerationConfig(genConfig, body);
  if (Object.keys(genConfig).length > 0) result.generationConfig = genConfig;

  return result;
}

/* ── Response conversion ── */

export function fromGoogleResponse(
  googleResp: Record<string, unknown>,
  model: string,
): Record<string, unknown> & { _extractedSignatures?: ExtractedSignature[] } {
  const candidates = (googleResp.candidates as Array<Record<string, unknown>>) || [];
  const candidate = candidates[0];

  if (!candidate) {
    return {
      id: `chatcmpl-${randomUUID()}`,
      object: 'chat.completion',
      created: Math.floor(Date.now() / 1000),
      model,
      choices: [],
    };
  }

  const content = candidate.content as { parts?: Array<Record<string, unknown>> } | undefined;
  const parts = content?.parts || [];

  let textContent = '';
  const toolCalls: Record<string, unknown>[] = [];
  const extractedSignatures: ExtractedSignature[] = [];

  let textSignature: string | undefined;
  for (const part of parts) {
    if (part.text && !part.thought && typeof part.thoughtSignature === 'string') {
      textSignature = part.thoughtSignature || textSignature;
    }
    // Thinking summaries come back as text parts with `thought: true`. Skip
    // them — the OpenAI-compat surface doesn't expose them, and including
    // them in `content` would leak chain-of-thought into the assistant reply.
    if (part.text && !part.thought) textContent += part.text;
    if (part.functionCall) {
      const fc = part.functionCall as GeminiFunctionCall;
      // Prefer Google's own id so parallel tool calls can be correlated back
      // to their originating functionCall when building the next turn. Fall
      // back to a synthetic id only for older responses that don't set one.
      const toolCallId =
        typeof fc.id === 'string' && fc.id ? fc.id : `call_${randomUUID().replace(/-/g, '')}`;
      const toolCall: Record<string, unknown> = {
        id: toolCallId,
        type: 'function',
        function: { name: fc.name, arguments: JSON.stringify(fc.args ?? {}) },
      };
      const sig = part.thoughtSignature;
      if (typeof sig === 'string' && sig) {
        toolCall.thought_signature = sig;
        extractedSignatures.push({ toolCallId, signature: sig });
      }
      toolCalls.push(toolCall);
    }
  }

  const message: Record<string, unknown> = { role: 'assistant', content: textContent || null };
  if (toolCalls.length > 0) message.tool_calls = toolCalls;
  const images = generatedImages(parts);
  if (images.length > 0) message.images = images;
  if (textSignature && textContent && toolCalls.length === 0) {
    extractedSignatures.push({
      toolCallId: textSignatureKey(textContent),
      signature: textSignature,
    });
  }

  const usage = googleResp.usageMetadata as Record<string, number> | undefined;

  return {
    id: `chatcmpl-${randomUUID()}`,
    object: 'chat.completion',
    created: Math.floor(Date.now() / 1000),
    model,
    choices: [
      { index: 0, message, finish_reason: mapFinishReason(candidate, toolCalls.length > 0) },
    ],
    usage: usage ? toChatUsage(usage) : undefined,
    ...(extractedSignatures.length > 0 ? { _extractedSignatures: extractedSignatures } : {}),
  };
}

/**
 * Gemini counts thinking tokens in `thoughtsTokenCount`, apart from
 * `candidatesTokenCount`, and bills them as output. Fold them into
 * `completion_tokens` (and report them as `reasoning_tokens`, like OpenAI) so
 * thinking models are not under-counted and under-priced.
 */
function toChatUsage(usage: Record<string, number>): Record<string, unknown> {
  const reasoningTokens = usage.thoughtsTokenCount ?? 0;
  const cachedTokens = usage.cachedContentTokenCount ?? 0;
  return {
    prompt_tokens: usage.promptTokenCount ?? 0,
    completion_tokens: (usage.candidatesTokenCount ?? 0) + reasoningTokens,
    total_tokens: usage.totalTokenCount ?? 0,
    prompt_tokens_details: { cached_tokens: cachedTokens },
    completion_tokens_details: { reasoning_tokens: reasoningTokens },
    cache_read_tokens: cachedTokens,
    cache_creation_tokens: 0,
  };
}

function mapFinishReason(candidate: Record<string, unknown>, hasToolCalls = false): string {
  const reason = candidate.finishReason as string | undefined;
  if (!reason || reason === 'STOP') {
    return hasToolCalls ? 'tool_calls' : 'stop';
  }
  const map: Record<string, string> = {
    MAX_TOKENS: 'length',
    CONTINUATION: 'length',
    SAFETY: 'content_filter',
    RECITATION: 'content_filter',
    BLOCKLIST: 'content_filter',
    PROHIBITED_CONTENT: 'content_filter',
    SPII: 'content_filter',
    IMAGE_SAFETY: 'content_filter',
    IMAGE_PROHIBITED_CONTENT: 'content_filter',
    IMAGE_RECITATION: 'content_filter',
  };
  return map[reason] ?? 'stop';
}

/* ── Stream chunk conversion ── */

/**
 * Result of transforming one Google SSE chunk. `chunk` is the OpenAI-formatted
 * SSE text to forward to the client (null when the input chunk produced no
 * output). `signatures` lists any thoughtSignature values extracted from
 * functionCall parts in this chunk, which the caller should cache so they can
 * be re-injected on the next turn (Gemini 3 requires this).
 */
export interface GoogleStreamChunkResult {
  chunk: string | null;
  signatures: ExtractedSignature[];
}

/**
 * Per-stream state. Gemini sends each functionCall in its own SSE event and
 * repeats usage on every event, so the completion id, tool-call indices, the
 * finish reason, and the usage must span the whole stream, not one event.
 */
export interface GoogleStreamState {
  id: string;
  created: number;
  toolCallCount: number;
  /** Latest cumulative usageMetadata seen, reported on the terminal event. */
  usage?: Record<string, number>;
  /** Set once the finish chunk is sent, so a later usage trailer adds no second one. */
  finished: boolean;
  /** Set once the usage chunk is sent, so the stream reports usage exactly once. */
  usageSent: boolean;
  /** Visible text streamed so far, to key a text-part thoughtSignature. */
  text?: string;
  /** Latest thoughtSignature seen on a text part. */
  textSignature?: string;
}

export function createGoogleStreamState(): GoogleStreamState {
  return {
    id: `chatcmpl-${randomUUID()}`,
    created: Math.floor(Date.now() / 1000),
    toolCallCount: 0,
    finished: false,
    usageSent: false,
  };
}

/**
 * Transform one Google SSE event. Pass the same `state` for every event of a
 * stream; omitting it treats the event as a stream of its own.
 */
export function transformGoogleStreamChunk(
  chunk: string,
  model: string,
  state: GoogleStreamState = createGoogleStreamState(),
): GoogleStreamChunkResult {
  const empty: GoogleStreamChunkResult = { chunk: null, signatures: [] };
  const frame = parseTransformerPayload(chunk);
  if (!frame) return empty;

  let data: Record<string, unknown>;
  try {
    data = JSON.parse(frame.data);
  } catch {
    return empty;
  }

  const candidates = (data.candidates as Array<Record<string, unknown>>) || [];
  const candidate = candidates[0];
  const content = candidate?.content as { parts?: Array<Record<string, unknown>> } | undefined;
  const parts = content?.parts || [];
  const text = parts
    .filter((p) => !p.thought)
    .map((p) => p.text || '')
    .join('');

  const toolCalls: Record<string, unknown>[] = [];
  const signatures: ExtractedSignature[] = [];
  if (text) state.text = (state.text ?? '') + text;
  for (const part of parts) {
    if (
      part.text &&
      !part.thought &&
      typeof part.thoughtSignature === 'string' &&
      part.thoughtSignature
    ) {
      state.textSignature = part.thoughtSignature;
    }
    if (part.functionCall) {
      const fc = part.functionCall as GeminiFunctionCall;
      const toolCallId =
        typeof fc.id === 'string' && fc.id ? fc.id : `call_${randomUUID().replace(/-/g, '')}`;
      const toolCall: Record<string, unknown> = {
        index: state.toolCallCount++,
        id: toolCallId,
        type: 'function',
        function: { name: fc.name, arguments: JSON.stringify(fc.args ?? {}) },
      };
      const sig = part.thoughtSignature;
      if (typeof sig === 'string' && sig) {
        toolCall.thought_signature = sig;
        signatures.push({ toolCallId, signature: sig });
      }
      toolCalls.push(toolCall);
    }
  }

  let result = '';
  const images = generatedImages(parts);

  if (text || toolCalls.length > 0 || images.length > 0) {
    const delta: Record<string, unknown> = {};
    if (text) delta.content = text;
    if (images.length > 0) delta.images = images;
    if (toolCalls.length > 0) delta.tool_calls = toolCalls;
    result += `data: ${JSON.stringify({
      id: state.id,
      object: 'chat.completion.chunk',
      created: state.created,
      model,
      choices: [{ index: 0, delta, finish_reason: null }],
    })}\n\n`;
  }

  // Gemini repeats cumulative usageMetadata on every event, so only the
  // terminal event (a finishReason, or a usage-only trailer with no
  // candidate) closes the stream; its usage is the total.
  const usage = data.usageMetadata as Record<string, number> | undefined;
  if (usage) state.usage = usage;
  // A rejected prompt comes back with promptFeedback.blockReason and no
  // candidate: close the stream as content_filter, not as a normal stop.
  const promptBlocked =
    !candidate &&
    typeof (data.promptFeedback as { blockReason?: unknown } | undefined)?.blockReason === 'string';
  const isTerminal =
    Boolean(candidate?.finishReason) || promptBlocked || (Boolean(usage) && !candidate);
  if (isTerminal) {
    if (!state.finished) {
      state.finished = true;
      if (state.textSignature && state.text && state.toolCallCount === 0) {
        signatures.push({
          toolCallId: textSignatureKey(state.text),
          signature: state.textSignature,
        });
      }
      const finishReason = promptBlocked
        ? 'content_filter'
        : mapFinishReason(candidate ?? {}, state.toolCallCount > 0);
      result += `data: ${JSON.stringify({
        id: state.id,
        object: 'chat.completion.chunk',
        created: state.created,
        model,
        choices: [{ index: 0, delta: {}, finish_reason: finishReason }],
      })}\n\n`;
    }
    // A trailer after the finish event can still supply usage the finish
    // event lacked, but never a second usage chunk.
    if (state.usage && !state.usageSent) {
      state.usageSent = true;
      result += usageChunk(state, state.usage, model);
    }
  }

  return { chunk: result || null, signatures };
}

function usageChunk(
  state: GoogleStreamState,
  usage: Record<string, number>,
  model: string,
): string {
  return `data: ${JSON.stringify({
    id: state.id,
    object: 'chat.completion.chunk',
    created: state.created,
    model,
    choices: [],
    usage: toChatUsage(usage),
  })}\n\n`;
}

/**
 * End-of-stream hook. Gemini has no terminal event of its own, so an upstream
 * that ends before any finishReason never reported usage; return the last
 * cumulative usage seen so the request still records it. Usage only: no
 * finish chunk is invented for a stream the provider did not finish.
 */
/**
 * The cumulative usage Gemini reported so far, in chat-completions shape, for
 * a stream that breaks off before its terminal event. Null before any.
 */
export function googleStreamUsageSoFar(state: GoogleStreamState): Record<string, unknown> | null {
  return state.usage ? toChatUsage(state.usage) : null;
}

export function finishGoogleStream(state: GoogleStreamState, model: string): string | null {
  if (state.usageSent || !state.usage) return null;
  state.usageSent = true;
  return usageChunk(state, state.usage, model);
}

/**
 * Finish reasons that mean the model failed rather than finished (api-gemini
 * G4): the turn is unusable, so another route should get the request.
 */
export const GOOGLE_FAILURE_FINISH_REASONS = new Set([
  'MALFORMED_FUNCTION_CALL',
  'MISSING_THOUGHT_SIGNATURE',
  'UNEXPECTED_TOOL_CALL',
  'TOO_MANY_TOOL_CALLS',
  'MALFORMED_RESPONSE',
]);

/**
 * An OpenAI-shaped error for a Gemini (or CodeAssist-wrapped) body/chunk that
 * carries no usable answer: a blocked prompt (400) or a failed generation
 * (502, eligible for fallback). Null when the payload is a normal answer.
 */
export function googleResponseFailure(
  googleResp: Record<string, unknown>,
): { status: number; body: Record<string, unknown> } | null {
  const unwrapped =
    !Array.isArray(googleResp.candidates) &&
    typeof googleResp.response === 'object' &&
    googleResp.response !== null
      ? (googleResp.response as Record<string, unknown>)
      : googleResp;
  const candidates = Array.isArray(unwrapped.candidates) ? unwrapped.candidates : [];
  const feedback = unwrapped.promptFeedback as { blockReason?: unknown } | undefined;
  if (candidates.length === 0 && typeof feedback?.blockReason === 'string') {
    return {
      status: 400,
      body: {
        error: {
          message: `Gemini blocked the prompt (${feedback.blockReason}).`,
          type: 'invalid_request_error',
          code: 'prompt_blocked',
        },
      },
    };
  }
  const reason = (candidates[0] as { finishReason?: unknown } | undefined)?.finishReason;
  if (typeof reason === 'string' && GOOGLE_FAILURE_FINISH_REASONS.has(reason)) {
    return {
      status: 502,
      body: {
        error: {
          message: `Gemini stopped with ${reason}.`,
          type: 'server_error',
          code: reason.toLowerCase(),
        },
      },
    };
  }
  return null;
}
