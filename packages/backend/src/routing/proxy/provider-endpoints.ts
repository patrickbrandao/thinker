import { OLLAMA_CLOUD_HOST, OLLAMA_HOST } from '../../common/constants/ollama';
import { stripVendorPrefix } from '../../common/constants/openai-models';
import { PROVIDER_BY_ID_OR_ALIAS } from '../../common/constants/providers';
import {
  CODEX_CLI_ORIGINATOR,
  CODEX_CLI_USER_AGENT,
  OPENCODE_CLIENT_NAME,
  OPENCODE_USER_AGENT,
  COPILOT_EDITOR_VERSION,
  COPILOT_PLUGIN_VERSION,
  COPILOT_USER_AGENT,
  MISTRAL_VIBE_USER_AGENT,
  GROK_CLI_HEADERS,
  GROK_CLI_PROXY_BASE,
  buildClaudeCodeSubscriptionHeaders,
} from '../../common/constants/subscription-clients';
import { normalizeProviderBaseUrl } from '../provider-base-url';
import {
  getBedrockInferenceProfileBaseModelId,
  getBedrockMantleBaseUrl,
  getBedrockRuntimeBaseUrl,
} from '../bedrock-region';
import { getBedrockRuntimeCapabilities } from '../bedrock-runtime-capabilities';
import { getQwenCompatibleBaseUrl } from '../qwen-region';
import { getXiaomiTokenPlanBaseUrl } from '../xiaomi-region';
import { getZaiCodingPlanBaseUrl } from '../zai-region';
import {
  buildLocalServerHeaders,
  getLocalServerBaseUrl,
  isLocalServerType,
  type LocalServerId,
  type LocalServerType,
} from '../../common/constants/local-servers';
import { cloudSafeHeaders } from '../cloud-credentials/cloud-credentials';
import { buildKiroHeaders, KIRO_BASE_URL, KIRO_CHAT_TARGET } from './kiro-adapter';
import type { DecisionWireFormat } from 'thinker-shared';

/** Explicit upstream decision endpoint definition — never derived by suffix-replacing `/chat/completions`. */
export interface DecisionProviderEndpoint {
  baseUrl: string;
  buildPath: (model: string, preferredFormat?: DecisionWireFormat) => string;
  buildHeaders: (apiKey: string, authType?: string) => Record<string, string>;
  wireFormat: DecisionWireFormat;
  alternateWireFormat?: DecisionWireFormat;
  timeoutMs?: number;
  requiresSsrfRevalidation?: boolean;
  allowPrivateDestination?: boolean;
}

export const TYPESAFE_BASE_URL = 'https://api.typesafe.ai';
export const FASTINO_BASE_URL = 'https://api.fastino.ai';

export interface ProviderEndpoint {
  baseUrl: string;
  /** `oauth` is true when `apiKey` is an access token unwrapped from a stored OAuth login. */
  buildHeaders: (apiKey: string, authType?: string, oauth?: boolean) => Record<string, string>;
  buildPath: (model: string) => string;
  /**
   * Optional override used when the request is a stream. Some upstreams
   * (notably the CodeAssist API) expose a separate `:streamGenerateContent`
   * method instead of accepting `?alt=sse` on the non-streaming path. When
   * absent, the proxy falls back to `buildPath` and appends `?alt=sse` for
   * `format: 'google'` streams.
   */
  buildStreamPath?: (model: string) => string;
  format: 'openai' | 'google' | 'anthropic' | 'chatgpt' | 'kiro';
  /**
   * How this endpoint can report exact token usage for streaming responses.
   * `openai_stream_options` means the proxy should request a final usage event
   * by sending `stream_options.include_usage`.
   */
  streamUsageReporting?: 'openai_stream_options';
  /**
   * Set to `true` for endpoints whose `baseUrl` is user-supplied (custom
   * providers, subscription resource URLs). The proxy re-runs SSRF
   * validation against this URL immediately before each forward to defend
   * against DNS rebinding — the hostname might have resolved to a public
   * IP at registration time but rebinds to a private/metadata address at
   * forward time.
   */
  requiresSsrfRevalidation?: boolean;
  /**
   * With requiresSsrfRevalidation: false refuses private, LAN and loopback
   * addresses at connect time (a user URL registered by someone the
   * private-URL policy did not allow, ADR 0006 item 7). Absent = allowed.
   */
  allowPrivateDestination?: boolean;
  /**
   * The Anthropic provider's own connection with an operator-set base URL
   * (a proxy in front of Anthropic, a simulator). It is Anthropic as far as
   * the caller's `anthropic-beta` flags go, though the host is not.
   */
  anthropicAccountOverride?: boolean;
  /** A host of Claude models that takes Anthropic's beta flags (Microsoft Foundry). */
  forwardsAnthropicBeta?: boolean;
  /**
   * OpenAI's models under a host-chosen name (an Azure deployment): the body
   * follows OpenAI's own rules for this base model.
   */
  openAiModel?: string;
  /** Another variant of this endpoint that this request needs, if any. */
  variantFor?: (body: Record<string, unknown> | undefined) => ProviderEndpoint | undefined;
  /**
   * Upper bound of one forwarded request, overriding PROVIDER_TIMEOUT_MS.
   * Set per local server, whose first call may have to load the model.
   */
  timeoutMs?: number;
  /**
   * The server implements `reasoning_effort` itself (llama-server: `none`
   * disables thinking, other values reach the chat template), so it is kept
   * instead of stripped as an OpenAI-only field, and a disabled Anthropic
   * `thinking` becomes `none`.
   */
  nativeReasoningEffort?: boolean;
  /** A registered local server: its runtime's dialect applies (local-runtime-wire.ts). */
  localType?: LocalServerType;
  /**
   * When `true`, the proxy wraps the outgoing Google-shape request body in
   * the CodeAssist envelope (`{ model, project, request }`) and unwraps
   * `{ response }` from the upstream reply. The project id is read from
   * the OAuth blob's `u` field. Only valid alongside `format: 'google'`.
   */
  codeAssistEnvelope?: boolean;
  /**
   * Subscription routes using the Anthropic wire format usually need the
   * Claude-agent identity prompt. Disable it for API-key based third-party
   * endpoints that only reuse the Anthropic protocol shape.
   */
  skipSubscriptionIdentity?: boolean;
  /**
   * Anthropic format where the URL names the model: `model` leaves the body
   * and this value goes in it as `anthropic_version` (Vertex AI).
   */
  anthropicBodyVersion?: string;
  /**
   * Chat body rules (provider-client-converters) of an endpoint that reaches
   * the client as a stored-region override, where the key is only `custom`.
   */
  chatDialect?: string;
  /** Forward the caller's streaming choice to a Responses-shaped endpoint. */
  forwardResponsesStream?: boolean;
  /** Map Chat Completions token caps to `max_output_tokens`. */
  acceptsMaxOutputTokens?: boolean;
  /** Send Thinker's stable `prompt_cache_key` when the caller did not set one. */
  acceptsPromptCacheKey?: boolean;
  /** Map Chat Completions `reasoning_effort` to `reasoning: { effort, summary: 'auto' }`. */
  acceptsReasoningSummary?: boolean;
}

