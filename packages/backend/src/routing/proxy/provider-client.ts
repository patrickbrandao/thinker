import { fetchOverSocket } from '../responses-state/upstream-socket';
import { defaultAnthropicMaxTokens } from './anthropic-max-tokens';
import { isSharedFreeKey } from '../../common/constants/subscription-clients';
import { applyOpencodeCallerHeaders } from './opencode-free-caller';
import { createHash } from 'crypto';
import { HttpStatus, Injectable, Logger, Optional } from '@nestjs/common';
import {
  OPENAI_RESPONSES_ONLY_RE,
  openAiToolsNeedResponses,
  stripVendorPrefix,
} from '../../common/constants/openai-models';
import { XAI_RESPONSES_ONLY_RE } from '../../common/constants/xai-models';
import {
  PROVIDER_ENDPOINTS,
  ProviderEndpoint,
  buildEndpointOverride,
  buildSlotEndpoint,
  resolveBedrockEndpointKey,
  resolveEndpointKey,
} from './provider-endpoints';
import { CustomProviderService } from '../custom-provider/custom-provider.service';
import {
  effectiveUrlOverrides,
  inferenceSlotForEndpoint,
  resolveProviderUrl,
  type ProviderUrlConnection,
} from '../provider-urls/provider-urls';
import { applyParamPolicy } from './param-policy';
import type { ProviderParamSpec } from 'thinker-shared';
import { applyLocalRuntimeWire, keepEchoedReasoning } from './local-runtime-wire';
import { fitParamsToRoute } from './param-fit';
import { validatePublicUrl } from '../../common/utils/url-validation';
import { ssrfSafeFetch } from '../../common/utils/ssrf-safe-fetch';
import {
  childScope,
  currentOutboundScope,
  isProviderProxyFailedError,
  outboundFetch,
  runWithOutboundScope,
  summarizeEgress,
  type OutboundScope,
} from '../../common/outbound/outbound-proxy';
import {
  getErrorCause,
  getErrorCode,
  getErrorMessage,
  ProviderUrlBlockedError,
} from './proxy-transport';
import { resolveSubscriptionEndpointKey } from './provider-hooks';
import { isAnthropicHost, mergeAnthropicBeta } from './anthropic-beta';
import { stripModelPrefix } from './model-prefix';
import { mergeExtraHeaders } from './extra-headers';
import { injectOpenAiMessageCacheControl, injectOpenRouterCacheControl } from './cache-injection';
import {
  applyAnthropicAutomaticCacheControl,
  applyAnthropicLastMessageCacheControl,
  applyAnthropicMessagesMutations,
  hasMessageCacheControl,
  toGoogleRequest,
  googleResponseFailure,
  toAnthropicRequest,
  toResponsesRequest,
  sanitizeOpenAiBody,
  acceptsChatReasoningEffort,
  collectChatGptSseResponse as chatGptSseCollector,
  convertChatGptResponse as chatGptResponseConverter,
  createChatGptStreamTransformer as chatGptStreamTransformerFactory,
  convertGoogleResponse as googleResponseConverter,
  convertGoogleStreamChunk as googleStreamChunkConverter,
  convertAnthropicResponse as anthropicResponseConverter,
  convertAnthropicStreamChunk as anthropicStreamChunkConverter,
  createAnthropicTransformer,
  createReasoningContentStreamTransformer as reasoningContentStreamTransformer,
} from './provider-client-converters';
import {
  ForwardOptions,
  ProxyApiMode,
  ProviderWireFormat,
  type ProviderAttemptRef,
} from './proxy-types';
import { CodexSessionAffinity } from './codex-session-affinity';
import { ModelsDevReasoningCatalog } from './reasoning-model-catalog';
import { toNativeResponsesRequest } from './responses-adapter';
import { dropUnsupportedAnthropicTools } from './anthropic-messages-adapter';
import { responsesToolNames, ResponsesToolNames } from './responses-tools';
import type { AnthropicToolsetNames } from './client-tools';
import { prepareTranslatedRequest, type EndpointFormat } from './translated-request';
import { forwardKiroChat } from './kiro-adapter';
import { repairHintsFromChatBody, type RepairHints } from './completion-repair';
import { markProviderSent, timeProviderResponse } from './request-timeline';
import {
  OpencodeCatalogService,
  type OpencodeApiFormat,
  type OpencodeCatalogProvider,
} from '../../model-discovery/opencode-catalog.service';
import { ProviderModelRegistryService } from '../../model-discovery/provider-model-registry.service';
import { qualifyChatGptResponse } from './chatgpt-response-qualifier';
import { isBedrockProvider } from '../bedrock-region';
import { vertexEndpointKey } from '../vertex-deployment';
import { CloudCredentialError, isCloudCredential } from '../cloud-credentials/cloud-credentials';
import { authorizeCloudRequest } from '../cloud-credentials/authorize-request';
import {
  bedrockRuntimeChatNeedsResponses,
  getBedrockRuntimeCapabilities,
} from '../bedrock-runtime-capabilities';

export interface ForwardResult {
  response: Response;
  /** Provider-native protocol emitted at the transport boundary. */
  wireFormat?: ProviderWireFormat;
  /** False only when Thinker produced a response without invoking provider transport. */
  providerCallStarted?: boolean;
  /** Persisted provider-call identity, when request tracking is available. */
  attempt?: ProviderAttemptRef;
  /** True when we converted from Google format (needs SSE transform). */
  isGoogle: boolean;
  /** True when we converted from Anthropic format (needs SSE transform). */
  isAnthropic: boolean;
  /** True when we converted from ChatGPT Responses API format (needs SSE transform). */
  isChatGpt: boolean;
  /** True when the upstream already speaks the public Responses API format. */
  isResponses?: boolean;
  /**
   * True when the upstream is the CodeAssist API (Gemini OAuth flow). The
   * response handler unwraps the `{ response: ... }` envelope before
   * passing the inner body to the standard Google converters.
   */
  isCodeAssist?: boolean;
  /** Internal: original Responses text.format metadata for synthesized Responses bodies. */
  responsesTextFormat?: Record<string, unknown>;
  responsesToolNames?: ResponsesToolNames;
  /** Chat `custom` tools sent as functions: their calls go back as `custom`. */
  chatCustomTools?: ReadonlySet<string>;
  /** Freeform tools whose calls go back as functions with the bare input (Cursor). */
  rawCustomTools?: ReadonlySet<string>;
  /** Anthropic toolset members sent as functions, by function name. */
  anthropicToolsetNames?: AnthropicToolsetNames;
  /** A single SSE event may hold a whole generated image. */
  largeEvents?: boolean;
  /**
   * Set when a custom provider's key pool rotated: the `tenant_providers` row
   * that actually served this call, which callers stamp instead of the key
   * they selected up front.
   */
  servedByKey?: { tenantProviderId: string; keyLabel: string };
  /**
   * Longest gap between two upstream chunks for this call: the connection's
   * override, else a local server's request timeout. Unset: the global
   * STREAM_IDLE_TIMEOUT_MS.
   */
  streamIdleTimeoutMs?: number;
  /** End the stream cleanly once its text loops (#766, per connection). */
  streamLoopGuard?: boolean;
  /** Tools and JSON mode of the Chat Completions body sent upstream (completion-repair.ts). */
  repairHints?: RepairHints;
  /**
   * Called when the stream behind this 200 fails before completing: drops
   * per-session pinning set from it (the Codex turn-state token).
   */
  onStreamFailure?: () => void;
}

