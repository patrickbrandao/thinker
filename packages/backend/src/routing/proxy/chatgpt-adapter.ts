/**
 * Converts between OpenAI Chat Completions format and the
 * ChatGPT Codex Responses API format used by subscription tokens.
 *
 * Endpoint: POST https://chatgpt.com/backend-api/codex/responses
 */

import { randomUUID } from 'crypto';

import {
  convertAssistantToolCalls,
  convertContent,
  convertTools,
  extractInstructions,
  extractTextContent,
  formatSSE,
  isObjectRecord,
  safeParse,
} from './chatgpt-helpers';
import { chatImagePart, toDataUrl } from './media-parts';
import { OpenAIMessage } from './proxy-types';
import { deduplicateCallIds } from './responses-call-ids';

export class ResponsesSseError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly body: string,
  ) {
    super(message);
    this.name = 'ResponsesSseError';
  }
}

/* ── Request conversion ── */

export interface ToResponsesRequestOptions {
  /**
   * Map `max_tokens` / `max_completion_tokens` → `max_output_tokens`.
   * The ChatGPT subscription backend (`chatgpt.com/backend-api/codex/responses`)
   * rejects `max_output_tokens`, so callers that target that endpoint must
   * leave this disabled. API-key /responses and Copilot /responses accept it.
   */
  mapMaxOutputTokens?: boolean;
  /**
   * Forward the caller's `prompt_cache_key` so same-prefix requests keep
   * their prompt-cache affinity. Opt-in per endpoint: OpenAI's /responses
   * endpoints accept the field, other Responses-shaped backends may reject
   * unknown parameters.
   */
  forwardPromptCacheKey?: boolean;
  /**
   * Explicit upstream streaming mode. Omit to preserve the historical
   * ChatGPT-subscription behavior, which expects SSE collection.
   */
  stream?: boolean;
  /**
   * Map the standard Chat Completions `reasoning_effort` param onto the
   * Responses `reasoning` object, requesting `summary: 'auto'` alongside so
   * the effort yields visible `reasoning_content` (issue #2531 — GPT-5.6
   * doesn't reason at all without it). Opt-in per endpoint: only backends
   * known to accept `reasoning.summary` (OpenAI infrastructure).
   */
  mapReasoningEffort?: boolean;
  /**
   * Forward `verbosity` as `text.verbosity`. Defaults to `mapReasoningEffort`;
   * xAI takes the effort but does not document the verbosity (api-xai G2).
   */
  mapVerbosity?: boolean;
  /**
   * The `reasoning` items that came right before a function call in the turn
   * that produced it (api-openai G7, #516). Chat Completions cannot carry
   * their `encrypted_content`, so they are cached from the response and put
   * back here, ahead of the call, as the Responses API asks of a stateless
   * (`store: false`) tool loop.
   */
  reasoningLookup?: (callId: string) => Record<string, unknown>[] | null;
}

/**
 * Reasoning items are passed on as the provider sent them. One without
 * `encrypted_content` only has an id the stateless server cannot resolve.
 */
function isReplayableReasoningItem(item: Record<string, unknown>): boolean {
  return (
    item.type === 'reasoning' &&
    typeof item.encrypted_content === 'string' &&
    item.encrypted_content !== ''
  );
}

/** The reasoning items that came right before one function call of a turn. */
export interface ExtractedReasoningItems {
  callId: string;
  items: Record<string, unknown>[];
}

/** Receives the reasoning items of a streamed turn, per function call. */
export type ReasoningItemsCallback = (callId: string, items: Record<string, unknown>[]) => void;

function reasoningItemsByCall(output: Record<string, unknown>[]): ExtractedReasoningItems[] {
  const extracted: ExtractedReasoningItems[] = [];
  let pending: Record<string, unknown>[] = [];
  for (const item of output) {
    if (isReplayableReasoningItem(item)) {
      pending.push(item);
    } else if (item.type === 'function_call') {
      if (pending.length > 0 && typeof item.call_id === 'string' && item.call_id) {
        extracted.push({ callId: item.call_id, items: pending });
      }
      pending = [];
    }
  }
  return extracted;
}

