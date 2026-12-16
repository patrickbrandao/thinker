import {
  toGoogleRequest,
  googleResponseFailure,
  fromGoogleResponse,
  transformGoogleStreamChunk,
  type GoogleStreamChunkResult,
  type GoogleStreamState,
} from './google-adapter';
import {
  applyAnthropicAutomaticCacheControl,
  applyAnthropicLastMessageCacheControl,
  applyAnthropicMessagesMutations,
  hasMessageCacheControl,
  extractThinkingBlocksFromMessagesResponse,
  toAnthropicRequest,
  fromAnthropicResponse,
  transformAnthropicStreamChunk,
  createAnthropicStreamTransformer,
  type AnthropicStreamTransformer,
  type ThinkingBlocksCallback,
} from './anthropic-adapter';
import {
  toResponsesRequest,
  fromResponsesResponse,
  collectChatGptSseResponse,
} from './chatgpt-adapter';
import {
  normalizeOpenAiReasoningDelta,
  type OpenAiReasoningStreamFormat,
} from './reasoning-format';
import { hasFunctionTools } from '../function-tools';
import { parseTransformerPayload } from './sse-parser';

/** Convert a ChatGPT Responses API response to OpenAI format. */
export function convertChatGptResponse(
  body: Record<string, unknown>,
  model: string,
): Record<string, unknown> {
  return fromResponsesResponse(body, model);
}

/**
 * Stateful ChatGPT Responses→OpenAI SSE transformer. Created once per stream
 * so the terminal event can backfill reasoning summaries that never streamed
 * as recognizable deltas.
 */
export { createChatGptStreamTransformer } from './chatgpt-adapter';

/** Convert a Google non-streaming response to OpenAI format. */
export function convertGoogleResponse(
  googleBody: Record<string, unknown>,
  model: string,
): Record<string, unknown> {
  return fromGoogleResponse(googleBody, model);
}

/**
 * Convert a Google SSE chunk to OpenAI SSE format. Pass one `state` (from
 * `createGoogleStreamState`) for every chunk of a stream.
 */
export function convertGoogleStreamChunk(
  chunk: string,
  model: string,
  state?: GoogleStreamState,
): GoogleStreamChunkResult {
  return transformGoogleStreamChunk(chunk, model, state);
}

/** Convert an Anthropic non-streaming response to OpenAI format. */
export function convertAnthropicResponse(
  anthropicBody: Record<string, unknown>,
  model: string,
): Record<string, unknown> {
  return fromAnthropicResponse(anthropicBody, model);
}

/** Convert an Anthropic SSE chunk to OpenAI SSE format. */
export function convertAnthropicStreamChunk(chunk: string, model: string): string | null {
  return transformAnthropicStreamChunk(chunk, model);
}

/** Create a stateful Anthropic stream transformer that tracks usage across events. */
export function createAnthropicTransformer(
  model: string,
  onThinkingBlocks?: ThinkingBlocksCallback,
): AnthropicStreamTransformer {
  return createAnthropicStreamTransformer(model, onThinkingBlocks);
}

// Re-export adapter functions used by ProviderClient.forward()
export {
  applyAnthropicAutomaticCacheControl,
  applyAnthropicLastMessageCacheControl,
  applyAnthropicMessagesMutations,
  hasMessageCacheControl,
  extractThinkingBlocksFromMessagesResponse,
  toGoogleRequest,
  googleResponseFailure,
  toAnthropicRequest,
  toResponsesRequest,
  collectChatGptSseResponse,
};
export type { GoogleStreamChunkResult } from './google-adapter';
export type { ThinkingBlocksCallback } from './anthropic-adapter';
export type { SignatureLookup, ThinkingBlockLookup } from './proxy-types';

// ─── OpenAI wire normalization (used by ProviderClient.forward) ─────────────

// This layer keeps unconditional wire-format adaptations: provider-level
// protocol facts (a field that is simply not part of a given API) and
// cross-protocol translations. Model- and version-specific corrections — a
// parameter that some models accept and others reject — stay out of here: the
// provider error, not a static table, is what can scope such a fix.