function wireFormat(endpoint: ProviderEndpoint): ProviderWireFormat | undefined {
  if (endpoint.format === 'openai') return 'openai_chat_completions';
  if (endpoint.format === 'anthropic') return 'anthropic_messages';
  if (endpoint.format === 'chatgpt') return 'openai_responses';
  if (endpoint.format === 'google') {
    return endpoint.codeAssistEnvelope ? 'google_code_assist' : 'google_generate_content';
  }
  return undefined;
}

const INPUT_WIRE_FORMATS: Record<ProxyApiMode, ProviderWireFormat> = {
  chat_completions: 'openai_chat_completions',
  messages: 'anthropic_messages',
  responses: 'openai_responses',
  systemone: 'typesafe_systemone',
  decisions: 'openai_decisions',
  evaluate: 'typesafe_systemone',
  // Never forwarded through ProviderClient: RerankProxyService owns the call.
  rerank: 'openai_chat_completions',
};

interface BuiltProviderRequest {
  url: string;
  headers: Record<string, string>;
  requestBody: Record<string, unknown>;
}

/**
 * Anthropic-format headers with the caller's beta flags folded in. Thinker's
 * own flags always win their slot; the caller's are appended, so a request that
 * sent none is byte-identical to before.
 */
function withClientAnthropicBeta(
  headers: Record<string, string>,
  clientAnthropicBeta: string | string[] | undefined,
): Record<string, string> {
  const merged = mergeAnthropicBeta(headers['anthropic-beta'], clientAnthropicBeta);
  if (merged === undefined || merged === headers['anthropic-beta']) return headers;
  return { ...headers, 'anthropic-beta': merged };
}

const parsedProviderTimeout = Number.parseInt(process.env.PROVIDER_TIMEOUT_MS ?? '', 10);
const PROVIDER_TIMEOUT_MS =
  Number.isFinite(parsedProviderTimeout) && parsedProviderTimeout > 0
    ? parsedProviderTimeout
    : 180_000;
const QWEN_TOKEN_PLAN_RESPONSES_RE = /^qwen3\.7-max$/i;
const COPILOT_CHAT_COMPLETIONS_ENDPOINT = '/chat/completions';
const COPILOT_RESPONSES_ENDPOINTS = new Set(['/responses', 'ws:/responses']);

/**
 * Narrower than `isAnthropicHost` on purpose, and the two are meant to
 * disagree for a custom provider row pointed at Anthropic.
 *
 * Forwarding a beta header the caller already chose is additive: the request
 * either keeps working or starts working. Injecting a cache breakpoint edits
 * the body, changes prompt-caching behaviour and moves what the tenant is
 * billed. Top-level automatic caching is an Anthropic API feature, so every
 * other Anthropic-format upstream (Bedrock, custom rows, including ones
 * pointed at Anthropic) gets an explicit breakpoint on the last message
 * instead, which is part of the Messages API itself (#3023).
 */
function shouldApplyAnthropicAutomaticCacheControl(endpointKey: string): boolean {
  return endpointKey === 'anthropic';
}

/**
 * The last-message breakpoint costs a cache write, so add it only where it
 * pays back: a Claude model (the family that caches only where marked), a
 * caller that has not placed its own message breakpoints, and a request that
 * is part of a conversation. A lone message without tools is usually a
 * one-shot call (a title, a summary) whose cache would never be read.
 */