export function toResponsesRequest(
  body: Record<string, unknown>,
  model: string,
  options: ToResponsesRequestOptions = {},
): Record<string, unknown> {
  const messages = (body.messages ?? []) as OpenAIMessage[];
  const input: Record<string, unknown>[] = [];
  const customCallIds = new Set<unknown>();

  for (const message of messages) {
    if (message.role === 'system' || message.role === 'developer') continue;

    if (
      message.role === 'assistant' &&
      Array.isArray(message.tool_calls) &&
      message.tool_calls.length > 0
    ) {
      const calls = convertAssistantToolCalls(message.tool_calls);
      for (const call of calls) {
        if (call.type === 'custom_tool_call') customCallIds.add(call.call_id);
      }
      const reasoningBefore = (call: Record<string, unknown>): Record<string, unknown>[] =>
        (options.reasoningLookup?.(call.call_id as string) ?? []).filter(isReplayableReasoningItem);
      // The first call's reasoning opened the turn, so it goes before the text.
      if (calls.length > 0) input.push(...reasoningBefore(calls[0]));
      const assistantText = extractTextContent(message.content);
      if (assistantText) {
        input.push({ role: 'assistant', content: convertContent(assistantText, 'assistant') });
      }
      calls.forEach((call, index) => {
        if (index > 0) input.push(...reasoningBefore(call));
        input.push(call);
      });
      continue;
    }

    if (message.role === 'tool' || message.role === 'function') {
      input.push({
        type: customCallIds.has(message.tool_call_id)
          ? 'custom_tool_call_output'
          : 'function_call_output',
        call_id: typeof message.tool_call_id === 'string' ? message.tool_call_id : randomUUID(),
        output: extractTextContent(message.content) ?? JSON.stringify(message.content ?? ''),
      });
      continue;
    }

    input.push({ role: message.role, content: convertContent(message.content, message.role) });
  }

  const request: Record<string, unknown> = {
    model,
    input: deduplicateCallIds(input),
    stream: options.stream ?? body.stream !== false,
    store: false,
    instructions: extractInstructions(messages),
  };

  // Map Chat Completions token caps to the Responses API field so callers
  // don't silently lose their output limit when routed to /responses.
  // Gated because the ChatGPT subscription backend rejects max_output_tokens.
  if (options.mapMaxOutputTokens) {
    const maxOutputTokens = body.max_completion_tokens ?? body.max_tokens;
    if (typeof maxOutputTokens === 'number') {
      request.max_output_tokens = maxOutputTokens;
    }
  }

  if (
    options.forwardPromptCacheKey &&
    typeof body.prompt_cache_key === 'string' &&
    body.prompt_cache_key
  ) {
    request.prompt_cache_key = body.prompt_cache_key;
  }

  if (isObjectRecord(body.reasoning)) {
    request.reasoning = body.reasoning;
  } else if (options.mapReasoningEffort && typeof body.reasoning_effort === 'string') {
    request.reasoning = { effort: body.reasoning_effort, summary: 'auto' };
  }

  if (isObjectRecord(body.text)) {
    request.text = body.text;
  } else {
    const format = toResponsesTextFormat(body.response_format);
    if (format) request.text = { format };
  }
  // Only OpenAI infrastructure knows `text.verbosity` (gated with the effort).
  if ((options.mapVerbosity ?? options.mapReasoningEffort) && typeof body.verbosity === 'string') {
    request.text = {
      ...(isObjectRecord(request.text) ? request.text : {}),
      verbosity: body.verbosity,
    };
  }

  if (Array.isArray(body.tools)) {
    request.tools = convertTools(body.tools as Record<string, unknown>[]);
    if (body.tools.length > 0) {
      const toolChoice = toResponsesToolChoice(body.tool_choice);
      if (toolChoice !== undefined) request.tool_choice = toolChoice;
      if (typeof body.parallel_tool_calls === 'boolean') {
        request.parallel_tool_calls = body.parallel_tool_calls;
      }
    }
  }

  return request;
}

/**
 * Chat Completions `tool_choice` → Responses `tool_choice`. The string modes
 * are shared; a named function moves its name up a level, matching the flat
 * tool shape `convertTools` produces.
 */
function toResponsesToolChoice(choice: unknown): unknown {
  if (choice === 'auto' || choice === 'none' || choice === 'required') return choice;
  if (
    isObjectRecord(choice) &&
    choice.type === 'function' &&
    isObjectRecord(choice.function) &&
    typeof choice.function.name === 'string'
  ) {
    return { type: 'function', name: choice.function.name };
  }
  if (isObjectRecord(choice) && choice.type === 'custom' && isObjectRecord(choice.custom)) {
    return { type: 'custom', name: choice.custom.name };
  }
  return undefined;
}