/**
 * Providers that use `max_completion_tokens` without a legacy alias rewrite.
 */
const PASSTHROUGH_PROVIDERS = new Set(['openai', 'openrouter']);

/**
 * OpenAI-only fields other providers reject as "extra inputs not permitted".
 * Stripped before forwarding to non-OpenAI, non-OpenRouter providers: these are
 * not part of those wire protocols, so dropping them cannot remove a parameter
 * the target would have honoured.
 */
const OPENAI_ONLY_FIELDS = new Set([
  'store',
  'metadata',
  'service_tier',
  'stream_options',
  'modalities',
  'audio',
  'prediction',
  'reasoning_effort',
  'verbosity',
  'prompt_cache_retention',
  'prompt_cache_options',
]);

/**
 * Non-passthrough endpoints that implement `reasoning_effort` (api-huggingface
 * G1, api-mistral G1, local-ollama G1, plus xAI, DeepSeek, MiniMax and the
 * Atlas Cloud, Eden AI and Requesty gateways).
 */
const REASONING_EFFORT_ENDPOINTS = new Set([
  'atlascloud',
  'edenai',
  'requesty',
  'xai',
  'deepseek',
  'minimax',
  'huggingface',
  'mistral',
  'vertex-openapi',
  'ollama',
  'ollama-cloud',
]);
/**
 * Chat endpoints that get the effort of a translated Messages request
 * (`output_config.effort`) as `reasoning_effort` (#592). OpenAI and OpenRouter
 * are left out: `max` is not an OpenAI level.
 */
const MESSAGES_EFFORT_ENDPOINTS = new Set(['minimax', 'xai', 'deepseek']);

export function acceptsChatReasoningEffort(endpointKey: string): boolean {
  return MESSAGES_EFFORT_ENDPOINTS.has(endpointKey);
}
/**
 * Endpoints that take no Anthropic `thinking` but do take `reasoning_effort`:
 * a disabled thinking becomes effort `none`, an enabled one `high` (Mistral)
 * or the model default (Ollama).
 */
const THINKING_AS_EFFORT: Record<string, 'high' | null> = {
  mistral: 'high',
  ollama: null,
  'ollama-cloud': null,
};
/** Vertex partners: neither `thinking` nor an effort derived from it is documented. */
const NO_THINKING_ENDPOINTS = new Set(['vertex-mistral', 'vertex-openapi']);

const MISTRAL_TOOL_CALL_ID_REGEX = /^[A-Za-z0-9]{9}$/;

/**
 * NVIDIA Nemotron models served through OpenRouter (e.g. `nvidia/nemotron-3-*`)
 * validate request params strictly and reject Anthropic's top-level `thinking`
 * field with a 400 ("Unsupported parameter(s): `thinking`"). NeMo expresses
 * reasoning through `extra_body.chat_template_kwargs.enable_thinking` instead,
 * but OpenRouter is a passthrough provider so we can't inject that shape here —
 * the safe fix is to drop `thinking` for just this family, leaving DeepSeek,
 * Kimi, Gemma, etc. pass through unchanged. Matched on the bare model id so
 * `nvidia/nemotron-3-ultra-550b-a55b` and `nemotron-3-super-120b-a12b` both hit.
 */
const NVIDIA_NEMOTRON_FAMILY_RE = /^nemotron(?:[-_.\d]|$)/i;

/**
 * OpenAI models that require `max_completion_tokens` instead of `max_tokens`.
 * All o-series reasoning models and GPT-5+ (GPT-6 included) use the new parameter.
 */
const OPENAI_MAX_COMPLETION_TOKENS_RE = /^(o\d|gpt-[5-9])/i;

/**
 * Endpoints that ultimately hit OpenAI infrastructure and therefore need
 * `max_tokens` rewritten to `max_completion_tokens` for o-series / GPT-5+.
 * Copilot belongs here because GitHub Copilot proxies these models to OpenAI
 * (issue mnfst/llm-gateway#1849). Custom OpenAI-compatible endpoints (Azure
 * AI Foundry, vLLM, LiteLLM) serving these models reject `max_tokens` the same
 * way (mnfst/llm-gateway#2415).
 */