const openaiStreamUsage = { streamUsageReporting: 'openai_stream_options' as const };

const openaiHeaders = (apiKey: string) => ({
  Authorization: `Bearer ${apiKey}`,
  'Content-Type': 'application/json',
});

const pioneerHeaders = (apiKey: string) => ({
  'X-API-Key': apiKey,
  'Content-Type': 'application/json',
});

const openaiPath = () => '/v1/chat/completions';

const vertexHeaders = cloudSafeHeaders((apiKey: string) => ({
  'Content-Type': 'application/json',
  'x-goog-api-key': apiKey,
}));

/**
 * LM Studio and llama-server speak OpenAI Chat Completions under `/v1`. The
 * base URL is a getter so `THINKER_<ID>_BASE_URL` and the container host
 * alias are read when the request is forwarded, not at import time.
 */
const localServerEndpoint = (id: LocalServerId): ProviderEndpoint => ({
  get baseUrl() {
    return getLocalServerBaseUrl(id);
  },
  buildHeaders: buildLocalServerHeaders,
  buildPath: openaiPath,
  format: 'openai',
  ...openaiStreamUsage,
  ...(id === 'llamacpp' ? { nativeReasoningEffort: true } : {}),
});

const BEDROCK_OPENAI_MODEL_RE = /(?:^|\.)openai\./i;
// Bedrock rejects `/v1/responses` for the numbered GPT families from GPT-5 on
// (gpt-5.x, gpt-6-*, ...); they need the namespaced path. GPT OSS stays on the
// generic one.
const BEDROCK_NAMESPACED_GPT_MODEL_RE = /(?:^|\.)openai\.gpt-[5-9](?:[.-]|$)/i;
const BEDROCK_ANTHROPIC_MODEL_RE = /(?:^|\.)anthropic\./i;

const bedrockResponsesPath = (model: string) =>
  BEDROCK_NAMESPACED_GPT_MODEL_RE.test(stripVendorPrefix(model))
    ? '/openai/v1/responses'
    : '/v1/responses';

export function resolveBedrockEndpointKey(
  model: string,
  apiMode?: string,
):
  | 'bedrock'
  | 'bedrock-responses'
  | 'bedrock-anthropic'
  | 'bedrock-runtime'
  | 'bedrock-runtime-responses'
  | 'bedrock-runtime-anthropic' {
  // Claude CRIS profiles go to Runtime's Anthropic Messages API on every API
  // mode: Mantle 404s them, and some (Sonnet 5.5) are served only that way.
  if (getBedrockInferenceProfileBaseModelId(model)?.startsWith('anthropic.')) {
    return 'bedrock-runtime-anthropic';
  }
  // Mantle does not serve CRIS profiles. Catalogued ones go to Runtime on the
  // API the agent called; every other model ID keeps its Mantle route.
  if (getBedrockRuntimeCapabilities(model)) {
    return apiMode === 'responses' ? 'bedrock-runtime-responses' : 'bedrock-runtime';
  }
  const bareModel = stripVendorPrefix(model);
  if (BEDROCK_OPENAI_MODEL_RE.test(bareModel)) return 'bedrock-responses';
  if (BEDROCK_ANTHROPIC_MODEL_RE.test(bareModel)) return 'bedrock-anthropic';
  return 'bedrock';
}

const anthropicHeaders = (apiKey: string, authType?: string): Record<string, string> => {
  if (authType === 'subscription') {
    return buildClaudeCodeSubscriptionHeaders(apiKey);
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'anthropic-version': '2023-06-01',
  };
  headers['x-api-key'] = apiKey;
  return headers;
};

const anthropicBearerHeaders = (apiKey: string): Record<string, string> => ({
  Authorization: `Bearer ${apiKey}`,
  'Content-Type': 'application/json',
  'anthropic-version': '2023-06-01',
});

// Some Anthropic-compatible /v1/messages endpoints authenticate via the
// `x-api-key` header, not `Authorization: Bearer`.
const anthropicApiKeyHeaders = (apiKey: string): Record<string, string> => ({
  'x-api-key': apiKey,
  'Content-Type': 'application/json',
  'anthropic-version': '2023-06-01',
});

/**
 * ChatGPT subscription OAuth tokens use the Codex backend,
 * which requires specific headers to avoid 403 responses.
 * Note: These headers mimic the Codex CLI client. This is required for the
 * endpoint to accept requests, but may break if OpenAI changes validation.
 */
const CHATGPT_SUBSCRIPTION_BASE = 'https://chatgpt.com/backend-api';
const BYTEPLUS_CODING_BASE = 'https://ark.ap-southeast.bytepluses.com/api/coding';
const COMMAND_CODE_PROVIDER_BASE = 'https://api.commandcode.ai/provider';
const KIMI_CODING_SUBSCRIPTION_BASE = 'https://api.kimi.com/coding';
const MINIMAX_SUBSCRIPTION_BASE = 'https://api.minimax.io/anthropic/v1';
const XIAOMI_MIMO_BASE = 'https://api.xiaomimimo.com';
const XIAOMI_TOKEN_PLAN_BASE = getXiaomiTokenPlanBaseUrl();
const QWEN_TOKEN_PLAN_BASE = 'https://token-plan.ap-southeast-1.maas.aliyuncs.com/compatible-mode';
const ZAI_SUBSCRIPTION_BASE = getZaiCodingPlanBaseUrl('global');
// OpenCode serves inference per wire protocol under /inference (models.dev
// `opencode` / `opencode-go` entries); the older /zen paths are retired there.
export const OPENCODE_INFERENCE_BASE = 'https://opencode.ai/inference';
export const OPENCODE_GO_INFERENCE_BASE = 'https://opencode.ai/inference/go';
const KILO_GATEWAY_BASE = 'https://api.kilo.ai/api/gateway';
const NOUS_PORTAL_BASE = 'https://inference-api.nousresearch.com';
// OpenAI-compatible aggregators (api-atlascloud, api-edenai, api-requesty).
export const ATLAS_CLOUD_BASE = 'https://api.atlascloud.ai/v1';
export const EDEN_AI_BASE = 'https://api.edenai.run/v3';
export const REQUESTY_BASE = 'https://router.requesty.ai/v1';
const NVIDIA_NIM_BASE = 'https://integrate.api.nvidia.com';
const FIREWORKS_INFERENCE_BASE = 'https://api.fireworks.ai/inference';
const HUGGING_FACE_INFERENCE_BASE = 'https://router.huggingface.co';
const PIONEER_BASE = 'https://api.fastino.ai';
const META_BASE = 'https://api.meta.ai';
/**
 * The `chatgpt_account_id` claim of a ChatGPT access token, which the Codex
 * CLI sends as `ChatGPT-Account-ID` so multi-workspace accounts (Team,
 * Business) land on the right workspace (sub-openai G5).
 */