/**
 * Chat Completions `response_format` → Responses `text.format`. The Responses
 * API has no `response_format`, so without this a structured-output request
 * routed to a /responses endpoint comes back as free-form prose.
 */
function toResponsesTextFormat(responseFormat: unknown): Record<string, unknown> | undefined {
  if (!isObjectRecord(responseFormat)) return undefined;
  if (responseFormat.type === 'json_object') return { type: 'json_object' };
  if (responseFormat.type !== 'json_schema' || !isObjectRecord(responseFormat.json_schema)) {
    return undefined;
  }

  const jsonSchema = responseFormat.json_schema;
  const format: Record<string, unknown> = { type: 'json_schema' };
  if (jsonSchema.name !== undefined) format.name = jsonSchema.name;
  if (jsonSchema.schema !== undefined) format.schema = jsonSchema.schema;
  if (jsonSchema.strict !== undefined) format.strict = jsonSchema.strict;
  if (typeof jsonSchema.description === 'string' && jsonSchema.description) {
    format.description = jsonSchema.description;
  }
  return format;
}

function textFromReasoningParts(parts: unknown): string {
  if (!Array.isArray(parts)) return '';
  return parts
    .filter(isObjectRecord)
    .map((part) => (typeof part.text === 'string' ? part.text : ''))
    .filter(Boolean)
    .join('\n\n');
}

function reasoningContentFromItem(item: Record<string, unknown>): string {
  return [textFromReasoningParts(item.summary), textFromReasoningParts(item.content)]
    .filter(Boolean)
    .join('\n\n');
}

function responseOutputItems(
  response: Record<string, unknown> | undefined,
): Record<string, unknown>[] {
  const output = Array.isArray(response?.output) ? response.output : [];
  return output.filter(isObjectRecord);
}

function hasResponseOutput(response: Record<string, unknown> | undefined): boolean {
  return Array.isArray(response?.output);
}

function reasoningContentFromOutput(output: Record<string, unknown>[]): string {
  return output
    .filter((item) => item.type === 'reasoning')
    .map(reasoningContentFromItem)
    .filter(Boolean)
    .join('\n\n');
}

/**
 * Prefix-matched so new model generations that rename the summary delta event
 * (issue #2531) keep streaming without a per-model allowlist. Raw
 * chain-of-thought events (`response.reasoning_text*`) never match — Thinker
 * only exposes summaries.
 */
function isReasoningDeltaEvent(eventType: string): boolean {
  return eventType.startsWith('response.reasoning_summary') && eventType.endsWith('.delta');
}

function reasoningDeltaText(data: Record<string, unknown>): string {
  if (typeof data.delta === 'string') return data.delta;
  // Tolerate payloads that nest the text ({"delta":{"text":"..."}}).
  if (isObjectRecord(data.delta) && typeof data.delta.text === 'string') return data.delta.text;
  return '';
}

/** Tracks whether reasoning summary text was already streamed to the client. */
interface ReasoningStreamState {
  streamed: boolean;
  /** True once the stream has emitted any function_call output item / delta. */
  sawToolCall: boolean;
  /** Output indexes that received at least one function_call_arguments delta. */
  argDeltaIndexes?: Set<number>;
  /** Responses `output_index` -> Chat Completions tool call index, in first-seen order. */
  toolCallIndex?: Map<number, number>;
  /** Receives the reasoning items of the turn once it ends (#516). */
  onReasoningItems?: ReasoningItemsCallback;
  /** Finished reasoning and function call items, in stream order. */
  doneItems?: Record<string, unknown>[];
}

/**
 * The terminal event lists the whole output on the API; the ChatGPT backend
 * may leave it empty, so the items of `response.output_item.done` stand in.
 */
function turnReasoningItems(
  response: Record<string, unknown> | undefined,
  doneItems: Record<string, unknown>[] | undefined,
): ExtractedReasoningItems[] {
  const output = responseOutputItems(response);
  return reasoningItemsByCall(output.some(isReplayableReasoningItem) ? output : (doneItems ?? []));
}

function reportTurnReasoningItems(
  response: Record<string, unknown> | undefined,
  state: ReasoningStreamState | undefined,
): void {
  if (!state?.onReasoningItems) return;
  for (const { callId, items } of turnReasoningItems(response, state.doneItems)) {
    state.onReasoningItems(callId, items);
  }
}