const OPENAI_MAX_COMPLETION_TOKENS_ENDPOINTS = new Set(['openai', 'copilot', 'custom']);

function usesOpenAiMaxCompletionTokens(endpointKey: string, bareModel: string): boolean {
  return (
    OPENAI_MAX_COMPLETION_TOKENS_ENDPOINTS.has(endpointKey) &&
    OPENAI_MAX_COMPLETION_TOKENS_RE.test(bareModel)
  );
}

export type ReasoningContentCallback = (firstToolCallId: string, content: string) => void;

/**
 * Creates a stateful OpenAI-compatible stream transformer that passes chunks
 * through unchanged while accumulating reasoning_content for tool-call turns.
 */
export function createReasoningContentStreamTransformer(
  onReasoningContent?: ReasoningContentCallback,
  format: OpenAiReasoningStreamFormat = {
    outputStreamDeltaPaths: ['reasoning_content'],
    clientStreamDeltaPath: 'reasoning_content',
  },
): (chunk: string) => string | null {
  let accumulatedReasoning = '';
  let firstToolCallId: string | null = null;
  let storedReasoning = '';

  const storeIfReady = (): void => {
    if (
      onReasoningContent &&
      accumulatedReasoning &&
      firstToolCallId &&
      accumulatedReasoning !== storedReasoning
    ) {
      onReasoningContent(firstToolCallId, accumulatedReasoning);
      storedReasoning = accumulatedReasoning;
    }
  };

  return (chunk: string): string | null => {
    const frame = parseTransformerPayload(chunk);
    let outChunk = frame ? frame.data : chunk;
    try {
      const parsed = JSON.parse(outChunk) as Record<string, unknown>;
      const choice = (parsed.choices as Array<Record<string, unknown>> | undefined)?.[0];
      const delta = choice?.delta as Record<string, unknown> | undefined;

      if (delta) {
        const reasoning = normalizeOpenAiReasoningDelta(delta, format);
        if (reasoning) {
          accumulatedReasoning += reasoning.text;
          if (reasoning.normalized) outChunk = JSON.stringify(parsed);
          storeIfReady();
        }
        const toolCalls = delta.tool_calls as Array<Record<string, unknown>> | undefined;
        if (Array.isArray(toolCalls)) {
          for (const toolCall of toolCalls) {
            if (!toolCall || typeof toolCall !== 'object' || Array.isArray(toolCall)) continue;
            if (firstToolCallId === null && typeof toolCall.id === 'string' && toolCall.id) {
              firstToolCallId = toolCall.id;
            }
          }
          storeIfReady();
        }
      }

      if (choice?.finish_reason === 'tool_calls') storeIfReady();
    } catch {
      // Pass malformed/non-JSON chunks through unchanged.
    }

    return `data: ${outChunk}\n\n`;
  };
}

/**
 * Endpoints that reject a tool-call history out of sequence: every assistant
 * `tool_calls` entry must be answered by a `tool` message right after it, and a
 * `tool` message must answer such an entry. Histories built against laxer
 * providers (DeepSeek, for example) break this when a fallback lands here.
 */
const STRICT_TOOL_SEQUENCE_ENDPOINTS = new Set(['openai']);

function isJsonRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Keeps complete tool-call blocks (an assistant turn with `tool_calls` followed
 * immediately by exactly one `tool` reply per call id) and drops the rest: the
 * incomplete assistant turn keeps its text without `tool_calls`, and its replies
 * and any other orphan `tool` message are removed.
 */