export function chatgptAccountId(token: string): string | undefined {
  const payload = token.split('.')[1];
  if (!payload) return undefined;
  try {
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as Record<
      string,
      unknown
    >;
    const auth = claims['https://api.openai.com/auth'] as
      { chatgpt_account_id?: unknown } | undefined;
    return typeof auth?.chatgpt_account_id === 'string' && auth.chatgpt_account_id
      ? auth.chatgpt_account_id
      : undefined;
  } catch {
    return undefined;
  }
}

const chatgptSubscriptionHeaders = (apiKey: string) => {
  const accountId = chatgptAccountId(apiKey);
  return {
    Authorization: `Bearer ${apiKey}`,
    'Content-Type': 'application/json',
    originator: CODEX_CLI_ORIGINATOR,
    'user-agent': CODEX_CLI_USER_AGENT,
    ...(accountId ? { 'ChatGPT-Account-ID': accountId } : {}),
  };
};

/**
 * Encodes a model ID for interpolation into a Google/Vertex REST path segment
 * (`/models/{model}:method`), preventing path traversal (`/`, `..`), query
 * (`?`), fragment (`#`), or custom-method (`:`) injection while preserving
 * Vertex's `@` version separator (valid RFC 3986 path `pchar`, e.g.
 * `claude-sonnet-4@20250514`).
 */
export function encodeModelPathSegment(model: string): string {
  return encodeURIComponent(model).replace(/%40/gi, '@');
}