function isReasoningOrCallItem(item: unknown): item is Record<string, unknown> {
  return isObjectRecord(item) && (item.type === 'reasoning' || item.type === 'function_call');
}

/**
 * Chat Completions numbers tool calls from 0, and the OpenAI SDKs accumulate
 * them by that index. A Responses `output_index` counts every output item, so
 * a reasoning item first pushes the first function call to 1. With stream
 * state, renumber densely in first-seen order; without it, keep the raw index.
 */
function denseToolCallIndex(state: ReasoningStreamState | undefined, outputIndex: number): number {
  if (!state) return outputIndex;
  state.toolCallIndex ??= new Map();
  let index = state.toolCallIndex.get(outputIndex);
  if (index === undefined) {
    index = state.toolCallIndex.size;
    state.toolCallIndex.set(outputIndex, index);
  }
  return index;
}

/**
 * The terminal `response.completed` / `response.incomplete` events always
 * carry the full reasoning output, whatever the upstream named its delta
 * events. When nothing was streamed incrementally, backfill the summary as a
 * single `reasoning_content` frame ahead of the finish chunk so unrecognized
 * delta shapes degrade to a lump-sum summary instead of losing it.
 */
function reasoningBackfillFrame(
  response: Record<string, unknown> | undefined,
  state: ReasoningStreamState | undefined,
  model: string,
): string {
  if (!state || state.streamed) return '';
  const reasoning = reasoningContentFromOutput(responseOutputItems(response));
  if (!reasoning) return '';
  state.streamed = true;
  return formatSSE({ delta: { reasoning_content: reasoning }, finish_reason: null }, model);
}

/** An `image_generation_call` item as a Chat image part (`message.images[]`). */
function imageFromItem(item: unknown): Record<string, unknown> | null {
  if (!isObjectRecord(item) || item.type !== 'image_generation_call') return null;
  if (typeof item.result !== 'string' || !item.result) return null;
  const format = typeof item.output_format === 'string' ? item.output_format : 'png';
  return chatImagePart(toDataUrl({ mimeType: `image/${format}`, data: item.result }));
}

type ChatToolCall = {
  id: string;
  type: string;
  function?: { name: string; arguments: string };
  custom?: { name: string; input: string };
};

function customToolCall(item: Record<string, unknown>): ChatToolCall {
  return {
    id: typeof item.call_id === 'string' ? item.call_id : randomUUID(),
    type: 'custom',
    custom: {
      name: typeof item.name === 'string' ? item.name : '',
      input: typeof item.input === 'string' ? item.input : '',
    },
  };
}

/* ── Non-streaming response conversion ── */

export function fromResponsesResponse(
  data: Record<string, unknown>,
  model: string,
): Record<string, unknown> & { _extractedReasoningItems?: ExtractedReasoningItems[] } {
  const output = (data.output ?? []) as Record<string, unknown>[];
  const extracted = reasoningItemsByCall(responseOutputItems(data));
  let text = '';
  const reasoningParts: string[] = [];
  const toolCalls: ChatToolCall[] = [];
  const images: Record<string, unknown>[] = [];

  for (const item of output) {
    const image = imageFromItem(item);
    if (image) images.push(image);
    if (item.type === 'custom_tool_call') toolCalls.push(customToolCall(item));
    if (item.type === 'reasoning') {
      const reasoning = reasoningContentFromItem(item);
      if (reasoning) reasoningParts.push(reasoning);
      continue;
    }

    if (item.type === 'message') {
      const content = item.content as { type?: string; text?: string }[] | undefined;
      if (!content) continue;
      for (const part of content) {
        if (part.type === 'output_text' && part.text) text += part.text;
      }
      continue;
    }

    if (item.type === 'function_call') {
      toolCalls.push({
        id: (item.call_id as string) ?? randomUUID(),
        type: 'function',
        function: {
          name: (item.name as string) ?? '',
          arguments: (item.arguments as string) ?? '{}',
        },
      });
    }
  }

  const usage = (data.usage as Record<string, unknown>) ?? {};

  const message: Record<string, unknown> = {
    role: 'assistant',
    content: text || null,
  };
  const reasoningContent = reasoningParts.join('\n\n');
  if (reasoningContent) message.reasoning_content = reasoningContent;

  if (toolCalls.length > 0) {
    message.tool_calls = toolCalls;
  }
  if (images.length > 0) message.images = images;

  return {
    id: `chatcmpl-${randomUUID().replace(/-/g, '').slice(0, 29)}`,
    object: 'chat.completion',
    created: Math.floor(Date.now() / 1000),
    model,
    choices: [
      {
        index: 0,
        message,
        // A truncated or filtered response is `status: "incomplete"`; report it
        // the way the SSE path does rather than as a complete answer.
        finish_reason:
          data.status === 'incomplete'
            ? incompleteFinishReason(data)
            : toolCalls.length > 0
              ? 'tool_calls'
              : 'stop',
      },
    ],
    usage: toChatUsage(usage),
    // Internal side-channel for the response handler, never sent to the client.
    ...(extracted.length > 0 ? { _extractedReasoningItems: extracted } : {}),
  };
}