function stripIncompleteToolCallBlocks(messages: unknown[]): unknown[] {
  const result: unknown[] = [];
  for (let i = 0; i < messages.length; i++) {
    const message = messages[i];
    if (!isJsonRecord(message)) {
      result.push(message);
      continue;
    }
    // A tool message reached here is not part of a complete block: orphan.
    if (message.role === 'tool') continue;
    if (
      message.role !== 'assistant' ||
      !Array.isArray(message.tool_calls) ||
      message.tool_calls.length === 0
    ) {
      result.push(message);
      continue;
    }

    const ids = message.tool_calls.map((call) =>
      isJsonRecord(call) && typeof call.id === 'string' && call.id ? call.id : null,
    );
    let end = i + 1;
    while (end < messages.length) {
      const next = messages[end];
      if (!isJsonRecord(next) || next.role !== 'tool') break;
      end += 1;
    }
    const replies = messages.slice(i + 1, end) as Record<string, unknown>[];
    const pending = new Set(ids);
    const complete =
      !pending.has(null) &&
      pending.size === ids.length &&
      replies.length === ids.length &&
      replies.every(
        (reply) => typeof reply.tool_call_id === 'string' && pending.delete(reply.tool_call_id),
      );

    if (complete) {
      result.push(message, ...replies);
    } else {
      const cleaned = { ...message };
      delete cleaned.tool_calls;
      if (cleaned.content === null || cleaned.content === undefined) cleaned.content = '';
      result.push(cleaned);
    }
    i = end - 1;
  }
  return result;
}

/**
 * Drops OpenAI's explicit cache breakpoint (`prompt_cache_breakpoint`) from
 * content parts; no other host has it (harness-openai-sdk G9).
 */
function withoutCacheBreakpoints(content: unknown[]): unknown[] {
  if (!content.some((part) => isJsonRecord(part) && 'prompt_cache_breakpoint' in part)) {
    return content;
  }
  return content.map((part) => {
    if (!isJsonRecord(part) || !('prompt_cache_breakpoint' in part)) return part;
    const cleaned = { ...part };
    delete cleaned.prompt_cache_breakpoint;
    return cleaned;
  });
}