export const PROVIDER_ENDPOINTS: Record<string, ProviderEndpoint> = {
  openai: {
    baseUrl: 'https://api.openai.com',
    buildHeaders: openaiHeaders,
    buildPath: openaiPath,
    format: 'openai',
    acceptsPromptCacheKey: true,
    ...openaiStreamUsage,
  },
  'openai-subscription': {
    baseUrl: CHATGPT_SUBSCRIPTION_BASE,
    buildHeaders: chatgptSubscriptionHeaders,
    buildPath: () => '/codex/responses',
    format: 'chatgpt',
    acceptsPromptCacheKey: true,
  },
  // Standard OpenAI API key against api.openai.com/v1/responses — used for
  // Codex, -pro, o1-pro, and deep-research models that reject /v1/chat/completions.
  'openai-responses': {
    baseUrl: 'https://api.openai.com',
    buildHeaders: openaiHeaders,
    buildPath: () => '/v1/responses',
    format: 'chatgpt',
    acceptsPromptCacheKey: true,
  },
  anthropic: {
    baseUrl: 'https://api.anthropic.com',
    buildHeaders: anthropicHeaders,
    buildPath: () => '/v1/messages',
    format: 'anthropic',
  },
  bedrock: {
    baseUrl: getBedrockMantleBaseUrl(),
    buildHeaders: cloudSafeHeaders(openaiHeaders),
    // GPT models served only on Mantle use the `/openai/v1` prefix (api-bedrock G1).
    buildPath: (model: string) =>
      BEDROCK_NAMESPACED_GPT_MODEL_RE.test(stripVendorPrefix(model))
        ? '/openai/v1/chat/completions'
        : '/v1/chat/completions',
    format: 'openai',
    ...openaiStreamUsage,
  },
  'bedrock-responses': {
    baseUrl: getBedrockMantleBaseUrl(),
    buildHeaders: cloudSafeHeaders(openaiHeaders),
    buildPath: bedrockResponsesPath,
    format: 'chatgpt',
    forwardResponsesStream: true,
    acceptsMaxOutputTokens: true,
  },
  'bedrock-runtime': {
    baseUrl: getBedrockRuntimeBaseUrl(),
    buildHeaders: cloudSafeHeaders(openaiHeaders),
    buildPath: () => '/openai/v1/chat/completions',
    format: 'openai',
    acceptsPromptCacheKey: true,
    ...openaiStreamUsage,
  },
  'bedrock-runtime-responses': {
    baseUrl: getBedrockRuntimeBaseUrl(),
    buildHeaders: cloudSafeHeaders(openaiHeaders),
    buildPath: () => '/openai/v1/responses',
    format: 'chatgpt',
    forwardResponsesStream: true,
    acceptsMaxOutputTokens: true,
    acceptsPromptCacheKey: true,
    acceptsReasoningSummary: true,
  },
  'bedrock-anthropic': {
    baseUrl: getBedrockMantleBaseUrl(),
    buildHeaders: cloudSafeHeaders(anthropicApiKeyHeaders),
    buildPath: () => '/anthropic/v1/messages',
    format: 'anthropic',
    skipSubscriptionIdentity: true,
  },
  // Same Messages API on the Runtime host, for Claude CRIS profiles. Mantle
  // 404s them, and Sonnet 5.5 is served only by Runtime via CRIS in commercial
  // regions.
  'bedrock-runtime-anthropic': {
    baseUrl: getBedrockRuntimeBaseUrl(),
    buildHeaders: cloudSafeHeaders(anthropicApiKeyHeaders),
    buildPath: () => '/anthropic/v1/messages',
    format: 'anthropic',
    skipSubscriptionIdentity: true,
  },
  deepseek: {
    baseUrl: 'https://api.deepseek.com',
    buildHeaders: openaiHeaders,
    buildPath: openaiPath,
    format: 'openai',
    ...openaiStreamUsage,
  },
  byteplus: {
    baseUrl: BYTEPLUS_CODING_BASE,
    buildHeaders: openaiHeaders,
    buildPath: () => '/v3/chat/completions',
    format: 'openai',
    ...openaiStreamUsage,
  },
  'byteplus-anthropic': {
    baseUrl: BYTEPLUS_CODING_BASE,
    buildHeaders: anthropicBearerHeaders,
    buildPath: () => '/v1/messages',
    format: 'anthropic',
    skipSubscriptionIdentity: true,
  },
  commandcode: {
    baseUrl: COMMAND_CODE_PROVIDER_BASE,
    buildHeaders: openaiHeaders,
    buildPath: openaiPath,
    format: 'openai',
    ...openaiStreamUsage,
  },
  cerebras: {
    baseUrl: 'https://api.cerebras.ai',
    buildHeaders: openaiHeaders,
    buildPath: openaiPath,
    format: 'openai',
    ...openaiStreamUsage,
  },
  // Chat goes through Cohere's OpenAI compatibility API; the services use the
  // native `/v2` routes of the same host (api-cohere).
  cohere: {
    baseUrl: 'https://api.cohere.com',
    buildHeaders: openaiHeaders,
    buildPath: () => '/compatibility/v1/chat/completions',
    format: 'openai',
    ...openaiStreamUsage,
  },
  // Deepgram, ElevenLabs, Jina, Tavily and Voyage serve no chat: only the routed
  // services (`routing/services/`, `/v1/rerank`) reach them.
  deepgram: {
    baseUrl: 'https://api.deepgram.com',
    buildHeaders: (apiKey: string) => ({
      Authorization: `Token ${apiKey}`,
      'Content-Type': 'application/json',
    }),
    buildPath: openaiPath,
    format: 'openai',
  },
  elevenlabs: {
    baseUrl: 'https://api.elevenlabs.io',
    buildHeaders: (apiKey: string) => ({
      'xi-api-key': apiKey,
      'Content-Type': 'application/json',
    }),
    buildPath: openaiPath,
    format: 'openai',
  },
  jina: {
    baseUrl: 'https://api.jina.ai',
    buildHeaders: openaiHeaders,
    buildPath: openaiPath,
    format: 'openai',
  },
  tavily: {
    baseUrl: 'https://api.tavily.com',
    buildHeaders: openaiHeaders,
    buildPath: openaiPath,
    format: 'openai',
  },
  voyage: {
    baseUrl: 'https://api.voyageai.com',
    buildHeaders: openaiHeaders,
    buildPath: openaiPath,
    format: 'openai',
  },
  'cline-pass': {
    baseUrl: 'https://api.cline.bot',
    buildHeaders: openaiHeaders,
    buildPath: () => '/api/v1/chat/completions',
    format: 'openai',
    ...openaiStreamUsage,
  },
  pioneer: {
    baseUrl: PIONEER_BASE,
    buildHeaders: pioneerHeaders,
    buildPath: openaiPath,
    format: 'openai',
    ...openaiStreamUsage,
  },
  'commandcode-anthropic': {
    baseUrl: COMMAND_CODE_PROVIDER_BASE,
    buildHeaders: anthropicApiKeyHeaders,
    buildPath: () => '/v1/messages',
    format: 'anthropic',
    skipSubscriptionIdentity: true,
  },
  fireworks: {
    baseUrl: FIREWORKS_INFERENCE_BASE,
    buildHeaders: openaiHeaders,
    buildPath: openaiPath,
    format: 'openai',
    acceptsPromptCacheKey: true,
  },
  groq: {
    baseUrl: 'https://api.groq.com/openai',
    buildHeaders: openaiHeaders,
    buildPath: openaiPath,
    format: 'openai',
    ...openaiStreamUsage,
  },
  huggingface: {
    baseUrl: HUGGING_FACE_INFERENCE_BASE,
    buildHeaders: openaiHeaders,
    buildPath: openaiPath,
    format: 'openai',
    ...openaiStreamUsage,
  },
  kilo: {
    baseUrl: KILO_GATEWAY_BASE,
    buildHeaders: openaiHeaders,
    buildPath: () => '/chat/completions',
    format: 'openai',
    ...openaiStreamUsage,
  },
  mistral: {
    baseUrl: 'https://api.mistral.ai',
    // The Vibe subscription key identifies as the Vibe CLI (sub-mistral G2).
    buildHeaders: (apiKey: string, authType?: string) => ({
      ...openaiHeaders(apiKey),
      ...(authType === 'subscription' ? { 'User-Agent': MISTRAL_VIBE_USER_AGENT } : {}),
    }),
    buildPath: openaiPath,
    format: 'openai',
    acceptsPromptCacheKey: true,
    ...openaiStreamUsage,
  },
  atlascloud: {
    baseUrl: ATLAS_CLOUD_BASE,
    buildHeaders: openaiHeaders,
    buildPath: () => '/chat/completions',
    format: 'openai',
    ...openaiStreamUsage,
  },
  edenai: {
    baseUrl: EDEN_AI_BASE,
    buildHeaders: openaiHeaders,
    buildPath: () => '/chat/completions',
    format: 'openai',
    ...openaiStreamUsage,
  },
  requesty: {
    baseUrl: REQUESTY_BASE,
    buildHeaders: openaiHeaders,
    buildPath: () => '/chat/completions',
    format: 'openai',
    ...openaiStreamUsage,
  },
  typesafe: {
    baseUrl: TYPESAFE_BASE_URL,
    buildHeaders: openaiHeaders,
    buildPath: () => '/v1/systemone',
    format: 'openai',
    timeoutMs: 3_000,
  },
  nous: {
    baseUrl: NOUS_PORTAL_BASE,
    buildHeaders: openaiHeaders,
    buildPath: openaiPath,
    format: 'openai',
    ...openaiStreamUsage,
  },
  xai: {
    baseUrl: 'https://api.x.ai',
    buildHeaders: openaiHeaders,
    buildPath: openaiPath,
    format: 'openai',
    ...openaiStreamUsage,
  },
  'xai-responses': {
    baseUrl: 'https://api.x.ai',
    buildHeaders: openaiHeaders,
    buildPath: () => '/v1/responses',
    format: 'chatgpt',
    acceptsPromptCacheKey: true,
  },
  // Grok subscription (OAuth): the official CLI's proxy, Responses only.
  'xai-subscription': {
    baseUrl: GROK_CLI_PROXY_BASE,
    buildHeaders: (token: string) => ({ ...openaiHeaders(token), ...GROK_CLI_HEADERS }),
    buildPath: () => '/v1/responses',
    format: 'chatgpt',
    forwardResponsesStream: true,
    acceptsMaxOutputTokens: true,
    acceptsPromptCacheKey: true,
  },
  minimax: {
    baseUrl: 'https://api.minimax.io',
    buildHeaders: openaiHeaders,
    buildPath: openaiPath,
    format: 'openai',
    ...openaiStreamUsage,
  },
  meta: {
    baseUrl: META_BASE,
    buildHeaders: openaiHeaders,
    buildPath: openaiPath,
    format: 'openai',
    ...openaiStreamUsage,
  },
  'minimax-subscription': {
    baseUrl: MINIMAX_SUBSCRIPTION_BASE,
    buildHeaders: anthropicBearerHeaders,
    buildPath: () => '/messages',
    format: 'anthropic',
  },
  xiaomi: {
    baseUrl: XIAOMI_MIMO_BASE,
    buildHeaders: openaiHeaders,
    buildPath: openaiPath,
    format: 'openai',
    ...openaiStreamUsage,
  },
  'xiaomi-subscription': {
    baseUrl: XIAOMI_TOKEN_PLAN_BASE,
    buildHeaders: openaiHeaders,
    buildPath: openaiPath,
    format: 'openai',
    ...openaiStreamUsage,
  },
  moonshot: {
    baseUrl: 'https://api.moonshot.ai',
    buildHeaders: openaiHeaders,
    buildPath: openaiPath,
    format: 'openai',
    acceptsPromptCacheKey: true,
    ...openaiStreamUsage,
  },
  'moonshot-subscription': {
    baseUrl: KIMI_CODING_SUBSCRIPTION_BASE,
    buildHeaders: anthropicApiKeyHeaders,
    buildPath: () => '/v1/messages',
    format: 'anthropic',
    skipSubscriptionIdentity: true,
  },
  nvidia: {
    baseUrl: NVIDIA_NIM_BASE,
    buildHeaders: openaiHeaders,
    buildPath: openaiPath,
    format: 'openai',
    ...openaiStreamUsage,
  },
  qwen: {
    baseUrl: getQwenCompatibleBaseUrl('beijing'),
    buildHeaders: openaiHeaders,
    buildPath: openaiPath,
    format: 'openai',
    ...openaiStreamUsage,
  },
  'qwen-subscription': {
    baseUrl: QWEN_TOKEN_PLAN_BASE,
    buildHeaders: openaiHeaders,
    buildPath: openaiPath,
    format: 'openai',
    ...openaiStreamUsage,
  },
  'qwen-subscription-responses': {
    baseUrl: QWEN_TOKEN_PLAN_BASE,
    buildHeaders: openaiHeaders,
    buildPath: () => '/v1/responses',
    format: 'chatgpt',
  },
  zai: {
    baseUrl: 'https://api.z.ai',
    buildHeaders: openaiHeaders,
    buildPath: () => '/api/paas/v4/chat/completions',
    format: 'openai',
    ...openaiStreamUsage,
  },
  'zai-subscription': {
    baseUrl: ZAI_SUBSCRIPTION_BASE,
    buildHeaders: openaiHeaders,
    buildPath: () => '/chat/completions',
    format: 'openai',
    ...openaiStreamUsage,
  },
  google: {
    baseUrl: 'https://generativelanguage.googleapis.com',
    // Google accepts the API key via the `x-goog-api-key` header as well as
    // the `?key=` query parameter. Header is preferable: query strings show
    // up in upstream proxy / load-balancer access logs, header values do not.
    buildHeaders: (apiKey: string) => ({
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey,
    }),
    buildPath: (model: string) => `/v1beta/models/${encodeModelPathSegment(model)}:generateContent`,
    // `:generateContent?alt=sse` answers with one event once the whole reply is
    // generated; only `:streamGenerateContent` streams incrementally.
    buildStreamPath: (model: string) =>
      `/v1beta/models/${encodeModelPathSegment(model)}:streamGenerateContent`,
    format: 'google',
  },
  // Vertex AI: the same Gemini wire format as `google`, on Google Cloud's
  // serving stack. Vertex has two addressing modes and both end in the same
  // `/publishers/google/models/...` suffix, so only the base URL differs:
  //
  //   express  https://aiplatform.googleapis.com/v1beta1
  //   project  https://{loc}-aiplatform.googleapis.com/v1/projects/{p}/locations/{loc}
  //
  // Express is the default because it needs no configuration — the key itself
  // resolves the project. A connection that stores `project/location` in
  // `region` gets the project-scoped base instead (see vertex-deployment.ts),
  // which is how Google Cloud accounts normally address Vertex.
  //
  // Vertex's OpenAI-compatible route is deliberately unused: it rejects
  // express calls with RESOURCE_PROJECT_INVALID, so it would force a project
  // on everyone for no gain.
  vertex: {
    baseUrl: 'https://aiplatform.googleapis.com/v1beta1',
    buildHeaders: vertexHeaders,
    buildPath: (model: string) =>
      `/publishers/google/models/${encodeModelPathSegment(model)}:generateContent`,
    // No `?alt=sse` here: provider-client appends it for every google-format
    // stream, so adding it would produce the query string twice.
    buildStreamPath: (model: string) =>
      `/publishers/google/models/${encodeModelPathSegment(model)}:streamGenerateContent`,
    format: 'google',
  },
  // Claude on Vertex: the Messages API behind `rawPredict`. The URL names the
  // model and the body carries the API version instead of a header. Google
  // takes an access token here, so the connection needs a service account.
  'vertex-anthropic': {
    baseUrl: 'https://aiplatform.googleapis.com/v1',
    buildHeaders: vertexHeaders,
    buildPath: (model: string) =>
      `/publishers/anthropic/models/${encodeModelPathSegment(model)}:rawPredict`,
    buildStreamPath: (model: string) =>
      `/publishers/anthropic/models/${encodeModelPathSegment(model)}:streamRawPredict`,
    format: 'anthropic',
    skipSubscriptionIdentity: true,
    anthropicBodyVersion: 'vertex-2023-10-16',
  },
  // Mistral on Vertex: Mistral's chat body behind `rawPredict`. Also needs a
  // service account, and a location that serves it (us-central1, europe-west4).
  'vertex-mistral': {
    baseUrl: 'https://aiplatform.googleapis.com/v1',
    buildHeaders: vertexHeaders,
    buildPath: (model: string) =>
      `/publishers/mistralai/models/${encodeModelPathSegment(model)}:rawPredict`,
    buildStreamPath: (model: string) =>
      `/publishers/mistralai/models/${encodeModelPathSegment(model)}:streamRawPredict`,
    format: 'openai',
    chatDialect: 'vertex-mistral',
  },
  // Grok and the open models (`-maas`): Vertex's OpenAI-compatible route, with
  // `publisher/model` in the body. Project-scoped, service account only.
  'vertex-openapi': {
    baseUrl: 'https://aiplatform.googleapis.com/v1',
    buildHeaders: vertexHeaders,
    buildPath: () => '/endpoints/openapi/chat/completions',
    format: 'openai',
    chatDialect: 'vertex-openapi',
    ...openaiStreamUsage,
  },
  // Gemini OAuth (gemini-cli flow) routes through the CodeAssist API, which
  // wraps the standard Gemini request/response in a small envelope and
  // identifies the user via a Bearer token + their assigned
  // `cloudaicompanionProject` id (stored in the OAuth blob's `u` field).
  // Wrap/unwrap happens in `provider-client` and `proxy-response-handler`
  // when `endpointKey === 'gemini-subscription'`.
  'gemini-subscription': {
    baseUrl: 'https://cloudcode-pa.googleapis.com',
    buildHeaders: (apiKey: string) => ({
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    }),
    buildPath: () => '/v1internal:generateContent',
    buildStreamPath: () => '/v1internal:streamGenerateContent',
    format: 'google',
    codeAssistEnvelope: true,
  },
  copilot: {
    baseUrl: 'https://api.githubcopilot.com',
    buildHeaders: (apiKey: string) => ({
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      'Editor-Version': COPILOT_EDITOR_VERSION,
      'Editor-Plugin-Version': COPILOT_PLUGIN_VERSION,
      'Copilot-Integration-Id': 'vscode-chat',
      'User-Agent': COPILOT_USER_AGENT,
      'OpenAI-Intent': 'conversation-panel',
      'X-GitHub-Api-Version': '2025-05-01',
    }),
    buildPath: () => '/chat/completions',
    format: 'openai',
    ...openaiStreamUsage,
  },
  // Codex variants (e.g. gpt-5-codex, gpt-5.2-codex, gpt-5.3-codex) only accept
  // /responses on Copilot — /chat/completions returns "Unsupported API for model".
  'copilot-responses': {
    baseUrl: 'https://api.githubcopilot.com',
    buildHeaders: (apiKey: string) => ({
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      'Editor-Version': COPILOT_EDITOR_VERSION,
      'Editor-Plugin-Version': COPILOT_PLUGIN_VERSION,
      'Copilot-Integration-Id': 'vscode-chat',
    }),
    buildPath: () => '/responses',
    format: 'chatgpt',
  },
  openrouter: {
    baseUrl: 'https://openrouter.ai',
    buildHeaders: (apiKey: string) => ({
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      'HTTP-Referer': 'https://github.com/patrickbrandao/thinker',
      'X-Title': 'Thinker',
    }),
    buildPath: () => '/api/v1/chat/completions',
    format: 'openai',
    ...openaiStreamUsage,
  },
  ollama: {
    baseUrl: OLLAMA_HOST,
    buildHeaders: () => ({ 'Content-Type': 'application/json' }),
    buildPath: openaiPath,
    format: 'openai',
    ...openaiStreamUsage,
  },
  'ollama-cloud': {
    baseUrl: OLLAMA_CLOUD_HOST,
    buildHeaders: openaiHeaders,
    buildPath: openaiPath,
    format: 'openai',
    ...openaiStreamUsage,
  },
  lmstudio: localServerEndpoint('lmstudio'),
  llamacpp: localServerEndpoint('llamacpp'),
  kiro: {
    baseUrl: KIRO_BASE_URL,
    buildHeaders: (apiKey: string) => buildKiroHeaders(apiKey, KIRO_CHAT_TARGET),
    buildPath: () => '/',
    format: 'kiro',
  },
  // OpenCode (pay-as-you-go and free models) and OpenCode Go serve each model
  // on one wire protocol, per their `/inference[/go]/v1/models` catalog;
  // ProviderClient picks the entry. ADR 0009.
  ...opencodeEndpoints('opencode', OPENCODE_INFERENCE_BASE),
  ...opencodeEndpoints('opencode-go', OPENCODE_GO_INFERENCE_BASE),
};