/* ── Streaming SSE conversion ── */

/**
 * Create a stateful per-stream transformer (must be created once per stream
 * and fed events in order) so the terminal event can backfill reasoning
 * summaries that never streamed as recognizable deltas.
 */
export function createChatGptStreamTransformer(
  model: string,
  onReasoningItems?: ReasoningItemsCallback,
): (chunk: string) => string | null {
  const state: ReasoningStreamState = { streamed: false, sawToolCall: false, onReasoningItems };
  return (chunk) => transformResponsesStreamChunk(chunk, model, state);
}

/**
 * Transform a single Responses API SSE chunk into an OpenAI
 * Chat Completions SSE chunk. Returns null for irrelevant events.
 */
export function transformResponsesStreamChunk(
  chunk: string,
  model: string,
  state?: ReasoningStreamState,
): string | null {
  const lines = chunk.split('\n');
  let eventType = '';
  let dataStr = '';

  for (const line of lines) {
    if (line.startsWith('event: ')) {
      eventType = line.slice(7).trim();
    } else if (line.startsWith('data: ')) {
      dataStr = line.slice(6);
    } else if (line.trim()) {
      dataStr = line.trim();
    }
  }

  if (!eventType && !dataStr) return null;
  // Bedrock Runtime sends frames with no `event:` line; the name is only in `data.type`.
  if (!eventType) {
    const type = safeParse(dataStr)?.type;
    if (typeof type === 'string') eventType = type;
  }

  if (eventType === 'response.output_text.delta') {
    const data = safeParse(dataStr);
    if (!data) return null;
    const delta = typeof data.delta === 'string' ? data.delta : '';
    return formatSSE({ delta: { content: delta }, finish_reason: null }, model);
  }

  if (isReasoningDeltaEvent(eventType)) {
    const data = safeParse(dataStr);
    if (!data) return null;
    const text = reasoningDeltaText(data);
    if (text && state) state.streamed = true;
    return formatSSE({ delta: { reasoning_content: text }, finish_reason: null }, model);
  }

  if (eventType === 'response.function_call_arguments.delta') {
    const data = safeParse(dataStr);
    if (!data) return null;
    const delta = typeof data.delta === 'string' ? data.delta : '';
    const index = typeof data.output_index === 'number' ? data.output_index : 0;
    if (state) (state.argDeltaIndexes ??= new Set()).add(index);
    return toolArgumentsFrame(denseToolCallIndex(state, index), delta, model);
  }

  // Parallel tool calls can arrive with only the `.done` event and no deltas;
  // emit the full arguments then, or the client sees an empty call.
  if (eventType === 'response.function_call_arguments.done') {
    if (!state) return null;
    const data = safeParse(dataStr);
    if (!data) return null;
    const index = typeof data.output_index === 'number' ? data.output_index : 0;
    if (state.argDeltaIndexes?.has(index)) return null;
    const args = typeof data.arguments === 'string' ? data.arguments : '';
    if (!args) return null;
    (state.argDeltaIndexes ??= new Set()).add(index);
    return toolArgumentsFrame(denseToolCallIndex(state, index), args, model);
  }

  if (
    eventType === 'response.custom_tool_call_input.delta' ||
    eventType === 'response.custom_tool_call_input.done'
  ) {
    const data = safeParse(dataStr);
    if (!data) return null;
    const index = typeof data.output_index === 'number' ? data.output_index : 0;
    const done = eventType.endsWith('.done');
    if (done && (!state || state.argDeltaIndexes?.has(index))) return null;
    const input = done ? data.input : data.delta;
    if (typeof input !== 'string' || !input) return null;
    if (state) (state.argDeltaIndexes ??= new Set()).add(index);
    return formatSSE(
      {
        delta: { tool_calls: [{ index: denseToolCallIndex(state, index), custom: { input } }] },
        finish_reason: null,
      },
      model,
    );
  }

  if (eventType === 'response.output_item.added') {
    const data = safeParse(dataStr);
    if (!data) return null;
    const item = isObjectRecord(data.item) ? data.item : undefined;
    if (item?.type === 'custom_tool_call') {
      if (state) state.sawToolCall = true;
      const index = denseToolCallIndex(
        state,
        typeof data.output_index === 'number' ? data.output_index : 0,
      );
      const call = { index, ...customToolCall({ ...item, input: '' }) };
      return formatSSE({ delta: { tool_calls: [call] }, finish_reason: null }, model);
    }
    if (item?.type !== 'function_call') return null;
    if (state) state.sawToolCall = true;
    return formatSSE(
      {
        delta: {
          tool_calls: [
            {
              index: denseToolCallIndex(
                state,
                typeof data.output_index === 'number' ? data.output_index : 0,
              ),
              id: (item.call_id as string) ?? '',
              type: 'function',
              function: { name: (item.name as string) ?? '', arguments: '' },
            },
          ],
        },
        finish_reason: null,
      },
      model,
    );
  }

  if (eventType === 'response.output_item.done') {
    const isImage = dataStr.includes('"image_generation_call"');
    if (!state?.onReasoningItems && !isImage) return null;
    const item = safeParse(dataStr)?.item;
    const image = imageFromItem(item);
    if (image) {
      return formatSSE({ delta: { images: [image] }, finish_reason: null }, model);
    }
    if (!state?.onReasoningItems) return null;
    if (isReasoningOrCallItem(item)) (state.doneItems ??= []).push(item);
    return null;
  }

  if (eventType === 'response.completed') {
    return handleCompletedEvent(dataStr, model, state);
  }

  if (eventType === 'response.incomplete') {
    return handleIncompleteEvent(dataStr, model, state);
  }

  if (eventType === 'error' || eventType === 'response.failed') {
    return handleStreamErrorEvent(dataStr);
  }

  return null;
}