function normalizeOpenAiMessages(rawMessages: unknown, endpointKey: string): unknown {
  if (!Array.isArray(rawMessages)) return rawMessages;
  const messages = STRICT_TOOL_SEQUENCE_ENDPOINTS.has(endpointKey)
    ? stripIncompleteToolCallBlocks(rawMessages)
    : rawMessages;

  const isMistral = endpointKey === 'mistral' || endpointKey === 'vertex-mistral';
  const mistralIdMap = new Map<string, string>();
  const reservedMistralIds = new Set<string>();
  let generatedMistralIdCounter = 0;

  const reserveMistralToolCallId = (toolCallId: unknown): void => {
    if (!isMistral || typeof toolCallId !== 'string') return;
    if (MISTRAL_TOOL_CALL_ID_REGEX.test(toolCallId)) {
      reservedMistralIds.add(toolCallId);
    }
  };

  if (isMistral) {
    for (const message of messages) {
      if (!message || typeof message !== 'object' || Array.isArray(message)) {
        continue;
      }
      const rawMessage = message as Record<string, unknown>;
      if (Array.isArray(rawMessage.tool_calls)) {
        for (const toolCall of rawMessage.tool_calls) {
          if (!toolCall || typeof toolCall !== 'object' || Array.isArray(toolCall)) {
            continue;
          }
          reserveMistralToolCallId((toolCall as Record<string, unknown>).id);
        }
      }
      if ('tool_call_id' in rawMessage) {
        reserveMistralToolCallId(rawMessage.tool_call_id);
      }
    }
  }

  const nextGeneratedMistralId = (): string => {
    do {
      generatedMistralIdCounter += 1;
      const candidate = `tc${generatedMistralIdCounter.toString(36).padStart(7, '0')}`;
      if (!reservedMistralIds.has(candidate)) return candidate;
    } while (true);
  };

  const normalizeMistralToolCallId = (toolCallId: unknown): unknown => {
    if (!isMistral || typeof toolCallId !== 'string') return toolCallId;
    const existing = mistralIdMap.get(toolCallId);
    if (existing) return existing;

    if (MISTRAL_TOOL_CALL_ID_REGEX.test(toolCallId)) {
      mistralIdMap.set(toolCallId, toolCallId);
      reservedMistralIds.add(toolCallId);
      return toolCallId;
    }

    const rewritten = nextGeneratedMistralId();
    mistralIdMap.set(toolCallId, rewritten);
    reservedMistralIds.add(rewritten);
    return rewritten;
  };

  return messages.map((message) => {
    if (!message || typeof message !== 'object' || Array.isArray(message)) {
      return message;
    }

    const normalized = { ...(message as Record<string, unknown>) };

    // OpenRouter dialect fields. Every other OpenAI-compatible host rejects them
    // as unknown message inputs, so their presence is a wire-protocol fact, not a
    // model-specific correction. `reasoning_content` is deliberately NOT touched:
    // it is required by DeepSeek-dialect hosts and rejected by strict hosts
    // serving the same model, a split only the provider error can settle.
    if (endpointKey !== 'openrouter') {
      delete normalized.reasoning;
      delete normalized.reasoning_details;
    }
    delete normalized.reasoning_text;
    if (!PASSTHROUGH_PROVIDERS.has(endpointKey) && Array.isArray(normalized.content)) {
      normalized.content = withoutCacheBreakpoints(normalized.content);
    }

    // Gemini's signature, echoed by a client whose history moved to another provider.
    if (
      Array.isArray(normalized.tool_calls) &&
      normalized.tool_calls.some((call) => isJsonRecord(call) && 'thought_signature' in call)
    ) {
      normalized.tool_calls = normalized.tool_calls.map((call) => {
        if (!isJsonRecord(call)) return call;
        const { thought_signature: _signature, ...rest } = call;
        return rest;
      });
    }

    if (isMistral && Array.isArray(normalized.tool_calls)) {
      normalized.tool_calls = normalized.tool_calls.map((toolCall) => {
        if (!toolCall || typeof toolCall !== 'object' || Array.isArray(toolCall)) {
          return toolCall;
        }
        const normalizedToolCall = { ...(toolCall as Record<string, unknown>) };
        normalizedToolCall.id = normalizeMistralToolCallId(normalizedToolCall.id);
        return normalizedToolCall;
      });
    }

    if (isMistral && 'tool_call_id' in normalized) {
      normalized.tool_call_id = normalizeMistralToolCallId(normalized.tool_call_id);
    }

    return normalized;
  });
}

export interface SanitizeOpenAiBodyOptions {
  /**
   * The upstream rejects `max_tokens` outright, so it is rewritten to
   * `max_completion_tokens`, or dropped when both are present.
   */
  requireMaxCompletionTokens?: boolean;
  /**
   * The upstream accepts `reasoning_effort` but defaults to reasoning, which it
   * rejects next to function tools. Forward the caller's effort, and send
   * `none`, the OpenAI Chat Completions default, when function tools come
   * without one.
   */
  forwardReasoningEffort?: boolean;
  /**
   * The upstream implements `reasoning_effort` (ProviderEndpoint
   * nativeReasoningEffort): keep the caller's value, and turn a disabled
   * `thinking` into `none`. Unlike forwardReasoningEffort, nothing is added
   * when the caller sent no effort.
   */
  nativeReasoningEffort?: boolean;
}

/**
 * Normalize unconditional OpenAI-compatible wire differences. Provider- and
 * model-specific parameter corrections are intentionally left out.
 */