// The free models answer only the OpenCode client, so every OpenCode request
// identifies as it (ADR 0009); the session header rides in provider-hooks.
const opencodeClientHeaders = {
  'User-Agent': OPENCODE_USER_AGENT,
  'x-opencode-client': OPENCODE_CLIENT_NAME,
};

function opencodeEndpoints(id: string, base: string): Record<string, ProviderEndpoint> {
  const withClient =
    (build: (apiKey: string, oauth?: boolean) => Record<string, string>) =>
    (apiKey: string, _authType?: string, oauth?: boolean): Record<string, string> => ({
      ...build(apiKey, oauth),
      ...opencodeClientHeaders,
    });
  return {
    [id]: {
      baseUrl: `${base}/openai`,
      buildHeaders: withClient(openaiHeaders),
      buildPath: () => '/v1/chat/completions',
      format: 'openai',
      ...openaiStreamUsage,
    },
    [`${id}-responses`]: {
      baseUrl: `${base}/openai`,
      buildHeaders: withClient(openaiHeaders),
      buildPath: () => '/v1/responses',
      format: 'chatgpt',
      forwardResponsesStream: true,
      acceptsMaxOutputTokens: true,
    },
    // Like the client: a Console OAuth access token goes only as Bearer, a
    // pasted OpenCode API key only as x-api-key.
    [`${id}-anthropic`]: {
      baseUrl: `${base}/anthropic`,
      buildHeaders: withClient((apiKey: string, oauth?: boolean) =>
        oauth ? anthropicBearerHeaders(apiKey) : anthropicApiKeyHeaders(apiKey),
      ),
      buildPath: () => '/v1/messages',
      format: 'anthropic',
    },
    [`${id}-google`]: {
      baseUrl: `${base}/google`,
      buildHeaders: withClient((apiKey: string) => ({
        'x-goog-api-key': apiKey,
        'Content-Type': 'application/json',
      })),
      buildPath: (model: string) =>
        `/v1beta/models/${encodeModelPathSegment(model)}:generateContent`,
      buildStreamPath: (model: string) =>
        `/v1beta/models/${encodeModelPathSegment(model)}:streamGenerateContent`,
      format: 'google',
    },
  };
}