function toolArgumentsFrame(index: number, args: string, model: string): string {
  return formatSSE(
    {
      delta: { tool_calls: [{ index, function: { arguments: args } }] },
      finish_reason: null,
    },
    model,
  );
}

function handleCompletedEvent(
  dataStr: string,
  model: string,
  state?: ReasoningStreamState,
): string {
  const data = safeParse(dataStr);
  const response = isObjectRecord(data?.response) ? data.response : undefined;
  const responseOutput = responseOutputItems(response);
  reportTurnReasoningItems(response, state);
  const hasFunctionCalls = responseOutput.some((item) => item.type === 'function_call');
  const sawToolCall = state?.sawToolCall ?? false;
  const finish = formatSSE(
    { delta: {}, finish_reason: hasFunctionCalls || sawToolCall ? 'tool_calls' : 'stop' },
    model,
    extractResponseUsage(response),
  );
  return `${reasoningBackfillFrame(response, state, model)}${finish}\ndata: [DONE]\n\n`;
}

/**
 * `response.incomplete` is the Responses API's third terminal event (after
 * `response.completed` and `response.failed`) — emitted when generation stops
 * early on `max_output_tokens` or a content filter. Without handling it the
 * stream ends with no finish chunk and clients report an interrupted stream
 * (issue #2212's symptom).
 */
function handleIncompleteEvent(
  dataStr: string,
  model: string,
  state?: ReasoningStreamState,
): string {
  const data = safeParse(dataStr);
  const response = isObjectRecord(data?.response) ? data.response : undefined;
  reportTurnReasoningItems(response, state);
  const finish = formatSSE(
    { delta: {}, finish_reason: incompleteFinishReason(response) },
    model,
    extractResponseUsage(response),
  );
  return `${reasoningBackfillFrame(response, state, model)}${finish}\ndata: [DONE]\n\n`;
}

function incompleteFinishReason(response: Record<string, unknown> | undefined): string {
  const details = isObjectRecord(response?.incomplete_details)
    ? response.incomplete_details
    : undefined;
  return details?.reason === 'content_filter' ? 'content_filter' : 'length';
}