export function sanitizeOpenAiBody(
  body: Record<string, unknown>,
  endpointKey: string,
  model: string,
  options: SanitizeOpenAiBodyOptions = {},
): Record<string, unknown> {
  const passthroughTopLevel = PASSTHROUGH_PROVIDERS.has(endpointKey);

  // Strip vendor prefix (e.g., "openai/gpt-5" → "gpt-5") before matching.
  const bareForRegex = model.includes('/') ? model.substring(model.indexOf('/') + 1) : model;
  const needsMaxCompletionTokens =
    options.requireMaxCompletionTokens === true ||
    usesOpenAiMaxCompletionTokens(endpointKey, bareForRegex);
  const convertMaxTokens =
    needsMaxCompletionTokens && 'max_tokens' in body && !('max_completion_tokens' in body);
  // NVIDIA Nemotron hosts (reached through the OpenRouter passthrough) reject the
  // Anthropic-style top-level `thinking` param; scope the strip to that family so
  // the general OpenRouter passthrough stays untouched (mnfst/llm-gateway#2464).
  const isOpenRouterNemotron =
    endpointKey === 'openrouter' && NVIDIA_NEMOTRON_FAMILY_RE.test(bareForRegex);

  const cleaned: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(body)) {
    if (key === 'messages') {
      cleaned[key] = normalizeOpenAiMessages(value, endpointKey);
      continue;
    }
    // Rewrite max_tokens → max_completion_tokens for OpenAI-backed endpoints that
    // require it (native OpenAI + Copilot for o-series / GPT-5+). Applies in both
    // passthrough and non-passthrough branches.
    if (convertMaxTokens && key === 'max_tokens') {
      cleaned['max_completion_tokens'] = value;
      continue;
    }
    // Both caps were sent: `max_completion_tokens` stays, and the rejected
    // `max_tokens` goes.
    if (options.requireMaxCompletionTokens && key === 'max_tokens') continue;
    if (passthroughTopLevel) {
      // OpenRouter forwards the whole body for most models, but NVIDIA Nemotron
      // hosts validate strictly and reject Anthropic-style `thinking`. Drop it
      // only for that family (see NVIDIA_NEMOTRON_FAMILY_RE) — mirroring the
      // Ollama exception below — so DeepSeek/Kimi/Gemma passthrough is unaffected.
      if (key === 'thinking' && isOpenRouterNemotron) continue;
      cleaned[key] = value;
      continue;
    }
    // xAI, DeepSeek and MiniMax implement `reasoning_effort`; keep it there. Every other
    // non-passthrough provider gets the OpenAI-only field stripped below.
    if (
      key === 'reasoning_effort' &&
      (REASONING_EFFORT_ENDPOINTS.has(endpointKey) ||
        options.forwardReasoningEffort ||
        options.nativeReasoningEffort)
    ) {
      cleaned[key] = value;
      continue;
    }
    if (OPENAI_ONLY_FIELDS.has(key)) continue;
    // Ollama's and Mistral's OpenAI-compatible endpoints do not accept the
    // Anthropic-style `thinking` block (it becomes an effort below); other
    // non-passthrough providers receive it unchanged.
    if (key === 'thinking' && NO_THINKING_ENDPOINTS.has(endpointKey)) continue;
    if (key === 'thinking' && Object.hasOwn(THINKING_AS_EFFORT, endpointKey.toLowerCase()))
      continue;
    if (key === 'max_completion_tokens') {
      // Preserve max_completion_tokens for endpoints that require it; otherwise
      // downconvert to max_tokens for OpenAI-compatible providers that only know
      // the legacy field name.
      if (needsMaxCompletionTokens) {
        cleaned[key] = value;
      } else if (!('max_tokens' in body)) {
        cleaned['max_tokens'] = value;
      }
      continue;
    }
    cleaned[key] = value;
  }
  const thinking = body.thinking as { type?: unknown } | undefined;
  const thinkingKey = endpointKey.toLowerCase();
  if (
    (Object.hasOwn(THINKING_AS_EFFORT, thinkingKey) || options.nativeReasoningEffort) &&
    cleaned.reasoning_effort === undefined &&
    thinking &&
    typeof thinking === 'object'
  ) {
    if (thinking.type === 'disabled') cleaned.reasoning_effort = 'none';
    else if (THINKING_AS_EFFORT[thinkingKey])
      cleaned.reasoning_effort = THINKING_AS_EFFORT[thinkingKey];
  }
  if (
    options.forwardReasoningEffort &&
    cleaned.reasoning_effort === undefined &&
    hasFunctionTools(cleaned.tools)
  ) {
    cleaned.reasoning_effort = 'none';
  }
  return cleaned;
}