function shouldAddConversationCacheBreakpoint(
  model: string,
  apiMode: ForwardOptions['apiMode'],
  inboundBody: Record<string, unknown>,
  requestBody: Record<string, unknown>,
): boolean {
  if (!/claude/i.test(model)) return false;
  // Only native Messages callers reach the upstream with their own message
  // breakpoints; translating Chat Completions drops them.
  if (apiMode === 'messages' && hasMessageCacheControl(inboundBody)) return false;
  const { messages, tools } = requestBody;
  const hasTools = Array.isArray(tools) && tools.length > 0;
  return hasTools || (Array.isArray(messages) && messages.length > 1);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function hasChatCompletionOutput(message: Record<string, unknown>): boolean {
  return Object.entries(message).some(([key, value]) => {
    if (key === 'role' || value == null) return false;
    if (typeof value === 'string' || Array.isArray(value)) return value.length > 0;
    return true;
  });
}

function isEmptyChatCompletion(body: unknown): boolean {
  if (!isRecord(body) || !Array.isArray(body.choices)) return false;
  return body.choices.every(
    (choice) =>
      isRecord(choice) &&
      choice.finish_reason === 'stop' &&
      isRecord(choice.message) &&
      !hasChatCompletionOutput(choice.message),
  );
}

/** Turn a blocked or failed Gemini answer into an error (api-gemini G4). */
async function qualifyGoogleResponse(
  response: Response,
  codeAssist: boolean,
  attempt?: ProviderAttemptRef,
): Promise<Response> {
  if (response.status !== HttpStatus.OK) return response;
  let body: unknown;
  try {
    body = await response.clone().json();
  } catch {
    return response;
  }
  if (!isRecord(body)) return response;
  const inner = codeAssist && isRecord(body.response) ? body.response : body;
  const failure = googleResponseFailure(inner);
  if (!failure) return response;
  await attempt?.finishRecording?.({ type: 'json', body });
  return new Response(JSON.stringify(failure.body), {
    status: failure.status,
    headers: { 'content-type': 'application/json' },
  });
}

async function qualifyEmptyChatCompletion(
  response: Response,
  attempt?: ProviderAttemptRef,
): Promise<Response> {
  if (response.status !== HttpStatus.OK) return response;

  let body: unknown;
  try {
    body = await response.clone().json();
  } catch {
    return response;
  }
  if (!isEmptyChatCompletion(body)) return response;
  await attempt?.finishRecording?.({ type: 'json', body });

  return new Response(
    JSON.stringify({
      error: {
        message: 'Upstream provider returned an empty Chat Completions response',
        type: 'server_error',
        code: 'empty_response',
      },
    }),
    { status: HttpStatus.BAD_GATEWAY, headers: { 'content-type': 'application/json' } },
  );
}

function responsesTextFormat(
  body: Record<string, unknown>,
  apiMode: ForwardOptions['apiMode'],
): Record<string, unknown> | undefined {
  if (apiMode !== 'responses' || !isRecord(body.text) || !isRecord(body.text.format)) {
    return undefined;
  }

  const format = body.text.format;
  if (format.type === 'json_object') return { type: 'json_object' };
  if (format.type !== 'json_schema') return undefined;

  const out: Record<string, unknown> = { type: 'json_schema' };
  if (format.name !== undefined) out.name = format.name;
  if (format.schema !== undefined) out.schema = format.schema;
  if (format.strict !== undefined) out.strict = format.strict;
  if (typeof format.description === 'string' && format.description) {
    out.description = format.description;
  }
  return out;
}

function buildPromptCacheKey(sessionKey: string): string {
  const digest = createHash('sha256').update(sessionKey).digest('hex').slice(0, 32);
  return `thinker-${digest}`;
}

function applyHashedPromptCacheKey(
  body: Record<string, unknown>,
  providerCacheKey: string | undefined,
): void {
  if (typeof body.prompt_cache_key === 'string' && body.prompt_cache_key) return;
  const trimmedCacheKey = providerCacheKey?.trim();
  if (!trimmedCacheKey) return;
  body.prompt_cache_key = buildPromptCacheKey(trimmedCacheKey);
}

// Anthropic metadata.user_id identifies the caller. OpenAI metadata instead
// annotates stored completions, so the equivalent OpenAI field is safety_identifier.
function applyAnthropicUserIdForOpenAi(
  body: Record<string, unknown>,
  source: Record<string, unknown> = body,
): void {
  const metadata = isRecord(source.metadata) ? source.metadata : undefined;
  delete body.metadata;

  const userId = metadata?.user_id;
  if (typeof userId !== 'string' || !userId) return;

  body.safety_identifier =
    userId.length <= 64 ? userId : createHash('sha256').update(userId).digest('hex');
}

// Anthropic thinking configures extended reasoning. OpenAI rejects the field
// as an unknown parameter and expresses the same control as an effort tier, so
// translate instead of forwarding. Only `disabled` has a lossless equivalent
// (`reasoning_effort: none`); adaptive/enabled budgets map to no single effort
// tier and fall back to the provider's default reasoning.
//
// The effort tier is emitted only for models that actually reason: a
// non-reasoning model rejects `reasoning_effort` outright, so for it dropping
// `thinking` is the whole fix.
function anthropicThinkingEffort(
  body: Record<string, unknown>,
  supportsReasoning: boolean,
): 'none' | undefined {
  if (!supportsReasoning) return undefined;
  return isRecord(body.thinking) && body.thinking.type === 'disabled' ? 'none' : undefined;
}

function applyAnthropicThinkingForOpenAi(
  body: Record<string, unknown>,
  supportsReasoning: boolean,
): void {
  if (!('thinking' in body)) return;
  const effort = anthropicThinkingEffort(body, supportsReasoning);
  delete body.thinking;

  if (effort !== undefined && body.reasoning_effort === undefined) {
    body.reasoning_effort = effort;
  }
}

function openRouterCacheMode(model: string): 'anthropic' | 'message' | null {
  const normalized = model.toLowerCase().replace(/^~/, '');
  if (normalized.startsWith('anthropic/')) return 'anthropic';
  if (normalized.startsWith('google/') || normalized.startsWith('qwen/')) return 'message';
  return null;
}

@Injectable()
export class ProviderClient {
  private readonly logger = new Logger(ProviderClient.name);
  private readonly codexAffinity: CodexSessionAffinity;

  constructor(
    @Optional()
    private readonly opencodeCatalog?: OpencodeCatalogService,
    @Optional()
    private readonly modelRegistry?: ProviderModelRegistryService,
    @Optional()
    codexAffinity?: CodexSessionAffinity,
    @Optional()
    private readonly reasoningCatalog?: ModelsDevReasoningCatalog,
  ) {
    this.codexAffinity = codexAffinity ?? new CodexSessionAffinity();
  }

  /** Whether the target model reasons, so an OpenAI effort tier is meaningful. */
  private modelSupportsReasoning(endpointKey: string, model: string): boolean {
    return this.reasoningCatalog?.isReasoningModel(endpointKey, model) === true;
  }

  /**
   * Forwards inside the outbound proxy scope of the serving connection, with
   * a fresh hop list, and stamps where the call went out on the attempt.
   */
  async forward(opts: ForwardOptions): Promise<ForwardResult> {
    const base: OutboundScope = opts.egressScope ??
      currentOutboundScope() ?? {
        tenantId: null,
        sourceType: 'provider',
        sourceId: opts.provider,
        sourceLabel: opts.provider,
        chain: null,
        hops: [],
      };
    const scope = childScope(base, { agentMessageId: opts.attempt?.id ?? null });
    try {
      return await runWithOutboundScope(scope, () => this.forwardInScope(opts));
    } finally {
      if (opts.attempt && scope.hops.length > 0) {
        opts.attempt.egress = { summary: summarizeEgress(scope.hops), hops: scope.hops };
      }
    }
  }

  private async forwardInScope(opts: ForwardOptions): Promise<ForwardResult> {
    const { provider, apiKey, model, stream, signal, extraHeaders, customEndpoint, authType } =
      opts;

    const { endpoint, endpointKey } = await this.resolveEndpoint(
      customEndpoint,
      provider,
      authType,
      model,
      opts.apiMode,
      opts.body,
      opts.urls,
    );
    const isGoogle = endpoint.format === 'google';
    const isAnthropic = endpoint.format === 'anthropic';
    const isResponses = opts.apiMode === 'responses' && endpoint.format === 'chatgpt';
    const isChatGpt = endpoint.format === 'chatgpt' && !isResponses;
    const isCodeAssist = !!endpoint.codeAssistEnvelope;
    const textFormat = responsesTextFormat(opts.body, opts.apiMode);
    const resolvedWireFormat = wireFormat(endpoint);
    const needsChatBody =
      opts.apiMode !== undefined &&
      opts.apiMode !== 'chat_completions' &&
      INPUT_WIRE_FORMATS[opts.apiMode] !== resolvedWireFormat;
    const resolvedChatBody = needsChatBody ? await opts.resolveChatBody?.() : undefined;
    const translated = prepareTranslatedRequest({
      apiMode: opts.apiMode ?? 'chat_completions',
      body: opts.body,
      // Anthropic Messages forwarded to a protocol that cannot execute Anthropic
      // provider-defined tools: strip them from the translated wire body. Native
      // Anthropic routes leave the chat body undefined and keep the server tools.
      chatBody:
        opts.apiMode === 'messages' && resolvedChatBody
          ? dropUnsupportedAnthropicTools(resolvedChatBody, opts.body)
          : resolvedChatBody,
      format: endpoint.format,
      endpointKey,
    });
    const { body, chatBody, droppedTools } = translated;
    const toolDrops = droppedTools.map((type) => `tool ${type} removed`);
    if (droppedTools.length > 0) {
      if (opts.attempt) {
        opts.attempt.droppedTools = droppedTools;
        opts.attempt.paramAdjustments = toolDrops;
      }
      this.logger.log(
        `Translated route ${endpointKey}/${model} cannot run hosted tools, dropped: ` +
          droppedTools.join(', '),
      );
    }
    const restore = {
      ...translated.restore,
      ...(translated.largeEvents ? { largeEvents: true } : {}),
    };

    const bareModel = stripModelPrefix(model, endpointKey);
    if (endpoint.format === 'kiro') {
      const requestSource = chatBody ?? body;
      opts.attempt?.startRecording?.({
        requestBody: requestSource,
        wireFormat: 'kiro_chat',
      });
      markProviderSent(opts.attempt);
      const kiroResponse = await forwardKiroChat({
        apiKey,
        model: bareModel,
        body: requestSource,
        stream,
        signal,
        timeoutMs: PROVIDER_TIMEOUT_MS,
        extraHeaders,
        ...(endpoint.requiresSsrfRevalidation
          ? {
              endpoint: {
                url: endpoint.baseUrl,
                overridden: true,
                allowPrivate: endpoint.allowPrivateDestination !== false,
              },
            }
          : {}),
      });
      const response = timeProviderResponse(kiroResponse, opts.attempt);
      return {
        response,
        isGoogle: false,
        isAnthropic: false,
        isChatGpt: false,
        wireFormat: 'kiro_chat',
        responsesTextFormat: textFormat,
        responsesToolNames:
          opts.apiMode === 'responses' ? responsesToolNames(body.tools) : undefined,
        ...restore,
      };
    }
    const wireChanges: string[] = [];
    // A host that serves OpenAI's own models takes OpenAI's body rules.
    const rulesKey =
      endpoint.openAiModel === undefined
        ? endpointKey
        : endpoint.format === 'chatgpt'
          ? 'openai-responses'
          : 'openai';
    const { url, headers, requestBody } = this.buildRequest({
      endpoint,
      endpointKey: rulesKey,
      provider,
      bareModel,
      model: endpoint.openAiModel ?? model,
      apiKey,
      authType,
      body,
      chatBody,
      apiMode: opts.apiMode,
      stream,
      signatureLookup: opts.signatureLookup,
      thinkingLookup: opts.thinkingLookup,
      thinkingRouteContext: opts.thinkingRouteContext,
      clientAnthropicBeta: opts.clientAnthropicBeta,
      providerResource: opts.providerResource,
      oauthToken: opts.oauthToken,
      sessionKey: opts.sessionKey,
      providerCacheKey: opts.providerCacheKey,
      modelMaxOutputTokens: opts.modelMaxOutputTokens,
      paramSpecs: opts.paramFit?.specs,
      wireChanges,
    });
    const policyApplied = applyParamPolicy(requestBody, {
      endpointKey: rulesKey,
      format: endpoint.format,
      model: endpoint.openAiModel ?? bareModel,
      source: chatBody ?? body,
    });
    if (policyApplied.length > 0) {
      this.logger.debug(
        `Param policy for ${endpointKey}/${bareModel}: ${policyApplied.join(', ')}`,
      );
    }
    if (opts.paramFit) {
      const adjusted = [
        ...wireChanges,
        ...fitParamsToRoute(requestBody, opts.paramFit.specs, opts.paramFit.effortFit),
      ];
      if (adjusted.length > 0) {
        if (opts.attempt) opts.attempt.paramAdjustments = [...toolDrops, ...adjusted];
        this.logger.debug(`Param fit for ${endpointKey}/${bareModel}: ${adjusted.join('; ')}`);
      }
    }
    if (endpointKey === 'copilot' || endpointKey === 'copilot-responses') {
      Object.assign(headers, copilotRequestHeaders(requestBody));
    }

    // The Codex backend only serves prompt-cache hits with session affinity
    // headers the real Codex CLI sends — see CodexSessionAffinity.
    const affinity =
      endpointKey === 'openai-subscription'
        ? this.codexAffinity.prepare(apiKey, requestBody)
        : undefined;
    // Affinity headers are routing-critical and count as adapter headers.
    // Caller-supplied extraHeaders (provider-side session hints, Playground
    // headers) never replace or duplicate any of them — see mergeExtraHeaders.
    let finalHeaders = mergeExtraHeaders(
      affinity ? { ...headers, ...affinity.headers } : headers,
      extraHeaders,
    );
    // The free OpenCode key serves only the OpenCode app (ADR 0016): send the
    // caller's own OpenCode identity rather than Thinker's synthetic one.
    if (opts.opencodeCaller && isSharedFreeKey(provider, apiKey)) {
      finalHeaders = applyOpencodeCallerHeaders(finalHeaders, opts.opencodeCaller);
    }

    const attempt = opts.attempt;
    if (resolvedWireFormat) {
      attempt?.startRecording?.({
        requestBody,
        wireFormat: resolvedWireFormat,
        url,
        headers: finalHeaders,
      });
    }
    this.logger.debug(`Forwarding to ${endpointKey}: ${url.replace(/key=[^&]+/, 'key=***')}`);

    // SSRF defense for user-supplied endpoint URLs (custom providers,
    // subscription resource URLs). This re-check refuses metadata literals,
    // names and plaintext to public hosts early with a clear message; it cannot
    // stop DNS rebinding on its own, so the request itself goes through
    // ssrfSafeFetch, which validates the address it actually connects to.
    // LAN destinations are allowed (local models are a feature), unless the
    // URL was registered by someone the private-URL policy did not allow
    // (`allowPrivateDestination: false`, ADR 0006 item 7).
    if (endpoint.requiresSsrfRevalidation) {
      try {
        await validatePublicUrl(url, { allowPrivate: endpoint.allowPrivateDestination !== false });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        throw new ProviderUrlBlockedError(`Refusing to forward to disallowed URL: ${message}`);
      }
    }

    markProviderSent(attempt);
    const fetched = await this.executeFetch(
      url,
      finalHeaders,
      requestBody,
      signal,
      stream,
      {
        isGoogle,
        isAnthropic,
        isChatGpt,
        isResponses,
        isCodeAssist,
        responsesTextFormat: textFormat,
        responsesToolNames:
          opts.apiMode === 'responses' ? responsesToolNames(body.tools) : undefined,
      },
      endpoint.requiresSsrfRevalidation === true,
      endpoint.timeoutMs,
      endpoint.allowPrivateDestination !== false,
      isCloudCredential(apiKey)
        ? (body) =>
            authorizeCloudRequest(apiKey, {
              method: 'POST',
              url,
              headers: finalHeaders,
              body,
              region: opts.urls?.region,
            })
        : undefined,
    );
    const result = {
      ...fetched,
      ...restore,
      response: timeProviderResponse(fetched.response, attempt),
      // A local server may legitimately pause as long as its request runs.
      ...(endpoint.timeoutMs ? { streamIdleTimeoutMs: endpoint.timeoutMs } : {}),
    };
    const response =
      !stream &&
      endpoint.format === 'openai' &&
      (opts.apiMode === undefined || opts.apiMode === 'chat_completions')
        ? await qualifyEmptyChatCompletion(result.response, attempt)
        : !stream && endpoint.format === 'google'
          ? await qualifyGoogleResponse(result.response, !!endpoint.codeAssistEnvelope, attempt)
          : result.response;
    const qualifiedResult =
      endpointKey === 'openai-subscription'
        ? {
            ...result,
            response: await qualifyChatGptResponse(response, {
              downstreamFormat: isResponses ? 'responses' : 'chat-completions',
            }),
          }
        : { ...result, response };
    const turnState = affinity
      ? this.codexAffinity.capture(
          affinity.storeKey,
          qualifiedResult.response,
          affinity.incarnation,
        )
      : undefined;
    return {
      ...qualifiedResult,
      ...(affinity && turnState
        ? {
            onStreamFailure: () =>
              this.codexAffinity.release(affinity.storeKey, affinity.incarnation, turnState),
          }
        : {}),
      wireFormat: resolvedWireFormat,
      ...(endpoint.format === 'openai'
        ? { repairHints: repairHintsFromChatBody(requestBody) }
        : {}),
    };
  }

  /** The wire format a route would be called with, decided as `forward` does. */
  async resolveWireFormat(
    route: Pick<ForwardOptions, 'customEndpoint' | 'provider' | 'authType' | 'model'>,
    apiMode: ForwardOptions['apiMode'],
    body: Record<string, unknown>,
  ): Promise<EndpointFormat> {
    const { customEndpoint, provider, authType, model } = route;
    const resolved = await this.resolveEndpoint(
      customEndpoint,
      provider,
      authType,
      model,
      apiMode,
      body,
    );
    return resolved.endpoint.format;
  }

  private async resolveEndpoint(
    customEndpoint: ProviderEndpoint | undefined,
    provider: string,
    authType: string | undefined,
    model: string,
    apiMode: ForwardOptions['apiMode'],
    body?: Record<string, unknown>,
    urls?: ProviderUrlConnection,
  ): Promise<{ endpoint: ProviderEndpoint; endpointKey: string }> {
    // Runtime Chat Completions rejects function tools next to reasoning on GPT
    // profiles, so those chat requests go to Runtime Responses instead.
    // `THINKER_BEDROCK_RUNTIME_CHAT_VIA_RESPONSES=false` turns it off.
    const viaResponses =
      body !== undefined &&
      isBedrockProvider(provider) &&
      (apiMode === undefined || apiMode === 'chat_completions') &&
      process.env.THINKER_BEDROCK_RUNTIME_CHAT_VIA_RESPONSES !== 'false' &&
      bedrockRuntimeChatNeedsResponses(model, body);
    // A connection's own inference URL (ADR 0012) replaces the base only
    // after the variant is chosen for the model, so the format choice below
    // (Responses, Anthropic, Google, Mantle or Runtime) still applies. An
    // override beats the region endpoint.
    const ownInference =
      urls !== undefined &&
      !CustomProviderService.isCustom(provider) &&
      Object.keys(effectiveUrlOverrides(urls)).some((slot) => slot.startsWith('inference'));
    if (customEndpoint && !ownInference) {
      const variant = customEndpoint.variantFor?.(body);
      if (variant) {
        variant.allowPrivateDestination = customEndpoint.allowPrivateDestination;
        return { endpoint: variant, endpointKey: 'custom' };
      }
      return this.regionEndpoint(customEndpoint, viaResponses);
    }
    const native = await this.resolveNativeEndpointKey(
      provider,
      authType,
      model,
      apiMode,
      body,
      viaResponses,
    );
    if (ownInference) {
      const target = resolveProviderUrl(urls, inferenceSlotForEndpoint(native));
      if (target?.overridden) {
        return {
          endpoint: buildSlotEndpoint(target.url, native, target.allowPrivate),
          endpointKey: native,
        };
      }
      if (customEndpoint) return this.regionEndpoint(customEndpoint, viaResponses);
    }
    return { endpoint: PROVIDER_ENDPOINTS[native], endpointKey: native };
  }

  /** A stored-region (or custom provider) endpoint, as resolveForwardEndpoint built it. */
  private regionEndpoint(
    customEndpoint: ProviderEndpoint,
    viaResponses: boolean,
  ): { endpoint: ProviderEndpoint; endpointKey: string } {
    // A stored-region connection arrives as the Runtime chat override; swap
    // it for the Responses template on the same host.
    if (viaResponses && customEndpoint.format === 'openai') {
      const responsesEndpoint = buildEndpointOverride(
        customEndpoint.baseUrl,
        'bedrock-runtime-responses',
      );
      responsesEndpoint.allowPrivateDestination = customEndpoint.allowPrivateDestination;
      return { endpoint: responsesEndpoint, endpointKey: 'custom' };
    }
    return { endpoint: customEndpoint, endpointKey: 'custom' };
  }

  /** The endpoint key a model of this provider goes to: the per-model variant. */
  private async resolveNativeEndpointKey(
    provider: string,
    authType: string | undefined,
    model: string,
    apiMode: ForwardOptions['apiMode'],
    body: Record<string, unknown> | undefined,
    viaResponses: boolean,
  ): Promise<string> {
    let resolved = resolveEndpointKey(provider);
    if (!resolved) {
      throw new Error(`No endpoint configured for provider: ${provider}`);
    }
    if (authType === 'subscription') {
      const override = resolveSubscriptionEndpointKey(resolved);
      if (override) resolved = override;
    }
    if (resolved === 'bedrock') {
      resolved = resolveBedrockEndpointKey(model, viaResponses ? 'responses' : apiMode);
    }
    if (resolved === 'vertex') resolved = vertexEndpointKey(model);
    if (resolved === 'qwen-subscription') {
      const bareQwenModel = stripVendorPrefix(model);
      if (apiMode === 'responses' || QWEN_TOKEN_PLAN_RESPONSES_RE.test(bareQwenModel)) {
        resolved = 'qwen-subscription-responses';
      }
    }
    if (apiMode === 'responses' && resolved === 'openai') {
      resolved = 'openai-responses';
    }
    if (apiMode === 'responses' && resolved === 'xai') {
      resolved = 'xai-responses';
    }
    // OpenAI rejects these models on /v1/chat/completions; forward to /v1/responses.
    if (resolved === 'openai' && OPENAI_RESPONSES_ONLY_RE.test(stripVendorPrefix(model))) {
      resolved = 'openai-responses';
    }
    // GPT-6 models reject function tools on /v1/chat/completions (#440).
    if (resolved === 'openai' && openAiToolsNeedResponses(stripVendorPrefix(model), body)) {
      resolved = 'openai-responses';
    }
    // xAI multi-agent models are Responses API-only; route them to /v1/responses
    // while still accepting Chat Completions-shaped client requests.
    if (resolved === 'xai' && XAI_RESPONSES_ONLY_RE.test(stripVendorPrefix(model))) {
      resolved = 'xai-responses';
    }
    if (resolved === 'copilot') {
      const metadataEndpoint = this.resolveCopilotEndpointFromMetadata(model, apiMode);
      if (metadataEndpoint) {
        resolved = metadataEndpoint;
      } else if (OPENAI_RESPONSES_ONLY_RE.test(stripVendorPrefix(model))) {
        // Copilot served the original Codex variants only at /responses before
        // its /models endpoint exposed supported_endpoints.
        resolved = 'copilot-responses';
      }
    }
    if (resolved === 'opencode-go' || resolved === 'opencode') {
      resolved = await this.resolveOpencodeEndpoint(resolved, model);
    }
    if (resolved === 'commandcode') {
      const bareCommandCodeModel = model.startsWith('commandcode/')
        ? model.slice('commandcode/'.length).toLowerCase()
        : model.toLowerCase();
      if (bareCommandCodeModel.startsWith('claude-')) {
        resolved = 'commandcode-anthropic';
      }
    }
    return resolved;
  }

  /**
   * OpenCode and OpenCode Go serve each model on one wire protocol, published
   * in their catalog. Without the catalog (fetch failed), the model family
   * picks it: Claude, MiniMax and Qwen 3.7+ speak Messages, GPT/Grok/Muse speak
   * Responses, Gemini speaks Google, the rest Chat Completions.
   */
  private async resolveOpencodeEndpoint(
    provider: OpencodeCatalogProvider,
    model: string,
  ): Promise<string> {
    const bare = stripVendorPrefix(model).toLowerCase();
    let format: OpencodeApiFormat | null = null;
    if (this.opencodeCatalog) {
      try {
        format = await this.opencodeCatalog.resolveFormat(provider, bare);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        this.logger.warn(`${provider} catalog format lookup failed: ${message}`);
      }
    }
    format ??= opencodeFamilyFormat(provider, bare);
    return format === 'openai' ? provider : `${provider}-${format}`;
  }

  private resolveCopilotEndpointFromMetadata(
    model: string,
    apiMode: ForwardOptions['apiMode'],
  ): 'copilot' | 'copilot-responses' | null {
    const endpoints = this.getCopilotSupportedEndpoints(model);
    if (!endpoints) return null;

    const hasChat = endpoints.has(COPILOT_CHAT_COMPLETIONS_ENDPOINT);
    const hasResponses = Array.from(COPILOT_RESPONSES_ENDPOINTS).some((endpoint) =>
      endpoints.has(endpoint),
    );

    if (apiMode === 'responses') {
      if (hasResponses) return 'copilot-responses';
      if (hasChat) return 'copilot';
      return null;
    }

    if (hasChat) return 'copilot';
    if (hasResponses) return 'copilot-responses';
    return null;
  }

  private getCopilotSupportedEndpoints(model: string): Set<string> | null {
    const bareModel = stripVendorPrefix(model);
    const candidates = Array.from(new Set([model, `copilot/${bareModel}`, bareModel]));

    for (const candidate of candidates) {
      const endpoints = this.modelRegistry?.getModelMetadata(
        'copilot',
        candidate,
      )?.supportedEndpoints;
      if (endpoints && endpoints.length > 0) return new Set(endpoints);
    }

    return null;
  }

  private buildRequest(ctx: {
    endpoint: ProviderEndpoint;
    endpointKey: string;
    provider: string;
    bareModel: string;
    model: string;
    apiKey: string;
    authType: string | undefined;
    body: Record<string, unknown>;
    chatBody?: Record<string, unknown>;
    apiMode?: ForwardOptions['apiMode'];
    stream: boolean;
    signatureLookup?: ForwardOptions['signatureLookup'];
    thinkingLookup?: ForwardOptions['thinkingLookup'];
    thinkingRouteContext?: ForwardOptions['thinkingRouteContext'];
    clientAnthropicBeta?: ForwardOptions['clientAnthropicBeta'];
    providerResource?: string;
    oauthToken?: boolean;
    sessionKey?: string;
    providerCacheKey?: string;
    modelMaxOutputTokens?: number;
    paramSpecs?: readonly ProviderParamSpec[];
    /** Filled with what the endpoint's dialect dropped or changed. */
    wireChanges: string[];
  }): BuiltProviderRequest {
    const { endpoint, endpointKey, bareModel, apiKey, authType, body, chatBody, stream } = ctx;
    // Native matching targets read `body` directly. Cross-protocol targets
    // receive the lazily resolved Chat Completions view as `chatBody`.
    const requestSource = chatBody ?? body;

    if (endpoint.format === 'google') {
      // Google accepts the API key via header (set by buildHeaders below) so
      // we no longer need to embed it in the URL. Keeping the key out of the
      // URL avoids leaking it into upstream proxy / LB access logs.
      const path =
        stream && endpoint.buildStreamPath
          ? endpoint.buildStreamPath(bareModel)
          : endpoint.buildPath(bareModel);
      let url = `${endpoint.baseUrl}${path}`;
      if (stream) url += '?alt=sse';
      const innerBody = toGoogleRequest(requestSource, bareModel, ctx.signatureLookup);
      // New paid Gemini API projects store requests by default since
      // 2026-10-26; Thinker opts out unless THINKER_GEMINI_STORE=true
      // (api-gemini G9, maintainer decision 2026-11-05).
      if (endpointKey === 'google' && process.env.THINKER_GEMINI_STORE !== 'true') {
        innerBody.store = false;
      }
      const requestBody = endpoint.codeAssistEnvelope
        ? // CodeAssist routes by `cloudaicompanionProject` rather than URL
          // path; the project id was stashed in the OAuth blob's `u` field
          // by GeminiOauthService.enrichBlob and travels through the proxy
          // pipeline as `providerResource`.
          { model: bareModel, project: ctx.providerResource ?? '', request: innerBody }
        : innerBody;
      return {
        url,
        headers: endpoint.buildHeaders(apiKey, authType, ctx.oauthToken),
        requestBody,
      };
    }

    if (endpoint.format === 'anthropic') {
      const injectSubscriptionIdentity =
        authType === 'subscription' && !endpoint.skipSubscriptionIdentity;
      const defaultMaxTokens = defaultAnthropicMaxTokens(ctx.modelMaxOutputTokens, stream);
      const thinkingRouteContext = ctx.thinkingRouteContext ?? {
        provider: ctx.provider,
        authType,
        model: ctx.model,
      };
      // When the inbound request is already Anthropic Messages
      // (`POST /v1/messages`) and the resolved upstream is also Anthropic,
      // skip the OpenAI translation round-trip and apply only the additive
      // mutations cache_control + subscription identity + max_tokens
      // default + thinking-block replay. The wire body bypasses translation.
      // This closes the lossy-roundtrip class of
      // bugs that previously dropped Anthropic-native fields (server tool
      // `type` tags, cache_control placement, etc.) — see #1886.
      const requestBody =
        ctx.apiMode === 'messages'
          ? applyAnthropicMessagesMutations(body, {
              injectSubscriptionIdentity,
              thinkingLookup: ctx.thinkingLookup,
              thinkingRouteContext,
              defaultMaxTokens,
            })
          : toAnthropicRequest(requestSource, bareModel, {
              injectSubscriptionIdentity,
              thinkingLookup: ctx.thinkingLookup,
              thinkingRouteContext,
              defaultMaxTokens,
            });
      // The MiniMax subscription speaks Messages; its effort knob is
      // `output_config.effort` (#195). An explicit output_config wins.
      if (endpointKey === 'minimax-subscription' && requestSource.reasoning_effort !== undefined) {
        const outputConfig = (requestBody.output_config ?? {}) as Record<string, unknown>;
        requestBody.output_config = { effort: requestSource.reasoning_effort, ...outputConfig };
      }
      if (endpoint.anthropicBodyVersion) {
        delete requestBody.model;
        requestBody.anthropic_version = endpoint.anthropicBodyVersion;
      } else {
        requestBody.model = bareModel;
      }
      if (stream) requestBody.stream = true;
      if (shouldApplyAnthropicAutomaticCacheControl(endpointKey)) {
        applyAnthropicAutomaticCacheControl(requestBody);
      } else if (shouldAddConversationCacheBreakpoint(bareModel, ctx.apiMode, body, requestBody)) {
        applyAnthropicLastMessageCacheControl(requestBody);
      }
      const path =
        stream && endpoint.buildStreamPath
          ? endpoint.buildStreamPath(bareModel)
          : endpoint.buildPath(bareModel);
      return {
        url: `${endpoint.baseUrl}${path}`,
        headers: withClientAnthropicBeta(
          endpoint.buildHeaders(apiKey, authType, ctx.oauthToken),
          // Native Messages traffic to Anthropic itself, and nothing else.
          //
          // Host, not the registry key: a tenant can reach Anthropic through a
          // custom provider row (endpointKey `custom`) and needs the flags just
          // as much, while the Anthropic-compatible third parties stay out.
          //
          // `messages` only: a translated request reaches Anthropic through the
          // OpenAI->Anthropic converters, which understand just the content
          // blocks they were written for. A beta that introduces a new block
          // type would have its output silently dropped on the way back, which
          // is worse than the 400 we are fixing. Native Messages responses pass
          // through byte-for-byte, so unknown blocks survive there.
          // The Anthropic connection's own base URL counts too: the operator
          // pointed the Anthropic provider there (a proxy, a simulator), and
          // without the flags Claude Code's beta-only fields are refused.
          ctx.apiMode === 'messages' &&
            (isAnthropicHost(endpoint.baseUrl) ||
              endpoint.anthropicAccountOverride === true ||
              endpoint.forwardsAnthropicBeta === true)
            ? ctx.clientAnthropicBeta
            : undefined,
        ),
        requestBody,
      };
    }

    if (endpoint.format === 'chatgpt') {
      // Only OpenAI infrastructure and Bedrock Runtime are known to accept
      // reasoning.summary; other Responses backends may 400 on it. xAI takes
      // `reasoning.effort` and reads the summary for compatibility (api-xai G2).
      const mapReasoningEffort =
        endpointKey === 'openai-subscription' ||
        endpointKey === 'openai-responses' ||
        endpointKey === 'xai-responses' ||
        endpoint.acceptsReasoningSummary === true;
      // The ChatGPT subscription backend rejects max_output_tokens with
      // unsupported_parameter; only opt in for the API-key paths.
      const mapMaxOutputTokens =
        endpointKey === 'openai-responses' ||
        endpointKey === 'copilot-responses' ||
        endpointKey === 'xai-responses' ||
        endpoint.acceptsMaxOutputTokens;
      const thinkingLookup = ctx.thinkingLookup;
      const reasoningRouteContext = ctx.thinkingRouteContext ?? {
        provider: ctx.provider,
        authType,
        model: ctx.model,
      };
      const requestBody =
        ctx.apiMode === 'responses'
          ? // ChatGPT subscription tokens hit the Codex Responses backend, which
            // requires instruction text, list-shaped input, and upstream SSE even
            // when Thinker returns a non-streaming JSON response to the caller.
            // It also rejects sampling/metadata/cache fields the OpenAI SDK
            // routinely sends, so we drop those before forwarding.
            toNativeResponsesRequest(body, bareModel, {
              defaultInstructions: endpointKey === 'openai-subscription',
              inputList: endpointKey === 'openai-subscription',
              forceStream: endpointKey === 'openai-subscription',
              stripCodexUnsupported: endpointKey === 'openai-subscription',
              mapReasoningSummary: mapReasoningEffort,
              mapMaxOutputTokens,
            })
          : toResponsesRequest(requestSource, bareModel, {
              // The subscription backend only serves SSE. Thinker buffers it
              // for non-streaming callers in handleNonStreamResponse.
              stream:
                endpointKey === 'openai-subscription'
                  ? true
                  : endpointKey === 'openai-responses' ||
                      endpointKey === 'xai-responses' ||
                      endpoint.forwardResponsesStream
                    ? ctx.stream
                    : undefined,
              mapMaxOutputTokens,
              // OpenAI and xAI /responses endpoints accept prompt_cache_key.
              // Other Responses-shaped backends may 400 on unknown params.
              forwardPromptCacheKey:
                endpointKey === 'openai-subscription' ||
                endpointKey === 'openai-responses' ||
                endpointKey === 'xai-responses',
              mapReasoningEffort,
              mapVerbosity: mapReasoningEffort && endpointKey !== 'xai-responses',
              // The reasoning items this same route returned with its tool
              // calls, kept by the response handler under the call id (#516).
              reasoningLookup: thinkingLookup
                ? (callId) => thinkingLookup(callId, reasoningRouteContext)
                : undefined,
            });
      if (endpointKey === 'xai-responses' || endpoint.acceptsPromptCacheKey) {
        applyHashedPromptCacheKey(requestBody, ctx.providerCacheKey);
      }
      if (endpointKey === 'openai-responses' && ctx.apiMode === 'messages') {
        applyAnthropicUserIdForOpenAi(requestBody, requestSource);
      }
      // Anthropic Messages carry `thinking`, which the Responses shape has no
      // field for. Translate a disabled request to an explicit no-reasoning
      // effort so the caller's intent survives the cross-protocol route. The
      // same reasoning-support and endpoint gates as the chat path apply:
      // only OpenAI infrastructure accepts `reasoning`, and only a reasoning
      // model accepts the effort tier.
      if (
        (endpointKey === 'openai-responses' || endpointKey === 'openai-subscription') &&
        ctx.apiMode === 'messages'
      ) {
        const effort = anthropicThinkingEffort(
          requestSource,
          this.modelSupportsReasoning('openai', ctx.model),
        );
        if (effort !== undefined && requestBody.reasoning === undefined) {
          requestBody.reasoning = { effort };
        }
      }
      if (endpointKey === 'openai-responses' || endpointKey === 'openai-subscription') {
        applyHashedPromptCacheKey(requestBody, ctx.providerCacheKey);
      }
      // Force upstream streaming for copilot-responses so the SSE collector in
      // handleNonStreamResponse stays the single source of truth. Without this,
      // an explicit `stream: false` from the caller could hand us a plain JSON
      // body that our SSE parser would silently drop (mnfst/llm-gateway#1849).
      if (endpointKey === 'copilot-responses') {
        requestBody.stream = true;
      }
      return {
        url: `${endpoint.baseUrl}${endpoint.buildPath(bareModel)}`,
        headers: endpoint.buildHeaders(apiKey, authType, ctx.oauthToken),
        requestBody,
      };
    }

    // OpenAI-compatible path (default)
    const isBedrockRuntimeGpt =
      isBedrockProvider(ctx.provider) &&
      getBedrockRuntimeCapabilities(ctx.model)?.chatTokenParameter === 'max_completion_tokens';
    const chatSource = endpoint.localType ? keepEchoedReasoning(requestSource) : requestSource;
    const sanitized = sanitizeOpenAiBody(
      chatSource,
      endpoint.chatDialect ?? endpointKey,
      ctx.model,
      {
        // GPT models on Bedrock Runtime reject `max_tokens`, and reject function
        // tools next to their default reasoning effort (mnfst/llm-gateway#3065).
        requireMaxCompletionTokens: isBedrockRuntimeGpt,
        forwardReasoningEffort: isBedrockRuntimeGpt,
        nativeReasoningEffort: endpoint.nativeReasoningEffort === true,
      },
    );
    // The translated Chat body no longer carries the Messages `output_config`.
    // Its effort comes back as `reasoning_effort` where the Chat API implements
    // it, unless the resolved request already has one (#592).
    if (
      ctx.apiMode === 'messages' &&
      acceptsChatReasoningEffort(endpointKey) &&
      isRecord(body.output_config) &&
      typeof body.output_config.effort === 'string'
    ) {
      sanitized.reasoning_effort ??= body.output_config.effort;
    }
    if (stream && endpoint.streamUsageReporting === 'openai_stream_options') {
      const existing =
        typeof sanitized.stream_options === 'object' && sanitized.stream_options !== null
          ? (sanitized.stream_options as Record<string, unknown>)
          : {};
      sanitized.stream_options = { ...existing, include_usage: true };
    }
    const requestBody: Record<string, unknown> = { ...sanitized, model: bareModel, stream };
    if (endpoint.localType) {
      ctx.wireChanges.push(
        ...applyLocalRuntimeWire(requestBody, {
          type: endpoint.localType,
          specs: ctx.paramSpecs ?? [],
          ...(ctx.apiMode === 'messages' ? { messagesBody: body } : {}),
        }),
      );
    }
    if (endpointKey === 'openai') {
      if (ctx.apiMode === 'messages') {
        applyAnthropicUserIdForOpenAi(requestBody);
        applyAnthropicThinkingForOpenAi(
          requestBody,
          this.modelSupportsReasoning(endpointKey, ctx.model),
        );
      }
      applyHashedPromptCacheKey(requestBody, ctx.providerCacheKey);
    }
    if (endpointKey === 'mistral') {
      applyHashedPromptCacheKey(requestBody, ctx.providerCacheKey);
    }
    if (endpoint.acceptsPromptCacheKey) {
      applyHashedPromptCacheKey(requestBody, ctx.providerCacheKey);
    }
    if (endpointKey === 'moonshot') {
      applyHashedPromptCacheKey(requestBody, ctx.providerCacheKey);
    }
    if (endpointKey === 'fireworks') {
      applyHashedPromptCacheKey(requestBody, ctx.providerCacheKey);
    }
    if (endpointKey === 'qwen' || endpointKey === 'qwen-subscription') {
      injectOpenAiMessageCacheControl(requestBody);
    }
    if (endpointKey === 'openrouter') {
      const cacheMode = openRouterCacheMode(ctx.model);
      if (cacheMode) {
        injectOpenRouterCacheControl(requestBody, cacheMode);
        if (cacheMode === 'anthropic') {
          applyAnthropicAutomaticCacheControl(requestBody);
        }
      }
    }
    const chatPath =
      stream && endpoint.buildStreamPath
        ? endpoint.buildStreamPath(bareModel)
        : endpoint.buildPath(bareModel);
    return {
      url: `${endpoint.baseUrl}${chatPath}`,
      headers: endpoint.buildHeaders(apiKey, authType, ctx.oauthToken),
      requestBody,
    };
  }

  private async executeFetch(
    url: string,
    headers: Record<string, string>,
    requestBody: Record<string, unknown>,
    signal: AbortSignal | undefined,
    stream: boolean,
    formatFlags: {
      isGoogle: boolean;
      isAnthropic: boolean;
      isChatGpt: boolean;
      isResponses?: boolean;
      isCodeAssist?: boolean;
      responsesTextFormat?: Record<string, unknown>;
      responsesToolNames?: ResponsesToolNames;
    },
    // User-supplied destination: pin the connection to a validated address.
    pinDestination = false,
    // Per-endpoint upper bound (local servers); PROVIDER_TIMEOUT_MS otherwise.
    timeoutMs = PROVIDER_TIMEOUT_MS,
    // False: the pinned connection also refuses private/LAN addresses.
    allowPrivateDestination = true,
    // Signs the exact body sent (AWS SigV4, Google service account).
    authorize?: (body: string) => Promise<Record<string, string>>,
  ): Promise<ForwardResult> {
    let fetchSignal: AbortSignal;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    let timeoutController: AbortController | undefined;
    if (stream) {
      timeoutController = new AbortController();
      timeout = setTimeout(() => {
        const timeoutError = new Error('Upstream provider request timed out');
        timeoutError.name = 'TimeoutError';
        timeoutController?.abort(timeoutError);
      }, timeoutMs);
      fetchSignal = signal
        ? AbortSignal.any([timeoutController.signal, signal])
        : timeoutController.signal;
    } else {
      const timeoutSignal = AbortSignal.timeout(timeoutMs);
      fetchSignal = signal ? AbortSignal.any([timeoutSignal, signal]) : timeoutSignal;
    }

    let response: Response;
    try {
      const body = JSON.stringify(requestBody);
      const init: RequestInit = {
        method: 'POST',
        headers: authorize ? await authorize(body) : headers,
        body,
        signal: fetchSignal,
        // Block redirect-based SSRF escalation: a hostile upstream could 302
        // to a private/metadata endpoint after our pre-fetch validation.
        redirect: 'error',
      };
      // Both honor the outbound proxy chain of the active scope.
      response = pinDestination
        ? await ssrfSafeFetch(url, init, { allowPrivate: allowPrivateDestination })
        : ((await fetchOverSocket(url, init, requestBody as Record<string, unknown>)) ??
          (await outboundFetch(url, init)));
    } catch (err) {
      // Refused before the provider was called: answered like its own 401, so
      // the key pool and the fallback chain react the same way.
      if (err instanceof CloudCredentialError) {
        return {
          response: new Response(
            JSON.stringify({ error: { message: err.message, type: 'authentication_error' } }),
            { status: err.status, headers: { 'content-type': 'application/json' } },
          ),
          ...formatFlags,
        };
      }
      // Every proxy of the chain failed: its own transport error (502).
      if (isProviderProxyFailedError(err)) throw err;
      const errorLike =
        err !== null && typeof err === 'object'
          ? (err as { message?: unknown; name?: unknown })
          : undefined;
      const message = typeof errorLike?.message === 'string' ? errorLike.message : String(err);
      const redact = (text: string) => text.replace(/key=[^&\s]+/gi, 'key=***');
      // A connect-time SSRF refusal arrives as undici's generic `fetch failed`
      // with the SsrfBlockedError as its cause (#74).
      const blocked = [err, getErrorCause(err)].find((e) => getErrorCode(e) === 'ESSRFBLOCKED');
      if (blocked) throw new ProviderUrlBlockedError(redact(getErrorMessage(blocked) ?? ''));
      // Keep the cause (sanitized): otherwise every connect failure logs only
      // as `fetch failed`. Its message and code only, never the request.
      const cause = getErrorCause(err);
      const sanitizedError = new Error(redact(message), {
        ...(cause !== undefined
          ? {
              cause: Object.assign(new Error(redact(getErrorMessage(cause) ?? String(cause))), {
                ...(getErrorCode(cause) ? { code: getErrorCode(cause) } : {}),
              }),
            }
          : {}),
      });
      if (typeof errorLike?.name === 'string') sanitizedError.name = errorLike.name;
      throw sanitizedError;
    } finally {
      if (timeout) clearTimeout(timeout);
    }

    return { response, ...formatFlags };
  }

  /**
   * Response/stream converters are assigned as properties (not methods) so they
   * delegate straight through to `provider-client-converters` without an extra
   * wrapper frame, while remaining mockable via DI in tests.
   */
  readonly convertChatGptResponse = chatGptResponseConverter;
  readonly createChatGptStreamTransformer = chatGptStreamTransformerFactory;
  readonly convertGoogleResponse = googleResponseConverter;
  readonly convertGoogleStreamChunk = googleStreamChunkConverter;
  readonly convertAnthropicResponse = anthropicResponseConverter;
  readonly convertAnthropicStreamChunk = anthropicStreamChunkConverter;
  readonly createAnthropicStreamTransformer = createAnthropicTransformer;
  readonly createReasoningContentStreamTransformer = reasoningContentStreamTransformer;
  readonly collectChatGptSseResponse = chatGptSseCollector;
}

function opencodeFamilyFormat(
  provider: OpencodeCatalogProvider,
  bareModel: string,
): OpencodeApiFormat {
  if (bareModel.startsWith('claude-')) return 'anthropic';
  if (provider === 'opencode-go' && /^(minimax-|qwen3\.)/.test(bareModel)) return 'anthropic';
  if (/^(gpt-|grok-|muse-)/.test(bareModel)) return 'responses';
  if (bareModel.startsWith('gemini-')) return 'google';
  return 'openai';
}

/**
 * Per-request Copilot headers the official client sends (sub-copilot G3):
 * `Copilot-Vision-Request` when the turn carries an image, and `X-Initiator`
 * (`user` for a fresh user turn, `agent` for tool continuations).
 */
export function copilotRequestHeaders(body: Record<string, unknown>): Record<string, string> {
  const items = (
    Array.isArray(body.messages) ? body.messages : Array.isArray(body.input) ? body.input : []
  ) as Array<Record<string, unknown>>;
  const hasImage = items.some(
    (item) =>
      Array.isArray(item?.content) &&
      (item.content as Array<{ type?: unknown }>).some(
        (part) => part?.type === 'image_url' || part?.type === 'input_image',
      ),
  );
  const last = items[items.length - 1];
  const fromUser = last?.role === 'user' && last?.type !== 'function_call_output';
  return {
    ...(hasImage ? { 'Copilot-Vision-Request': 'true' } : {}),
    'X-Initiator': fromUser ? 'user' : 'agent',
  };
}