function extractResponseUsage(
  response: Record<string, unknown> | undefined,
): Record<string, unknown> | undefined {
  const responseUsage = response?.usage as Record<string, unknown> | undefined;
  if (!responseUsage) return undefined;
  return toChatUsage(responseUsage);
}

/** Responses API usage → Chat Completions usage, keeping reasoning tokens. */
function toChatUsage(usage: Record<string, unknown>): Record<string, unknown> {
  const inputDetails = usage.input_tokens_details as Record<string, number> | undefined;
  const outputDetails = usage.output_tokens_details as Record<string, unknown> | undefined;
  const cacheRead = inputDetails?.cached_tokens ?? 0;
  const cacheCreation =
    inputDetails?.cache_write_tokens ?? inputDetails?.cache_creation_input_tokens ?? 0;
  const chatUsage: Record<string, unknown> = {
    prompt_tokens: (usage.input_tokens as number) ?? 0,
    completion_tokens: (usage.output_tokens as number) ?? 0,
    total_tokens: (usage.total_tokens as number) ?? 0,
    // Where Chat Completions clients read the cache split (harness-vercel-ai-sdk G7).
    prompt_tokens_details: { cached_tokens: cacheRead, cache_write_tokens: cacheCreation },
    cache_read_tokens: cacheRead,
    cache_creation_tokens: cacheCreation,
  };
  if (typeof outputDetails?.reasoning_tokens === 'number') {
    chatUsage.completion_tokens_details = { reasoning_tokens: outputDetails.reasoning_tokens };
  }
  return chatUsage;
}

function handleStreamErrorEvent(dataStr: string): string {
  const data = safeParse(dataStr) ?? {};
  const err = buildResponsesSseError(data);
  const parsedBody = safeParse(err.body);
  const parsedError = isObjectRecord(parsedBody?.error) ? parsedBody.error : {};
  const message =
    typeof parsedError.message === 'string' && parsedError.message
      ? parsedError.message
      : err.message;
  const code = typeof parsedError.code === 'string' ? parsedError.code : undefined;
  const type = typeof parsedError.type === 'string' ? parsedError.type : 'upstream_error';
  const payload = {
    error: {
      message,
      type,
      status: err.status,
      ...(code ? { code } : {}),
    },
  };
  return `data: ${JSON.stringify(payload)}\n\ndata: [DONE]\n\n`;
}

/* ── Non-streaming SSE collection ── */

/**
 * The Codex Responses API always returns SSE even when `stream: false`.
 * This function consumes the SSE text and builds a non-streaming
 * OpenAI Chat Completion response from the collected events.
 */
