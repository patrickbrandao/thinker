/**
 * Translates between the public Anthropic Messages API format
 * (POST /v1/messages) and the internal chat-completions request/response
 * format used by Thinker's routing pipeline. Mirrors `responses-adapter.ts`
 * for the OpenAI Responses API.
 */
import { markToolError } from './tool-error-marker';
import { randomUUID } from 'crypto';
import { resolveToolCallIndex } from 'thinker-shared';

import { OpenAIMessage } from './proxy-types';
import {
  anthropicClientToolFunctions,
  anthropicToolsetNames,
  isHostedAnthropicTool,
  toolsetFunctionName,
  type AnthropicToolsetNames,
} from './client-tools';
import { generatedImageUrls, parseDataUrl } from './media-parts';

// Anthropic rejects tool_use ids outside ^[a-zA-Z0-9_-]+$, but non-Anthropic
// upstreams mint ids like `Edit:0`; passing one through poisons the client's
// history and 400s every later turn routed to a real Anthropic upstream.
const sanitizeToolUseId = (id: string): string => id.replace(/[^a-zA-Z0-9_-]/g, '_');

type JsonRecord = Record<string, unknown>;

const DEFAULT_CUSTOM_TOOL_INPUT_SCHEMA = {
  type: 'object',
  properties: {},
  additionalProperties: false,
} as const;

