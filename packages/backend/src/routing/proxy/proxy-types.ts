import type { EffortFit, ProviderParamSpec } from 'thinker-shared';
import type { ProviderUrlConnection } from '../provider-urls/provider-url-scope';
import type { EgressHop, EgressSummary, OutboundScope } from '../../common/outbound/outbound-proxy';
import type { IncomingHttpHeaders } from 'http';
import type { RecordingResponseBody } from './attempt-recording.types';
import { ProviderEndpoint } from './provider-endpoints';
import type { AttemptRecordingCapture } from './attempt-recording-capture';
import type { ThinkingBlock, ThinkingBlockRouteContext } from './thinking-block-cache';
import { CallerAttribution } from './caller-classifier';
import type { AttemptTiming } from './request-timeline';

/**
 * Optional lookup to re-inject cached thought_signature values that were
 * stripped by the client. Called with a tool_call id; returns the cached
 * signature or null.
 */
export type SignatureLookup = (toolCallId: string) => string | null;

/**
 * Optional lookup to re-inject cached Anthropic thinking blocks that were
 * stripped by the client. Called with the first tool_use id from the
 * assistant turn; returns the ordered block sequence or null.
 */
export type ThinkingBlockLookup = (
  firstToolUseId: string,
  routeContext?: ThinkingBlockRouteContext,
) => ThinkingBlock[] | null;

export type ProxyApiMode =
  'chat_completions' | 'responses' | 'messages' | 'systemone' | 'decisions' | 'evaluate' | 'rerank';

/** Lazily derive the Chat Completions view used by legacy routing or cross-protocol adapters. */
export type ResolveChatBody = () => Promise<Record<string, unknown>>;

/** The protocol shape actually emitted at the provider transport boundary. */
export type ProviderWireFormat =
  | 'openai_chat_completions'
  | 'openai_responses'
  | 'anthropic_messages'
  | 'google_generate_content'
  | 'google_code_assist'
  | 'kiro_chat'
  | 'typesafe_systemone'
  | 'openai_decisions'
  | 'gemini_decisions';

export interface ProviderAttemptRecordingStart {
  requestBody: Record<string, unknown>;
  wireFormat: ProviderWireFormat;
  /** Provider URL and headers, for the live session Inspector (never stored). */
  url?: string;
  headers?: Record<string, string>;
}

export interface ProviderAttemptStart {
  provider: string;
  model: string;
  authType?: string;
  tenantProviderId?: string | null;
  /** Reserve ordering for a Thinker-local route failure without a pending provider-call row. */
  providerCallStarted?: boolean;
  /**
   * Label of the connection serving this attempt. Carried from the start so a
   * row that never reaches a terminal writer (a cancelled request) still names
   * the connection it was billed against.
   */
  keyLabel?: string;
  /**
   * Virtual model the request named (ADR 0004), stamped on the pending row so
   * an attempt that never reaches a terminal writer still names it.
   */
  virtualModelId?: string;
  virtualModelName?: string;
  /** How the route was chosen (`tier: complex`…), shown by the live session window. */
  routeLabel?: string;
}

/** Identity and measured start of one Attempt. */
export interface ProviderAttemptRef {
  id: string;
  attemptNumber: number;
  startedAtMs: number;
  startedAt: string;
  completedAtMs?: number;
  /** Provider-side marks for the Request timeline (request-timeline.ts). */
  timing?: AttemptTiming;
  pendingWrite: Promise<boolean>;
  completeFailure?: (failure: {
    status: number;
    errorBody: string;
    superseded: boolean;
  }) => Promise<void>;
  /** Capture owned by this exact provider call, never by the parent Request. */
  recordingCapture?: AttemptRecordingCapture;
  startRecording?: (recording: ProviderAttemptRecordingStart) => void;
  finishRecording?: (response?: RecordingResponseBody | null) => Promise<void>;
  /** What the per-route param fit changed on the wire body: set by ProviderClient. */
  paramAdjustments?: string[];
  /** Where this provider call went out (Proxy Servers): set by ProviderClient. */
  egress?: { summary: EgressSummary | null; hops: EgressHop[] };
  /** What the upstream says served the call (served-provider.ts). */
  served?: { provider?: string; generationId?: string; model?: string };
}

export type StartProviderAttempt = (attempt: ProviderAttemptStart) => ProviderAttemptRef;