export function collectChatGptSseResponse(
  sseText: string,
  model: string,
): Record<string, unknown> & { _extractedReasoningItems?: ExtractedReasoningItems[] } {
  let text = '';
  const doneItems: Record<string, unknown>[] = [];
  let extracted: ExtractedReasoningItems[] = [];
  // Map output_index → tool call to handle mixed output items correctly.
  // The output_index from the API refers to position in the full output array
  // (which can include non-function items like messages), so we cannot use a
  // plain array indexed by push order.
  const toolCallMap = new Map<number, ChatToolCall>();
  const images: Record<string, unknown>[] = [];
  let usage: Record<string, unknown> | undefined;
  let hasFunctionCalls = false;
  let finishReasonOverride: string | undefined;
  let reasoningContent = '';

  const events = sseText.split('\n\n');
  for (const event of events) {
    const lines = event.split('\n');
    let eventType = '';
    let dataStr = '';
    for (const line of lines) {
      if (line.startsWith('event: ')) eventType = line.slice(7).trim();
      else if (line.startsWith('data: ')) dataStr = line.slice(6);
    }
    if (!eventType || !dataStr) continue;

    const data = safeParse(dataStr);
    if (!data) continue;

    if (eventType === 'error' || eventType === 'response.failed') {
      throw buildResponsesSseError(data);
    } else if (eventType === 'response.output_text.delta') {
      text += typeof data.delta === 'string' ? data.delta : '';
    } else if (isReasoningDeltaEvent(eventType)) {
      reasoningContent += reasoningDeltaText(data);
    } else if (eventType === 'response.output_item.added') {
      const item = isObjectRecord(data.item) ? data.item : undefined;
      if (item?.type === 'function_call') {
        const idx = typeof data.output_index === 'number' ? data.output_index : toolCallMap.size;
        toolCallMap.set(idx, {
          id: (item.call_id as string) ?? '',
          type: 'function',
          function: { name: (item.name as string) ?? '', arguments: '' },
        });
      }
    } else if (eventType === 'response.output_item.done') {
      if (isReasoningOrCallItem(data.item)) doneItems.push(data.item);
      const image = imageFromItem(data.item);
      if (image) images.push(image);
      if (isObjectRecord(data.item) && data.item.type === 'custom_tool_call') {
        const idx = typeof data.output_index === 'number' ? data.output_index : toolCallMap.size;
        toolCallMap.set(idx, customToolCall(data.item));
      }
    } else if (eventType === 'response.function_call_arguments.delta') {
      const idx = typeof data.output_index === 'number' ? data.output_index : 0;
      const tc = toolCallMap.get(idx);
      if (tc?.function) {
        tc.function.arguments += typeof data.delta === 'string' ? data.delta : '';
      }
    } else if (eventType === 'response.function_call_arguments.done') {
      const idx = typeof data.output_index === 'number' ? data.output_index : 0;
      const tc = toolCallMap.get(idx);
      if (tc?.function && !tc.function.arguments && typeof data.arguments === 'string') {
        tc.function.arguments = data.arguments;
      }
    } else if (eventType === 'response.completed') {
      const response = isObjectRecord(data.response) ? data.response : undefined;
      extracted = turnReasoningItems(response, doneItems);
      usage = extractResponseUsage(response) ?? usage;
      const output = responseOutputItems(response);
      hasFunctionCalls = output.some((item) => item.type === 'function_call');
      if (hasResponseOutput(response)) {
        reasoningContent = reasoningContentFromOutput(output);
      }
    } else if (eventType === 'response.incomplete') {
      const response = isObjectRecord(data.response) ? data.response : undefined;
      extracted = turnReasoningItems(response, doneItems);
      usage = extractResponseUsage(response) ?? usage;
      finishReasonOverride = incompleteFinishReason(response);
      if (hasResponseOutput(response)) {
        reasoningContent = reasoningContentFromOutput(responseOutputItems(response));
      }
    }
  }

  const toolCalls = [...toolCallMap.values()];
  const message: Record<string, unknown> = { role: 'assistant', content: text || null };
  if (reasoningContent) message.reasoning_content = reasoningContent;
  if (toolCalls.length > 0) message.tool_calls = toolCalls;
  if (images.length > 0) message.images = images;

  return {
    id: `chatcmpl-${randomUUID().replace(/-/g, '').slice(0, 29)}`,
    object: 'chat.completion',
    created: Math.floor(Date.now() / 1000),
    model,
    choices: [
      {
        index: 0,
        message,
        finish_reason:
          finishReasonOverride ??
          (hasFunctionCalls || toolCalls.length > 0 ? 'tool_calls' : 'stop'),
      },
    ],
    usage: usage ?? { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
    ...(extracted.length > 0 ? { _extractedReasoningItems: extracted } : {}),
  };
}

export function buildResponsesSseError(data: Record<string, unknown>): ResponsesSseError {
  const response = isObjectRecord(data.response) ? data.response : undefined;
  const error = isObjectRecord(data.error)
    ? data.error
    : isObjectRecord(response?.error)
      ? response.error
      : data;
  const message =
    typeof error.message === 'string' && error.message
      ? error.message
      : 'OpenAI Responses stream failed';
  const code = typeof error.code === 'string' ? error.code : undefined;
  const type = typeof error.type === 'string' ? error.type : undefined;
  const status = statusFromResponsesError(code, type);
  const body = JSON.stringify({
    error: {
      message,
      ...(code ? { code } : {}),
      ...(type ? { type } : {}),
    },
  });
  return new ResponsesSseError(message, status, body);
}

function statusFromResponsesError(code: string | undefined, type: string | undefined): number {
  const value = `${code ?? ''} ${type ?? ''}`.toLowerCase();
  if (value.includes('model_not_found') || value.includes('not_found')) return 404;
  if (value.includes('rate_limit')) return 429;
  if (value.includes('unauthorized') || value.includes('authentication')) return 401;
  if (value.includes('forbidden') || value.includes('permission')) return 403;
  if (value.includes('server')) return 500;
  if (value.includes('context_length_exceeded')) return 400;
  if (value.includes('invalid') || value.includes('bad_request')) return 400;
  return 502;
}