function isRecord(value: unknown): value is JsonRecord {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Names of Anthropic tools that another provider protocol cannot execute:
 * server tools (`web_search_*`, `code_execution_*`...), `mcp_toolset` and any
 * typed tool without a schema that client-tools.ts does not know. Native
 * Anthropic routes keep them (their wire body bypasses translation); a
 * cross-protocol target has no equivalent.
 */
export function unsupportedAnthropicToolNames(body: JsonRecord): string[] {
  if (!Array.isArray(body.tools)) return [];
  return [
    ...new Set(
      body.tools
        .filter(isRecord)
        .filter(isHostedAnthropicTool)
        .map((tool) => (typeof tool.name === 'string' ? tool.name : String(tool.type))),
    ),
  ];
}

function normalizeOpenAiFunctionSchema(schema: unknown): unknown {
  if (schema === null || schema === undefined || typeof schema !== 'object') {
    return schema;
  }

  if (Array.isArray(schema)) {
    return schema.map((item) => normalizeOpenAiFunctionSchema(item));
  }

  const result: JsonRecord = {};
  for (const [key, value] of Object.entries(schema)) {
    result[key] = normalizeOpenAiFunctionSchema(value);
  }

  const type = result.type;
  const isArraySchema =
    type === 'array' || (Array.isArray(type) && type.some((item) => item === 'array'));
  if (isArraySchema && result.items === undefined) {
    result.items = {};
  }

  return result;
}

function safeJsonStringify(value: unknown): string {
  try {
    return typeof value === 'string' ? value : JSON.stringify(value ?? '');
  } catch {
    return '';
  }
}

function systemToString(system: unknown): string {
  if (typeof system === 'string') return system;
  if (!Array.isArray(system)) return '';
  return system
    .filter(isRecord)
    .map((part) => (typeof part.text === 'string' ? part.text : ''))
    .filter(Boolean)
    .join('\n\n');
}

function imageBlockToImagePart(block: JsonRecord): JsonRecord | null {
  if (!isRecord(block.source)) return null;
  const source = block.source;
  if (source.type === 'base64' && typeof source.data === 'string') {
    const mediaType = typeof source.media_type === 'string' ? source.media_type : 'image/png';
    return { type: 'image_url', image_url: { url: `data:${mediaType};base64,${source.data}` } };
  }
  if (source.type === 'url' && typeof source.url === 'string') {
    return { type: 'image_url', image_url: { url: source.url } };
  }
  return null;
}

function buildAssistantMessage(
  content: unknown,
  toolsetNames: AnthropicToolsetNames,
): OpenAIMessage[] {
  // Assistant turns flatten cleanly because chat_completions splits text and
  // tool_calls into separate fields (no array-content interleaving anyway).
  let text = '';
  let reasoning = '';
  const images: JsonRecord[] = [];
  const toolCalls: NonNullable<OpenAIMessage['tool_calls']> = [];

  const collect = (block: JsonRecord) => {
    if (block.type === 'text' && typeof block.text === 'string') {
      text += block.text;
    } else if (block.type === 'thinking' && typeof block.thinking === 'string') {
      reasoning += block.thinking;
    } else if (block.type === 'image') {
      const image = imageBlockToImagePart(block);
      if (image) images.push(image);
    } else if (block.type === 'tool_use') {
      const name = typeof block.name === 'string' ? block.name : 'unknown';
      toolCalls.push({
        id: typeof block.id === 'string' ? block.id : randomUUID(),
        type: 'function',
        function: {
          name:
            typeof block.toolset_name === 'string'
              ? toolsetFunctionName(block.toolset_name, name, toolsetNames)
              : name,
          arguments: safeJsonStringify(block.input ?? {}),
        },
      });
    }
  };

  if (typeof content === 'string') {
    text = content;
  } else if (Array.isArray(content)) {
    for (const block of content) {
      if (isRecord(block)) collect(block);
    }
  }

  if (!text && toolCalls.length === 0 && !reasoning && images.length === 0) return [];
  const message: OpenAIMessage = { role: 'assistant', content: text || null };
  if (toolCalls.length > 0) message.tool_calls = toolCalls;
  if (reasoning) message.reasoning_content = reasoning;
  if (images.length > 0) message.images = images;
  return [message];
}

function splitToolResultContent(content: unknown): {
  toolContent: string;
  imageParts: JsonRecord[];
} {
  // Tool messages are text-only in chat_completions, so a nested image block
  // would otherwise ride inside the stringified tool output as raw base64 —
  // which downstream providers tokenize as TEXT at roughly 1.5 chars/token
  // (a single screenshot becomes 100K+ input tokens). Pull images and inline
  // documents out for a follow-up user message and leave a short placeholder
  // in the tool output.
  if (!Array.isArray(content)) {
    return { toolContent: safeJsonStringify(content), imageParts: [] };
  }
  const imageParts: JsonRecord[] = [];
  const sanitized = content.map((block) => {
    if (isRecord(block) && block.type === 'document') {
      const file = documentBlockToParts(block).find((part) => part.type === 'file');
      if (!file) return block;
      imageParts.push(file);
      return { type: 'text', text: '[file attached below]' };
    }
    if (!isRecord(block) || block.type !== 'image') return block;
    const part = imageBlockToImagePart(block);
    if (!part) return block;
    imageParts.push(part);
    return { type: 'text', text: '[image attached below]' };
  });
  return { toolContent: safeJsonStringify(sanitized), imageParts };
}

function flushToolImages(messages: OpenAIMessage[], pendingToolImages: JsonRecord[]): void {
  if (pendingToolImages.length === 0) return;
  messages.push({
    role: 'user',
    content: [
      {
        type: 'text',
        text: pendingToolImages.some((part) => part.type === 'file')
          ? 'Files from the preceding tool result:'
          : 'Images from the preceding tool result:',
      },
      ...pendingToolImages,
    ],
  });
  pendingToolImages.length = 0;
}

/**
 * A `document` / `search_result` block as chat parts (harness-anthropic-sdk
 * G5). Plain text and nested content become text; a base64 PDF becomes an
 * OpenAI `file` part; anything else is named in a text note instead of being
 * dropped without a trace.
 */
function documentBlockToParts(block: JsonRecord): JsonRecord[] {
  const title = typeof block.title === 'string' && block.title ? `${block.title}\n` : '';
  if (block.type === 'search_result') {
    const source = typeof block.source === 'string' ? ` (${block.source})` : '';
    const text = Array.isArray(block.content) ? systemToString(block.content) : '';
    return [{ type: 'text', text: `${title}${text}${source}`.trim() }];
  }
  const source = isRecord(block.source) ? block.source : {};
  if (source.type === 'text' && typeof source.data === 'string') {
    return [{ type: 'text', text: `${title}${source.data}` }];
  }
  if (source.type === 'content') {
    const content = source.content;
    if (typeof content === 'string') return [{ type: 'text', text: `${title}${content}` }];
    if (Array.isArray(content)) {
      return content.filter(isRecord).flatMap((part): JsonRecord[] => {
        if (part.type === 'text' && typeof part.text === 'string')
          return [{ type: 'text', text: part.text }];
        const image = part.type === 'image' ? imageBlockToImagePart(part) : null;
        return image ? [image] : [];
      });
    }
  }
  if (source.type === 'base64' && typeof source.data === 'string') {
    const mediaType = typeof source.media_type === 'string' ? source.media_type : 'application/pdf';
    const filename = typeof block.title === 'string' && block.title ? block.title : 'document.pdf';
    return [
      { type: 'file', file: { filename, file_data: `data:${mediaType};base64,${source.data}` } },
    ];
  }
  if (source.type === 'url' && typeof source.url === 'string') {
    return [{ type: 'text', text: `${title}[Document: ${source.url}]` }];
  }
  return [
    {
      type: 'text',
      text: `[A document attachment (source type "${String(source.type ?? 'unknown')}") was omitted: this route cannot carry it.]`,
    },
  ];
}

function buildUserMessages(content: unknown, pendingToolImages: JsonRecord[]): OpenAIMessage[] {
  // Walk Anthropic content blocks in input order and emit chat_completions
  // messages without reshuffling. Each `tool_result` becomes a standalone
  // `role: tool` message; intermediate text/image blocks accumulate into a
  // user message that flushes either before the next `tool_result` or at
  // the end of the turn. Preserves the relative order of tool_result blocks
  // vs. surrounding text in mixed-content user turns.
  if (typeof content === 'string') {
    const messages: OpenAIMessage[] = [];
    flushToolImages(messages, pendingToolImages);
    if (content) messages.push({ role: 'user', content });
    return messages;
  }
  if (!Array.isArray(content)) return [];

  const messages: OpenAIMessage[] = [];
  let pendingParts: JsonRecord[] = [];

  const flushPendingUser = () => {
    if (pendingParts.length === 0) return;
    const hasNonText = pendingParts.some((p) => p.type !== 'text');
    if (hasNonText) {
      messages.push({ role: 'user', content: pendingParts });
    } else {
      const text = pendingParts.map((p) => (typeof p.text === 'string' ? p.text : '')).join('');
      if (text) messages.push({ role: 'user', content: text });
    }
    pendingParts = [];
  };

  for (const block of content) {
    if (!isRecord(block)) continue;
    if (block.type === 'tool_result') {
      flushPendingUser();
      const { toolContent, imageParts } = splitToolResultContent(block.content);
      messages.push({
        role: 'tool',
        tool_call_id: typeof block.tool_use_id === 'string' ? block.tool_use_id : 'unknown',
        // Chat completions has no error flag on a tool message: the marker
        // keeps the failure visible to the model (#752).
        content: block.is_error === true ? markToolError(toolContent) : toolContent,
      });
      pendingToolImages.push(...imageParts);
    } else if (block.type === 'text' && typeof block.text === 'string') {
      flushToolImages(messages, pendingToolImages);
      pendingParts.push({ type: 'text', text: block.text });
    } else if (block.type === 'image') {
      flushToolImages(messages, pendingToolImages);
      const part = imageBlockToImagePart(block);
      if (part) pendingParts.push(part);
    } else if (block.type === 'document' || block.type === 'search_result') {
      flushToolImages(messages, pendingToolImages);
      // Keep a document apart from the text around it once parts are joined.
      pendingParts.push(
        ...documentBlockToParts(block).map((part) =>
          part.type === 'text' ? { ...part, text: `\n\n${String(part.text)}\n\n` } : part,
        ),
      );
    }
  }
  flushPendingUser();
  return messages;
}

// chatBody is the internal chat-completions view of an inbound Anthropic
// Messages body. The Anthropic wire body is emitted by
// `applyAnthropicMessagesMutations` directly from the inbound body, so this
// translation can lose Anthropic-only tool fields (e.g. server-tool `type`
// tags, omitted input_schema) without affecting upstream behavior *when the
// resolved provider is Anthropic*.
//
// But `chatBody.tools` is also the literal wire payload forwarded to
// non-Anthropic providers reached via the chat-completions wire format (see
// `ProviderClient.forward`'s `needsChatBody` path) — those providers never
// see the native Anthropic body. Tools the client runs (`bash_*`,
// `text_editor_*`...) become functions (client-tools.ts). Server tools
// (`web_search_*`, etc.) have no `input_schema`, and some strict
// chat-completions providers (e.g. MiniMax) reject any function tool whose
// `parameters` field is missing entirely — even though the tool itself can't
// run there regardless. Emitting the same safe empty-object schema used for
// unrecognized tool types (issue #1897) keeps the request well-formed
// without pretending the schema is meaningful (fixes #2754).
function toChatTools(tools: unknown[], toolsetNames: AnthropicToolsetNames): JsonRecord[] {
  return tools.filter(isRecord).flatMap((tool) => {
    const typed = typeof tool.type === 'string' && tool.type !== 'custom';
    if (typed && tool.input_schema === undefined) {
      const functions = anthropicClientToolFunctions(tool, toolsetNames);
      if (functions) return functions;
    }
    return [
      {
        type: 'function',
        function: {
          // A toolset has no name: its type lets the hosted-tool filter find it.
          name: typeof tool.name === 'string' ? tool.name : typed ? tool.type : 'unknown',
          ...(typeof tool.description === 'string' && { description: tool.description }),
          ...(tool.input_schema !== undefined
            ? { parameters: normalizeOpenAiFunctionSchema(tool.input_schema) }
            : typed
              ? { parameters: DEFAULT_CUSTOM_TOOL_INPUT_SCHEMA }
              : {}),
        },
      },
    ];
  });
}

/**
 * Remove Anthropic provider-defined tools from a translated chat-completions
 * body before it is forwarded to a non-Anthropic target.
 *
 * Runs only on the cross-protocol forward path, after routing/scoring already
 * consumed `chatBody`, so the scorer still sees the full tool set. Forwarding
 * these tools would let the model emit a `tool_call` nobody can execute.
 */
export function dropUnsupportedAnthropicTools(
  chatBody: JsonRecord,
  anthropicBody: JsonRecord,
): JsonRecord {
  const unsupported = new Set(unsupportedAnthropicToolNames(anthropicBody));
  if (unsupported.size === 0 || !Array.isArray(chatBody.tools)) return chatBody;

  const tools = chatBody.tools.filter((tool) => {
    if (!isRecord(tool)) return true;
    const fn = isRecord(tool.function) ? tool.function : undefined;
    const name = typeof fn?.name === 'string' ? fn.name : undefined;
    return name === undefined || !unsupported.has(name);
  });
  if (tools.length === chatBody.tools.length) return chatBody;

  const next: JsonRecord = { ...chatBody, tools };
  // OpenAI refuses an empty list, and a tool choice without tools.
  if (tools.length === 0) {
    delete next.tools;
    delete next.tool_choice;
    delete next.parallel_tool_calls;
    return next;
  }
  const choice = next.tool_choice;
  const chosenName =
    isRecord(choice) && isRecord(choice.function) && typeof choice.function.name === 'string'
      ? choice.function.name
      : undefined;
  if (chosenName !== undefined && unsupported.has(chosenName)) next.tool_choice = 'auto';
  return next;
}

function toChatToolChoice(choice: unknown): unknown {
  if (!isRecord(choice)) return undefined;
  if (choice.type === 'auto') return 'auto';
  if (choice.type === 'any') return 'required';
  if (choice.type === 'none') return 'none';
  if (choice.type === 'tool' && typeof choice.name === 'string') {
    return { type: 'function', function: { name: choice.name } };
  }
  return undefined;
}

/**
 * Messages `output_config.format` (json_schema) → Chat `response_format` (#593).
 * Chat Completions requires a schema name, which Messages does not carry.
 */
function toChatResponseFormat(outputConfig: unknown): JsonRecord | undefined {
  if (!isRecord(outputConfig) || !isRecord(outputConfig.format)) return undefined;
  const format = outputConfig.format;
  if (format.type !== 'json_schema' || !isRecord(format.schema)) return undefined;

  const jsonSchema: JsonRecord = {
    name: typeof format.name === 'string' && format.name ? format.name : 'response',
    schema: format.schema,
  };
  if (format.strict !== undefined) jsonSchema.strict = format.strict;
  if (typeof format.description === 'string' && format.description) {
    jsonSchema.description = format.description;
  }
  return { type: 'json_schema', json_schema: jsonSchema };
}

/** Anthropic Messages request → chat_completions request (used for routing/forwarding). */
export function messagesToChatCompletionsRequest(body: JsonRecord): JsonRecord {
  const messages: OpenAIMessage[] = [];
  const pendingToolImages: JsonRecord[] = [];
  const toolsetNames = anthropicToolsetNames(body.tools);

  // API 2026-10-21 allows `role: system` inside `messages`. Many Chat hosts
  // reject a system message mid-conversation, so its text joins the leading
  // system message instead of turning into user text (harness-anthropic-sdk G4).
  const systemParts = [systemToString(body.system)];
  const inputMessages = Array.isArray(body.messages) ? body.messages : [];
  for (const item of inputMessages) {
    if (isRecord(item) && item.role === 'system') systemParts.push(systemToString(item.content));
  }
  const systemText = systemParts.filter(Boolean).join('\n\n');
  if (systemText) messages.push({ role: 'system', content: systemText });

  for (const item of inputMessages) {
    if (!isRecord(item)) continue;
    if (item.role === 'system') continue;
    const role = item.role === 'assistant' ? 'assistant' : 'user';
    if (role === 'assistant') {
      flushToolImages(messages, pendingToolImages);
      messages.push(...buildAssistantMessage(item.content, toolsetNames));
    } else {
      messages.push(...buildUserMessages(item.content, pendingToolImages));
    }
  }
  // Anthropic combines consecutive user messages into one logical turn.
  // Keep extracted images buffered across those message boundaries so all
  // sibling tool results stay contiguous in the OpenAI-compatible request.
  flushToolImages(messages, pendingToolImages);

  const chatBody: JsonRecord = { messages };

  if (typeof body.model === 'string') chatBody.model = body.model;
  if (body.max_tokens !== undefined) chatBody.max_tokens = body.max_tokens;
  if (body.temperature !== undefined) chatBody.temperature = body.temperature;
  if (body.top_p !== undefined) chatBody.top_p = body.top_p;
  if (body.stream !== undefined) chatBody.stream = body.stream;
  if (body.metadata !== undefined) chatBody.metadata = body.metadata;
  if (body.stop_sequences !== undefined) chatBody.stop = body.stop_sequences;
  // Anthropic-native fields with no chat_completions analogue. Carried on
  // chatBody so toAnthropicRequest can forward them when the resolved
  // provider is Anthropic. Native OpenAI rejects `thinking` as an unknown
  // parameter, so the forwarding boundary only preserves the lossless case:
  // `thinking: {type: disabled}` becomes reasoning_effort `none` (and only on a
  // model that reasons); every other thinking config is dropped and falls back
  // to the provider's default reasoning (see applyAnthropicThinkingForOpenAi
  // in provider-client).
  if (body.thinking !== undefined) chatBody.thinking = body.thinking;
  if (body.top_k !== undefined) chatBody.top_k = body.top_k;

  const responseFormat = toChatResponseFormat(body.output_config);
  if (responseFormat) chatBody.response_format = responseFormat;

  if (Array.isArray(body.tools)) chatBody.tools = toChatTools(body.tools, toolsetNames);
  const toolChoice = toChatToolChoice(body.tool_choice);
  if (toolChoice !== undefined) chatBody.tool_choice = toolChoice;
  // Anthropic carries the parallel switch on tool_choice; chat_completions has
  // a top-level flag, which OpenAI rejects on a request without tools.
  if (
    isRecord(body.tool_choice) &&
    body.tool_choice.disable_parallel_tool_use === true &&
    Array.isArray(chatBody.tools) &&
    chatBody.tools.length > 0
  ) {
    chatBody.parallel_tool_calls = false;
  }

  return chatBody;
}

const STOP_REASON_MAP: Record<string, string> = {
  stop: 'end_turn',
  length: 'max_tokens',
  model_context_window_exceeded: 'max_tokens',
  repetition_truncation: 'max_tokens',
  tool_calls: 'tool_use',
  // A provider safety filter cut the reply short; Anthropic reports its own
  // policy stops as `refusal`, so clients don't treat it as a finished turn.
  content_filter: 'refusal',
  sensitive: 'refusal',
};

function toAnthropicStopReason(finishReason: unknown): string {
  if (typeof finishReason !== 'string') return 'end_turn';
  return STOP_REASON_MAP[finishReason] ?? 'end_turn';
}

function toAnthropicUsage(usage: unknown): JsonRecord {
  const u = isRecord(usage) ? usage : {};
  const promptTokens = typeof u.prompt_tokens === 'number' ? u.prompt_tokens : 0;
  const outputTokens = typeof u.completion_tokens === 'number' ? u.completion_tokens : 0;
  const promptDetails = isRecord(u.prompt_tokens_details) ? u.prompt_tokens_details : undefined;
  // OpenAI-compat providers (OpenAI chat-completions, DeepSeek, Z.AI, MiniMax, etc.)
  // report cached input under nested `prompt_tokens_details.cached_tokens` instead
  // of the top-level Anthropic-converted key — fall back to it.
  const cacheRead =
    typeof u.cache_read_tokens === 'number'
      ? u.cache_read_tokens
      : typeof u.prompt_cache_hit_tokens === 'number'
        ? u.prompt_cache_hit_tokens
        : typeof u.cached_tokens === 'number'
          ? u.cached_tokens
          : typeof promptDetails?.cached_tokens === 'number'
            ? promptDetails.cached_tokens
            : 0;
  const cacheCreation =
    typeof u.cache_creation_tokens === 'number'
      ? u.cache_creation_tokens
      : typeof u.cache_creation_input_tokens === 'number'
        ? u.cache_creation_input_tokens
        : typeof promptDetails?.cache_write_tokens === 'number'
          ? promptDetails.cache_write_tokens
          : typeof promptDetails?.cache_creation_input_tokens === 'number'
            ? promptDetails.cache_creation_input_tokens
            : 0;
  // Chat-shape prompt_tokens is the full input total (uncached + cache reads +
  // cache creation). Anthropic Messages' input_tokens is the uncached portion
  // only, with cache_read_input_tokens / cache_creation_input_tokens reported
  // separately. Subtract so the round-trip matches Anthropic's native shape.
  const inputTokens = Math.max(0, promptTokens - cacheRead - cacheCreation);
  return {
    input_tokens: inputTokens,
    output_tokens: outputTokens,
    cache_creation_input_tokens: cacheCreation,
    cache_read_input_tokens: cacheRead,
  };
}

function safeParseJson(value: unknown): unknown {
  if (typeof value !== 'string') return value ?? {};
  try {
    return JSON.parse(value);
  } catch {
    return {};
  }
}

/**
 * Reasoning trace of an OpenAI-compatible message or stream delta. DeepSeek
 * names it `reasoning_content`; Ollama and OpenRouter name it `reasoning` (#594).
 */
function reasoningText(record: JsonRecord): string {
  if (typeof record.reasoning_content === 'string' && record.reasoning_content) {
    return record.reasoning_content;
  }
  return typeof record.reasoning === 'string' ? record.reasoning : '';
}

/**
 * A generated image as a content block. Messages has no block for one in an
 * answer, so it takes the shape of an image in a request: a client that knows
 * Messages can read it, and the base64 stays out of the text.
 */
function generatedImageBlock(url: string): JsonRecord {
  const inline = parseDataUrl(url);
  return {
    type: 'image',
    source: inline
      ? { type: 'base64', media_type: inline.mimeType || 'image/png', data: inline.data }
      : { type: 'url', url },
  };
}

export interface ChatToMessagesOptions {
  toolsetNames?: AnthropicToolsetNames;
}

/** Name fields of a tool_use block: a toolset member gets its own name back. */
function toolUseName(name: unknown, options: ChatToMessagesOptions): JsonRecord {
  const wireName = typeof name === 'string' ? name : '';
  return { name: wireName, ...options.toolsetNames?.get(wireName) };
}

/** chat_completions response → Anthropic Messages response. */
export function chatCompletionsResponseToMessages(
  body: JsonRecord,
  model: string,
  options: ChatToMessagesOptions = {},
): JsonRecord {
  const choices = Array.isArray(body.choices) ? body.choices : [];
  const firstChoice = isRecord(choices[0]) ? choices[0] : {};
  const message = isRecord(firstChoice.message) ? firstChoice.message : {};

  const content: JsonRecord[] = [];

  // DeepSeek-style reasoning_content (or Ollama/OpenRouter `reasoning`)
  // surfaced as Anthropic `thinking` blocks. Anthropic clients can echo these
  // back on subsequent turns to satisfy providers (DeepSeek, etc.) that
  // require the reasoning trace.
  const reasoning = reasoningText(message);
  if (reasoning) content.push({ type: 'thinking', thinking: reasoning });

  const text =
    typeof message.content === 'string'
      ? message.content
      : Array.isArray(message.content)
        ? (message.content as Array<JsonRecord>)
            .filter(isRecord)
            .map((p) => (typeof p.text === 'string' ? p.text : ''))
            .join('')
        : '';
  if (text) content.push({ type: 'text', text });

  content.push(...generatedImageUrls(message).map(generatedImageBlock));

  if (Array.isArray(message.tool_calls)) {
    for (const call of message.tool_calls) {
      if (!isRecord(call) || !isRecord(call.function)) continue;
      content.push({
        type: 'tool_use',
        id:
          typeof call.id === 'string' && call.id !== ''
            ? sanitizeToolUseId(call.id)
            : `toolu_${randomUUID().replace(/-/g, '')}`,
        ...toolUseName(call.function.name, options),
        input: safeParseJson(call.function.arguments),
      });
    }
  }

  const hasToolCalls = content.some((b) => b.type === 'tool_use');
  const mappedStop = toAnthropicStopReason(firstChoice.finish_reason);
  // Some OpenAI-compat providers (e.g. Xiaomi/Z.ai) emit finish_reason="stop"
  // alongside tool_calls; Anthropic clients require stop_reason="tool_use" to
  // execute the tool calls instead of ending the turn.
  const stopReason = hasToolCalls && mappedStop === 'end_turn' ? 'tool_use' : mappedStop;

  return {
    id: typeof body.id === 'string' ? body.id : `msg_${randomUUID().replace(/-/g, '')}`,
    type: 'message',
    role: 'assistant',
    model: typeof body.model === 'string' ? body.model : model,
    content,
    stop_reason: stopReason,
    stop_sequence: null,
    usage: toAnthropicUsage(body.usage),
  };
}

interface StreamState {
  options: ChatToMessagesOptions;
  messageId: string;
  model: string;
  startedMessage: boolean;
  // Block-state fields track the *currently open* block of each kind. After a
  // block is stopped, the *Opened flag flips back to false so a subsequent
  // chunk of the same kind allocates a fresh index — supports providers that
  // interleave reasoning_content with content or tool_calls.
  thinkingIndex: number | null;
  thinkingOpened: boolean;
  textIndex: number | null;
  textOpened: boolean;
  toolCalls: Map<number, { id: string; index: number; argBuffer: string; opened: boolean }>;
  // Upstream index, id and name of the latest tool call delta, used to place deltas that carry no index.
  latestToolCall?: { index: number; id?: string; name?: string };
  // Monotonic counter — block indices must keep increasing across the whole
  // stream, including across reopens of the same kind.
  nextBlockIndexCounter: number;
  finalUsage: JsonRecord | null;
  stopReason: string | null;
  endedMessage: boolean;
}

export interface MessagesStreamTransformer {
  transform: (chunk: string) => string | null;
  finalize: () => string | null;
}

export function createMessagesStreamTransformer(
  model: string,
  options: ChatToMessagesOptions = {},
): MessagesStreamTransformer {
  const state: StreamState = {
    options,
    messageId: `msg_${randomUUID().replace(/-/g, '')}`,
    model,
    startedMessage: false,
    thinkingIndex: null,
    thinkingOpened: false,
    textIndex: null,
    textOpened: false,
    toolCalls: new Map(),
    nextBlockIndexCounter: 0,
    finalUsage: null,
    stopReason: null,
    endedMessage: false,
  };

  return {
    transform: (chunk: string) => transformStreamChunk(chunk, state),
    finalize: () => {
      const events = closeStream(state);
      return events.length > 0 ? events.join('') : null;
    },
  };
}

function transformStreamChunk(chunk: string, state: StreamState): string | null {
  const events: string[] = [];
  for (const payload of extractDataPayloads(chunk)) {
    if (state.endedMessage) break;
    if (payload === '[DONE]') continue;
    const data = safeParse(payload);
    if (!data) continue;

    // Terminal upstream errors arrive as OpenAI-shape `{"error":{...}}` chunks
    // (e.g. from the ChatGPT Responses adapter). Surface them as a native
    // Anthropic `error` event instead of dropping them — otherwise closeStream
    // would fabricate a successful empty `end_turn` message.
    if (isRecord(data.error)) {
      events.push(buildStreamErrorEvent(state, data.error));
      break;
    }

    if (!state.startedMessage) {
      events.push(buildMessageStartEvent(state, data));
      state.startedMessage = true;
    }

    const choices = Array.isArray(data.choices) ? data.choices : [];
    if (choices.length === 0 && isRecord(data.usage)) {
      state.finalUsage = toAnthropicUsage(data.usage);
      continue;
    }

    const choice = isRecord(choices[0]) ? choices[0] : null;
    if (!choice) continue;
    const delta = isRecord(choice.delta) ? choice.delta : {};

    // DeepSeek (and other thinking-mode providers) stream reasoning as
    // `delta.reasoning_content` (Ollama/OpenRouter: `delta.reasoning`)
    // separately from `delta.content`. Surface it as
    // an Anthropic `thinking` content block so clients can echo it back on the
    // next turn — the upstream rejects follow-ups that don't return the trace.
    // Reasoning can also arrive *after* text or a tool_use has already started
    // (providers don't guarantee reasoning is fully flushed before content).
    // For text we close it and reopen a fresh thinking block — splitting text
    // across blocks is fine because each Anthropic text block is independent.
    // For an in-progress tool_use we DROP the late reasoning: Thinker's
    // Anthropic-compat layer assumes thinking blocks precede tool_use and
    // replays them in that shape on the next turn, so emitting a transcript
    // like `thinking → tool_use → thinking` would produce a stream we can't
    // safely replay. Keeping the tool_use block contiguous is the more
    // defensible tradeoff than surfacing a fragment that breaks replay.
    const reasoningDelta = reasoningText(delta);
    if (reasoningDelta) {
      if (!hasOpenToolCall(state)) {
        closeTextBlock(state, events);
        if (!state.thinkingOpened) {
          state.thinkingIndex = nextBlockIndex(state);
          events.push(
            formatMessagesEvent('content_block_start', {
              type: 'content_block_start',
              index: state.thinkingIndex,
              content_block: { type: 'thinking', thinking: '' },
            }),
          );
          state.thinkingOpened = true;
        }
        events.push(
          formatMessagesEvent('content_block_delta', {
            type: 'content_block_delta',
            index: state.thinkingIndex,
            delta: { type: 'thinking_delta', thinking: reasoningDelta },
          }),
        );
      }
      // else: silently drop reasoning_content arriving during an open tool_use.
    }

    if (typeof delta.content === 'string' && delta.content.length > 0) {
      closeThinkingBlock(state, events);
      closeOpenToolCalls(state, events);
      if (!state.textOpened) {
        state.textIndex = nextBlockIndex(state);
        events.push(
          formatMessagesEvent('content_block_start', {
            type: 'content_block_start',
            index: state.textIndex,
            content_block: { type: 'text', text: '' },
          }),
        );
        state.textOpened = true;
      }
      events.push(
        formatMessagesEvent('content_block_delta', {
          type: 'content_block_delta',
          index: state.textIndex,
          delta: { type: 'text_delta', text: delta.content },
        }),
      );
    }

    for (const url of generatedImageUrls(delta)) {
      closeThinkingBlock(state, events);
      closeTextBlock(state, events);
      closeOpenToolCalls(state, events);
      const index = nextBlockIndex(state);
      events.push(
        formatMessagesEvent('content_block_start', {
          type: 'content_block_start',
          index,
          content_block: generatedImageBlock(url),
        }),
        formatMessagesEvent('content_block_stop', { type: 'content_block_stop', index }),
      );
    }

    if (Array.isArray(delta.tool_calls)) {
      closeThinkingBlock(state, events);
      closeTextBlock(state, events);
      for (const call of delta.tool_calls) {
        if (!isRecord(call)) continue;
        const callIndex = resolveToolCallIndex(call, state.latestToolCall);
        const sameCall = state.latestToolCall?.index === callIndex;
        const callName = isRecord(call.function) ? call.function.name : undefined;
        state.latestToolCall = {
          index: callIndex,
          id:
            typeof call.id === 'string' && call.id !== ''
              ? call.id
              : sameCall
                ? state.latestToolCall?.id
                : undefined,
          name:
            typeof callName === 'string' && callName !== ''
              ? `${sameCall ? (state.latestToolCall?.name ?? '') : ''}${callName}`
              : sameCall
                ? state.latestToolCall?.name
                : undefined,
        };
        let entry = state.toolCalls.get(callIndex);
        if (!entry) {
          entry = {
            id:
              typeof call.id === 'string' && call.id !== ''
                ? sanitizeToolUseId(call.id)
                : `toolu_${randomUUID().replace(/-/g, '')}`,
            index: nextBlockIndex(state),
            argBuffer: '',
            opened: false,
          };
          state.toolCalls.set(callIndex, entry);
        }
        const fn = isRecord(call.function) ? call.function : {};
        if (!entry.opened) {
          events.push(
            formatMessagesEvent('content_block_start', {
              type: 'content_block_start',
              index: entry.index,
              content_block: {
                type: 'tool_use',
                id: entry.id,
                ...toolUseName(fn.name, state.options),
                input: {},
              },
            }),
          );
          entry.opened = true;
        }
        if (typeof fn.arguments === 'string' && fn.arguments.length > 0) {
          entry.argBuffer += fn.arguments;
          events.push(
            formatMessagesEvent('content_block_delta', {
              type: 'content_block_delta',
              index: entry.index,
              delta: { type: 'input_json_delta', partial_json: fn.arguments },
            }),
          );
        }
      }
    }

    if (choice.finish_reason) {
      state.stopReason = toAnthropicStopReason(choice.finish_reason);
      if (isRecord(data.usage) && !state.finalUsage) {
        state.finalUsage = toAnthropicUsage(data.usage);
      }
    }
  }

  return events.length > 0 ? events.join('') : null;
}

// Monotonic — every kind of block (thinking/text/tool_use) consumes one slot
// here, even on reopens. Anthropic's content_block_* events index from 0
// upward; the index of a reopened block must keep climbing, not collide with
// an earlier one that has already been stopped.
function nextBlockIndex(state: StreamState): number {
  return state.nextBlockIndexCounter++;
}

function closeThinkingBlock(state: StreamState, events: string[]): void {
  if (!state.thinkingOpened || state.thinkingIndex === null) return;
  events.push(
    formatMessagesEvent('content_block_stop', {
      type: 'content_block_stop',
      index: state.thinkingIndex,
    }),
  );
  state.thinkingOpened = false;
}

function closeTextBlock(state: StreamState, events: string[]): void {
  if (!state.textOpened || state.textIndex === null) return;
  events.push(
    formatMessagesEvent('content_block_stop', {
      type: 'content_block_stop',
      index: state.textIndex,
    }),
  );
  state.textOpened = false;
}

function hasOpenToolCall(state: StreamState): boolean {
  for (const entry of state.toolCalls.values()) {
    if (entry.opened) return true;
  }
  return false;
}

function closeOpenToolCalls(state: StreamState, events: string[]): void {
  for (const entry of state.toolCalls.values()) {
    if (!entry.opened) continue;
    events.push(
      formatMessagesEvent('content_block_stop', {
        type: 'content_block_stop',
        index: entry.index,
      }),
    );
    entry.opened = false;
  }
}

function buildMessageStartEvent(state: StreamState, data: JsonRecord): string {
  const usage = isRecord(data.usage) ? toAnthropicUsage(data.usage) : toAnthropicUsage({});
  return formatMessagesEvent('message_start', {
    type: 'message_start',
    message: {
      id: state.messageId,
      type: 'message',
      role: 'assistant',
      model: typeof data.model === 'string' ? data.model : state.model,
      content: [],
      stop_reason: null,
      stop_sequence: null,
      usage,
    },
  });
}

const ANTHROPIC_ERROR_TYPE_BY_STATUS: Record<number, string> = {
  400: 'invalid_request_error',
  401: 'authentication_error',
  403: 'permission_error',
  404: 'not_found_error',
  429: 'rate_limit_error',
  529: 'overloaded_error',
};

function buildStreamErrorEvent(state: StreamState, error: JsonRecord): string {
  // Marking the message ended makes closeStream a no-op, so the error event is
  // the terminal event the client sees (matching Anthropic's own stream
  // protocol, where `error` can end a stream without `message_stop`).
  state.endedMessage = true;
  const message =
    typeof error.message === 'string' && error.message
      ? error.message
      : 'Upstream provider stream failed';
  const status = typeof error.status === 'number' ? error.status : undefined;
  const errorType = (status && ANTHROPIC_ERROR_TYPE_BY_STATUS[status]) || 'api_error';
  return formatMessagesEvent('error', {
    type: 'error',
    error: { type: errorType, message },
  });
}

function closeStream(state: StreamState): string[] {
  if (state.endedMessage) return [];
  const events: string[] = [];

  closeThinkingBlock(state, events);
  closeTextBlock(state, events);
  closeOpenToolCalls(state, events);

  events.push(
    formatMessagesEvent('message_delta', {
      type: 'message_delta',
      delta: {
        // Some upstreams omit finish_reason or send finish_reason="stop" even
        // after emitting tool calls; reporting end_turn would make the harness
        // skip the tools.
        stop_reason:
          state.toolCalls.size > 0 && (!state.stopReason || state.stopReason === 'end_turn')
            ? 'tool_use'
            : (state.stopReason ?? 'end_turn'),
        stop_sequence: null,
      },
      usage: state.finalUsage ?? toAnthropicUsage({}),
    }),
  );
  events.push(formatMessagesEvent('message_stop', { type: 'message_stop' }));
  state.endedMessage = true;
  return events;
}

function extractDataPayloads(chunk: string): string[] {
  const lines = chunk.split('\n').map((line) => line.trim());
  const dataLines = lines.filter((line) => line.startsWith('data:'));
  if (dataLines.length > 0) return dataLines.map((line) => line.slice(5).trim());
  return [chunk.trim()].filter(Boolean);
}

function safeParse(data: string): JsonRecord | null {
  try {
    const parsed = JSON.parse(data);
    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function formatMessagesEvent(event: string, data: JsonRecord): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}