export type CustomEndpointApiKind = 'openai' | 'anthropic' | 'responses' | 'google' | 'azure';

/** Header names a custom provider's default key transport may use. */
const DEFAULT_AUTH_HEADERS = new Set(['authorization', 'x-api-key', 'api-key', 'x-goog-api-key']);

/**
 * The header(s) a custom provider's `auth_header` setting sends the key in:
 * `bearer` and `authorization-key` use `Authorization`, any other value is
 * the header name that carries the raw key.
 */
export function customAuthHeaders(authHeader: string, apiKey: string): Record<string, string> {
  const scheme = authHeader.trim();
  const lower = scheme.toLowerCase();
  if (lower === 'bearer') return { Authorization: `Bearer ${apiKey}` };
  if (lower === 'authorization-key') return { Authorization: `Key ${apiKey}` };
  return { [scheme]: apiKey };
}

function withCustomAuth(endpoint: ProviderEndpoint, authHeader?: string | null): ProviderEndpoint {
  const scheme = authHeader?.trim();
  if (!scheme) return endpoint;
  const build = endpoint.buildHeaders;
  return {
    ...endpoint,
    buildHeaders: (apiKey, authType, oauth) => {
      const headers = build(apiKey, authType, oauth);
      if (!apiKey) return headers;
      for (const name of Object.keys(headers)) {
        if (DEFAULT_AUTH_HEADERS.has(name.toLowerCase())) delete headers[name];
      }
      return { ...headers, ...customAuthHeaders(scheme, apiKey) };
    },
  };
}

/**
 * Azure OpenAI's v1 surface of a resource: the endpoint as the portal shows
 * it, with or without `/openai` or `/openai/v1`.
 */
export function azureOpenAiV1Base(baseUrl: string): string {
  return `${azureResourceRoot(baseUrl)}/openai/v1`;
}

/**
 * Root of an Azure resource. On Azure's own hosts every path the portal may
 * show (a deployment's target URI, a Foundry project) is dropped; a gateway in
 * front keeps its prefix.
 */