export interface OpenAIMessage {
  role: string;
  content?: unknown;
  tool_calls?: Array<{
    id: string;
    type: string;
    function: { name: string; arguments: string };
  }>;
  tool_call_id?: string;
  [key: string]: unknown;
}

/** Options for forwarding a request to a provider via ProviderClient. */
export interface ForwardOptions {
  provider: string;
  apiKey: string;
  model: string;
  body: Record<string, unknown>;
  resolveChatBody?: ResolveChatBody;
  apiMode?: ProxyApiMode;
  /** Legacy caller session identifier. Provider cache affinity must use providerCacheKey. */
  sessionKey?: string;
  /** Opaque, tenant/agent/session-scoped provider prompt-cache affinity key. */
  providerCacheKey?: string;
  stream: boolean;
  signal?: AbortSignal;
  /**
   * Caller-supplied headers (Playground request headers, provider session
   * hints). The adapter's own headers always win: a name the adapter sets, in
   * any casing, is dropped here, except `anthropic-beta`, whose flags are
   * appended to the adapter's. See `mergeExtraHeaders`.
   */
  extraHeaders?: Record<string, string>;
  customEndpoint?: ProviderEndpoint;
  /**
   * The serving connection's URLs (ADR 0012). An overridden inference slot
   * replaces the base of the variant ProviderClient picks for the model.
   */
  urls?: ProviderUrlConnection;
  authType?: string;
  /** Lookup for re-injecting cached thought_signature values (Google only). */
  signatureLookup?: SignatureLookup;
  /** Lookup for re-injecting cached thinking blocks (Anthropic only). */
  thinkingLookup?: ThinkingBlockLookup;
  /** Route scope used to decide whether cached Anthropic thinking can be replayed. */
  thinkingRouteContext?: ThinkingBlockRouteContext;
  /**
   * The caller's raw `anthropic-beta` header, merged into (never replacing)
   * Thinker's own flags when the resolved endpoint is Anthropic itself (the
   * `anthropic` route or a custom row pointed at it, never the
   * Anthropic-compatible third parties). Without it, beta-gated
   * body fields the caller legitimately sent come back as
   * `<field>: Extra inputs are not permitted`. Sanitized at the merge.
   */
  clientAnthropicBeta?: string | string[];
  /** The caller's OpenCode identity headers, sent in place of Thinker's with the free key. */
  opencodeCaller?: Record<string, string> | null;
  /**
   * Provider-specific routing field carried in the OAuth token blob's `u`
   * slot. For Gemini OAuth this is the CodeAssist
   * `cloudaicompanionProject` id assigned during `enrichBlob`.
   */
  providerResource?: string;
  /** `apiKey` is an access token unwrapped from a stored OAuth login. */
  oauthToken?: boolean;
  /** Persisted identity of this exact upstream call. */
  attempt?: ProviderAttemptRef;
  /** The route's param catalog and effort fit, for the per-route param fit (param-fit.ts). */
  paramFit?: { specs: readonly ProviderParamSpec[]; effortFit?: EffortFit };
  /** The model's catalog max output, the default `max_tokens` for protocols that require one. */
  modelMaxOutputTokens?: number;
  /** Outbound proxy scope of the connection serving this call. */
  egressScope?: OutboundScope | null;
}

/** Options for ProxyService.proxyRequest. */
export interface ProxyRequestOptions {
  agentId: string;
  /** Tenant that owns the agent — the scoping key for every provider/key/limit lookup. */
  tenantId: string;
  /**
   * Owning user, when one exists. Informational attribution for the message
   * recorder (`agent_messages.user_id`) only — never used for scoping,
   * keying, or rate limiting.
   */
  userId: string | null;
  body: Record<string, unknown>;
  /** Body used for Thinker-owned routing/scoring/recording; large inline media may be redacted. */
  routingBody?: Record<string, unknown>;
  apiMode?: ProxyApiMode;
  sessionKey: string;
  /** Fixed-length tenant/agent/session key for internal replay caches. */
  sessionCacheKey: string;
  /** Scoped provider prompt-cache key; absent when the caller omitted x-session-key. */
  providerCacheKey?: string;
  /** Scoped routing-momentum key; absent when the caller omitted x-session-key. */
  sessionMomentumKey?: string;
  agentName?: string;
  signal?: AbortSignal;
  specificityOverride?: string;
  callerAttribution?: CallerAttribution | null;
  headers?: IncomingHttpHeaders;
  /** Allocates the next Attempt; local route failures set providerCallStarted=false. */
  startProviderAttempt?: StartProviderAttempt;
}