export function azureResourceRoot(baseUrl: string): string {
  const base = baseUrl.trim().replace(/\/+$/, '');
  if (/^https?:\/\/[^/?#]+\.azure\.(?:com|us)(?:[/?#:]|$)/i.test(base)) return new URL(base).origin;
  return base.replace(/\/(?:openai(?:\/v1)?|anthropic(?:\/v1)?)$/i, '');
}

/** Root of a Gemini-format server: the base without a trailing API version. */
export function googleApiRoot(baseUrl: string): string {
  return baseUrl.replace(/\/+$/, '').replace(/\/v1(?:beta|alpha)?\d*$/i, '');
}

/** Build a ProviderEndpoint for a custom provider with the given base URL. */
export function buildCustomEndpoint(
  baseUrl: string,
  apiKind: CustomEndpointApiKind = 'openai',
  local?: { timeoutMs?: number; localType?: string | null },
  authHeader?: string | null,
): ProviderEndpoint {
  return withCustomAuth(buildCustomEndpointBase(baseUrl, apiKind, local), authHeader);
}

function buildCustomEndpointBase(
  baseUrl: string,
  apiKind: CustomEndpointApiKind,
  local?: { timeoutMs?: number; localType?: string | null },
): ProviderEndpoint {
  // Strip trailing /v1 (or /v1/) since both buildPath callbacks include /v1.
  const normalized = normalizeProviderBaseUrl(baseUrl);
  if (local) {
    // Local servers need no key; send `Authorization` only when one is stored.
    return {
      baseUrl: normalized,
      buildHeaders: buildLocalServerHeaders,
      buildPath: openaiPath,
      format: 'openai',
      ...openaiStreamUsage,
      requiresSsrfRevalidation: true,
      ...(local.timeoutMs ? { timeoutMs: local.timeoutMs } : {}),
      ...(isLocalServerType(local.localType)
        ? { nativeReasoningEffort: true, localType: local.localType }
        : {}),
    };
  }
  if (apiKind === 'anthropic') {
    return {
      baseUrl: normalized,
      buildHeaders: anthropicHeaders,
      buildPath: () => '/v1/messages',
      format: 'anthropic',
      requiresSsrfRevalidation: true,
    };
  }
  if (apiKind === 'responses') {
    return {
      baseUrl: normalized,
      buildHeaders: openaiHeaders,
      buildPath: () => '/v1/responses',
      format: 'chatgpt',
      forwardResponsesStream: true,
      acceptsMaxOutputTokens: true,
      requiresSsrfRevalidation: true,
    };
  }
  if (apiKind === 'google') {
    return {
      baseUrl: googleApiRoot(baseUrl),
      buildHeaders: (apiKey: string) => ({
        'Content-Type': 'application/json',
        ...(apiKey ? { 'x-goog-api-key': apiKey } : {}),
      }),
      buildPath: (model: string) =>
        `/v1beta/models/${encodeModelPathSegment(model)}:generateContent`,
      buildStreamPath: (model: string) =>
        `/v1beta/models/${encodeModelPathSegment(model)}:streamGenerateContent`,
      format: 'google',
      requiresSsrfRevalidation: true,
    };
  }
  if (apiKind === 'azure') {
    return {
      baseUrl: azureOpenAiV1Base(baseUrl),
      buildHeaders: (apiKey: string) => ({
        'Content-Type': 'application/json',
        ...(apiKey ? { 'api-key': apiKey } : {}),
      }),
      buildPath: () => '/chat/completions',
      format: 'openai',
      ...openaiStreamUsage,
      requiresSsrfRevalidation: true,
    };
  }
  return {
    baseUrl: normalized,
    buildHeaders: openaiHeaders,
    buildPath: openaiPath,
    format: 'openai',
    ...openaiStreamUsage,
    requiresSsrfRevalidation: true,
  };
}

export function buildEndpointOverride(baseUrl: string, templateKey: string): ProviderEndpoint {
  const template = PROVIDER_ENDPOINTS[templateKey];
  if (!template) {
    throw new Error(`No provider endpoint template configured for: ${templateKey}`);
  }
  return {
    ...template,
    baseUrl:
      templateKey === 'minimax-subscription'
        ? baseUrl.replace(/\/+$/, '')
        : normalizeProviderBaseUrl(baseUrl),
    // The base URL came from a user-supplied source (Qwen region selector,
    // MiniMax OAuth resource URL). Treat it as an SSRF candidate and
    // re-validate before each forward.
    requiresSsrfRevalidation: true,
  };
}

/**
 * A connection's overridden inference base (ADR 0012) on the template of the
 * variant chosen for the model. Only trailing slashes are dropped, plus a
 * final `/v1` when the template's path starts with `/v1` (it would double):
 * bases that include `/v1` themselves (Atlas Cloud, Requesty) keep it.
 */
export function buildSlotEndpoint(
  baseUrl: string,
  templateKey: string,
  allowPrivateDestination: boolean,
): ProviderEndpoint {
  const template = PROVIDER_ENDPOINTS[templateKey];
  if (!template) {
    throw new Error(`No provider endpoint template configured for: ${templateKey}`);
  }
  let base = baseUrl.replace(/\/+$/, '');
  if (/\/v1$/.test(base) && /^\/v1(?:\/|$)/.test(template.buildPath('model'))) {
    base = base.slice(0, -'/v1'.length);
  }
  return {
    ...template,
    baseUrl: base,
    requiresSsrfRevalidation: true,
    allowPrivateDestination,
    ...(templateKey === 'anthropic' ? { anthropicAccountOverride: true } : {}),
  };
}

/** Resolve a pricing-DB provider name to a provider endpoint key. */
export function resolveEndpointKey(provider: string): string | null {
  const lower = provider.toLowerCase();
  if (PROVIDER_ENDPOINTS[lower]) return lower;

  // Custom providers use their own dynamic endpoint
  if (lower.startsWith('custom:')) return lower;

  // Look up via SST alias map — check id and all aliases against endpoints
  const entry = PROVIDER_BY_ID_OR_ALIAS.get(lower);
  if (entry) {
    if (PROVIDER_ENDPOINTS[entry.id]) return entry.id;
    for (const alias of entry.aliases) {
      if (PROVIDER_ENDPOINTS[alias]) return alias;
    }
  }

  return null;
}

/**
 * Explicit decision endpoints keyed by `(provider, authType)` or canonical
 * provider id. Every capable provider declares its exact decision path here —
 * never by replacing the suffix of `/chat/completions`.
 */
export const DECISION_PROVIDER_ENDPOINTS: Readonly<Record<string, DecisionProviderEndpoint>> = {
  typesafe: {
    baseUrl: TYPESAFE_BASE_URL,
    buildPath: () => '/v1/systemone',
    buildHeaders: openaiHeaders,
    wireFormat: 'typesafe_systemone',
    timeoutMs: 3_000,
  },
  openai: {
    baseUrl: 'https://api.openai.com',
    buildPath: () => '/v1/decisions',
    buildHeaders: openaiHeaders,
    wireFormat: 'openai_decisions',
    timeoutMs: 5_000,
  },
  gemini: {
    baseUrl: 'https://generativelanguage.googleapis.com',
    buildPath: () => '/v1beta/decisions',
    buildHeaders: (apiKey: string) => ({
      'x-goog-api-key': apiKey,
      'Content-Type': 'application/json',
    }),
    wireFormat: 'gemini_decisions',
    timeoutMs: 5_000,
  },
  fireworks: {
    baseUrl: 'https://api.fireworks.ai',
    buildPath: (_model, fmt) =>
      fmt === 'openai_decisions' ? '/inference/v1/decisions' : '/inference/v1/systemone',
    buildHeaders: openaiHeaders,
    wireFormat: 'typesafe_systemone',
    alternateWireFormat: 'openai_decisions',
    timeoutMs: 5_000,
  },
  pioneer: {
    baseUrl: FASTINO_BASE_URL,
    buildPath: () => '/v1/systemone',
    buildHeaders: pioneerHeaders,
    wireFormat: 'typesafe_systemone',
    timeoutMs: 5_000,
  },
  qwen: {
    // Qwen decisions only work on the workspace host (legacy/Singapore hosts return 404).
    baseUrl: 'https://dashscope.aliyuncs.com',
    buildPath: () => '/compatible-mode/v1/systemone',
    buildHeaders: openaiHeaders,
    wireFormat: 'typesafe_systemone',
    timeoutMs: 5_000,
  },
  requesty: {
    baseUrl: 'https://router.requesty.ai',
    buildPath: () => '/v1/systemone',
    buildHeaders: openaiHeaders,
    wireFormat: 'typesafe_systemone',
    timeoutMs: 5_000,
  },
  openrouter: {
    baseUrl: 'https://openrouter.ai',
    buildPath: () => '/api/v1/systemone',
    buildHeaders: (apiKey: string) => ({
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      'HTTP-Referer': 'https://thinker.local',
      'X-Title': 'Thinker',
    }),
    wireFormat: 'typesafe_systemone',
    timeoutMs: 5_000,
  },
  opencode: {
    baseUrl: 'https://opencode.ai',
    buildPath: (model, fmt) => {
      const bare = model.replace(/^opencode(?:-go)?\//, '');
      if (fmt === 'openai_decisions' || bare === 'gpt-6-luna-decision') {
        return '/inference/openai/v1/decisions';
      }
      return '/inference/systemone/v1/systemone';
    },
    buildHeaders: (apiKey: string) => ({
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      'User-Agent': OPENCODE_USER_AGENT,
      'x-opencode-client': OPENCODE_CLIENT_NAME,
    }),
    wireFormat: 'typesafe_systemone',
    alternateWireFormat: 'openai_decisions',
    timeoutMs: 5_000,
  },
  'opencode-go': {
    baseUrl: 'https://opencode.ai',
    buildPath: (model, fmt) => {
      const bare = model.replace(/^opencode(?:-go)?\//, '');
      if (fmt === 'openai_decisions' || bare === 'gpt-6-luna-decision') {
        return '/inference/go/openai/v1/decisions';
      }
      return '/inference/go/systemone/v1/systemone';
    },
    buildHeaders: (apiKey: string) => ({
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      'User-Agent': OPENCODE_USER_AGENT,
      'x-opencode-client': OPENCODE_CLIENT_NAME,
    }),
    wireFormat: 'typesafe_systemone',
    alternateWireFormat: 'openai_decisions',
    timeoutMs: 5_000,
  },
  commandcode: {
    baseUrl: 'https://api.commandcode.ai',
    buildPath: () => '/provider/v1/systemone',
    buildHeaders: openaiHeaders,
    wireFormat: 'typesafe_systemone',
    timeoutMs: 5_000,
  },
  edenai: {
    baseUrl: 'https://api.edenai.run',
    buildPath: () => '/v3/alpha/decisions',
    buildHeaders: openaiHeaders,
    wireFormat: 'typesafe_systemone',
    timeoutMs: 5_000,
  },
  kilo: {
    baseUrl: 'https://api.kilo.ai',
    buildPath: () => '/api/v1/systemone',
    buildHeaders: openaiHeaders,
    wireFormat: 'typesafe_systemone',
    timeoutMs: 5_000,
  },
  nous: {
    baseUrl: 'https://inference-api.nousresearch.com',
    buildPath: () => '/v1/decisions',
    buildHeaders: openaiHeaders,
    wireFormat: 'typesafe_systemone',
    timeoutMs: 5_000,
  },
  copilot: {
    baseUrl: 'https://api.githubcopilot.com',
    buildPath: (model, fmt) => {
      const bare = model.replace(/^copilot\//, '');
      if (fmt === 'openai_decisions' || bare.startsWith('gpt-6-luna')) {
        return '/v1/decisions';
      }
      return '/v1/systemone';
    },
    buildHeaders: (apiKey: string) => ({
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      'User-Agent': COPILOT_USER_AGENT,
      'Editor-Version': COPILOT_EDITOR_VERSION,
      'Editor-Plugin-Version': COPILOT_PLUGIN_VERSION,
    }),
    wireFormat: 'typesafe_systemone',
    alternateWireFormat: 'openai_decisions',
    timeoutMs: 5_000,
  },
  ollama: {
    baseUrl: OLLAMA_HOST,
    buildPath: () => '/v1/systemone',
    buildHeaders: () => ({ 'Content-Type': 'application/json' }),
    wireFormat: 'typesafe_systemone',
    timeoutMs: 30_000,
  },
  'ollama-cloud': {
    baseUrl: OLLAMA_CLOUD_HOST,
    buildPath: () => '/v1/systemone',
    buildHeaders: openaiHeaders,
    wireFormat: 'typesafe_systemone',
    timeoutMs: 10_000,
  },
  llamacpp: {
    baseUrl: getLocalServerBaseUrl('llamacpp'),
    buildPath: () => '/v1/systemone',
    buildHeaders: (apiKey: string) => ({
      ...buildLocalServerHeaders(apiKey),
      'Content-Type': 'application/json',
    }),
    wireFormat: 'typesafe_systemone',
    timeoutMs: 30_000,
  },
  lmstudio: {
    baseUrl: getLocalServerBaseUrl('lmstudio'),
    buildPath: (_model, fmt) => (fmt === 'openai_decisions' ? '/v1/decisions' : '/v1/systemone'),
    buildHeaders: (apiKey: string) => ({
      ...buildLocalServerHeaders(apiKey),
      'Content-Type': 'application/json',
    }),
    wireFormat: 'typesafe_systemone',
    alternateWireFormat: 'openai_decisions',
    timeoutMs: 30_000,
  },
};

export function resolveDecisionEndpoint(
  provider: string,
  baseUrlOverride?: string | null,
  allowPrivateDestination?: boolean,
): DecisionProviderEndpoint | null {
  const lower = provider.toLowerCase();
  const canonical = PROVIDER_BY_ID_OR_ALIAS.get(lower)?.id ?? lower;
  const template = DECISION_PROVIDER_ENDPOINTS[canonical];
  if (!template) return null;
  if (!baseUrlOverride) return template;
  return {
    ...template,
    baseUrl: baseUrlOverride.replace(/\/+$/, ''),
    requiresSsrfRevalidation: true,
    allowPrivateDestination,
  };
}
