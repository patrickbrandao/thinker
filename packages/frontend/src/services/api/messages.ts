import type { Egress, EgressHop } from './proxies.js';
import { BASE_URL, fetchJson, fetchMutate, type FetchJsonOptions } from './core.js';
import { getActiveOrganizationId } from '../org-context.js';

export interface AttemptRecording {
  request_body: Record<string, unknown>;
  response_body: {
    type: 'json' | 'stream';
    body?: unknown;
    raw_sse?: string;
  } | null;
  wire_format: string;
}

export type RequestTimelineEventType =
  | 'received'
  | 'provider_request'
  | 'provider_skipped'
  | 'limit_restricted'
  | 'provider_response'
  | 'provider_error'
  | 'first_chunk'
  | 'last_chunk'
  | 'loop_cut'
  | 'response_started'
  | 'response_completed';

export interface RequestTimelineEvent {
  type: RequestTimelineEventType;
  /** Epoch milliseconds. */
  at: number;
  attempt?: number;
  provider?: string;
  model?: string;
  status?: number;
  chunks?: number;
  bytes?: number;
  /** `limit_restricted`: models a cost limit dropped from the chain. */
  models?: string[];
  /** `loop_cut`: length of the repeated passage and how many times it repeated. */
  period?: number;
  repeats?: number;
}

export interface RequestTimeline {
  version: 1;
  events: RequestTimelineEvent[];
}

export interface MessageDetailResponse {
  message: {
    id: string;
    timestamp: string;
    agent_name: string | null;
    model: string | null;
    status: string;
    error_message: string | null;
    /** Documented Thinker error code ('M100', 'M300', …). Null for provider failures. */
    error_code: string | null;
    /** WHO caused a failure: provider | transport | config | policy | internal | request. Null on success. */
    error_origin: string | null;
    /** WHAT kind of failure (rate_limit, auth, billing, no_provider_key, timeout, …). Null on success. */
    error_class: string | null;
    /** HTTP status code of the error response. Null on success. */
    error_http_status: number | null;
    /** True when this row is a recovered (retried / fell-back-away-from) attempt, not the outcome. */
    superseded: boolean;
    description: string | null;
    service_type: string | null;
    input_tokens: number;
    output_tokens: number;
    cache_read_tokens: number;
    cache_creation_tokens: number;
    cost_usd: number | null;
    /** Priced from the base model's rate: the host had no price for it. */
    cost_estimated?: boolean;
    duration_ms: number | null;
    /** Time to first token of the attempt shown; null for a non-streamed answer. */
    ttft_ms?: number | null;
    /** Output tokens per second after the first token. */
    tokens_per_second?: number | null;
    trace_id: string | null;
    routing_tier: string | null;
    routing_reason: string | null;
    specificity_category: string | null;
    specificity_miscategorized: boolean;
    auth_type: string | null;
    /** Provider-key label that handled the request, when the user has 2+
     *  keys configured for (provider, auth_type). `null` (or `'Default'` in
     *  the legacy single-key case) means the priority-0 key was used. */
    provider_key_label: string | null;
    /** Connection that handled the request (`tenant_providers.id`). */
    tenant_provider_id?: string | null;
    /** Upstream that actually served the request (e.g. an OpenRouter sub-provider). */
    served_provider: string | null;
    /** Generation id the upstream reported for this response. */
    upstream_generation_id: string | null;
    /** Model the upstream reported serving; may differ from `model`. */
    served_model: string | null;
    skill_name: string | null;
    fallback_from_model: string | null;
    fallback_index: number | null;
    session_key: string | null;
    feedback_rating: string | null;
    feedback_tags: string[] | null;
    feedback_details: string | null;
    request_headers: Record<string, string> | null;
    request_params: { [key: string]: unknown } | null;
    /** Virtual model (ADR 0004) the request was sent to, as named at the time. */
    virtual_model_id?: string | null;
    virtual_model_name?: string | null;
    caller_attribution: {
      sdk?: string;
      sdkVersion?: string;
      runtime?: string;
      runtimeVersion?: string;
      os?: string;
      arch?: string;
      userAgent?: string;
      appName?: string;
      appUrl?: string;
      categories?: string[];
      /** Client address resolved behind the trusted proxies. */
      clientIp?: string;
      clientIpSource?: 'x-forwarded-for' | 'x-real-ip' | 'tcp';
      /** TCP peer that reached the container (the reverse proxy, when there is one). */
      peerIp?: string;
      peerPort?: number;
    } | null;
    timeline?: RequestTimeline | null;
    attempts?: Array<{
      id: string;
      model: string | null;
      provider: string | null;
      status: string;
      auth_type: string | null;
      provider_key_label?: string | null;
      tenant_provider_id?: string | null;
      error_message: string | null;
      error_origin: string | null;
      error_class: string | null;
      error_http_status: number | null;
      duration_ms: number | null;
      ttft_ms?: number | null;
      tokens_per_second?: number | null;
      cost_usd: number | null;
      cost_estimated?: boolean;
      input_tokens: number;
      output_tokens: number;
      fallback_from_model: string | null;
      fallback_index: number | null;
      request_headers: Record<string, string> | null;
      request_params: Record<string, unknown> | null;
      /** Exact provider-facing payload for this Provider Attempt. */
      recording: AttemptRecording | null;
      /** Where the attempt finally left Thinker (proxy, direct or the global proxy). */
      egress?: Egress | null;
      /** Every item of the proxy chain tried, in order. */
      egress_hops?: EgressHop[] | null;
      /** What Thinker fitted to this route (`output_config.effort xhigh→high`). */
      param_adjustments?: string[] | null;
    }>;
  };
}

export interface MessageListParams extends Record<string, string | undefined> {
  range?: string;
  /** Harness session id: its requests and those of its subagent sessions. */
  session?: string;
  provider?: string;
  /** Comma-separated tenant_providers ids (connection filter). */
  connections?: string;
  /** Comma-separated attempt-status facets: has_failed, has_succeeded. */
  attempts?: string;
  /** Comma-separated model names (model filter). */
  model?: string;
  service_type?: string;
  cursor?: string;
  limit?: string;
  agent_name?: string;
  cost_min?: string;
  cost_max?: string;
  status?: string;
  trigger?: string;
  routing_tier?: string;
  /** Upstream that served the request (case-insensitive equality). */
  served_provider?: string;
  specificity_category?: string;
  include_total?: string;
  cache_total?: string;
  include_filter_options?: string;
  exclude_playground?: string;
}

export function getMessages(params: MessageListParams = {}, options?: FetchJsonOptions) {
  return fetchJson('/messages', params, options);
}

/**
 * Download URL of the Requests log as CSV, with the log's current filters. A
 * plain link cannot send `X-Thinker-Organization`, so the active organization
 * travels as `?organization=` (the backend accepts it on this route only).
 */
export function getMessagesExportUrl(
  params: Omit<MessageListParams, 'cursor' | 'limit' | 'include_total' | 'cache_total'> = {},
): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) if (value) query.set(key, value);
  const orgId = getActiveOrganizationId();
  if (orgId) query.set('organization', orgId);
  const qs = query.toString();
  return `${BASE_URL}/messages/export${qs ? `?${qs}` : ''}`;
}

/** The five latest requests for the Overview panel, without the log's count and filter facets. */
export function getRecentRequests(range = '24h') {
  return fetchJson('/messages', {
    range,
    limit: '5',
    include_total: 'false',
    include_filter_options: 'false',
    exclude_playground: 'true',
  });
}

export function getMessageCount(
  params: Omit<
    MessageListParams,
    'cursor' | 'limit' | 'include_total' | 'cache_total' | 'include_filter_options'
  > = {},
) {
  return fetchJson('/messages', {
    ...params,
    limit: '1',
    include_total: 'true',
    cache_total: 'true',
    include_filter_options: 'false',
  });
}

export function getMessageFilterOptions(
  params: {
    range?: string;
    agent_name?: string;
  } = {},
) {
  return fetchJson('/messages/filter-options', params);
}

export function getMessageDetails(id: string) {
  // Live data: a pending request changes while the drawer polls it.
  return fetchJson<MessageDetailResponse>(
    `/messages/${encodeURIComponent(id)}/details`,
    undefined,
    { cache: false },
  );
}

export function setMessageFeedback(
  id: string,
  body: { rating: 'like' | 'dislike'; tags?: string[]; details?: string },
) {
  return fetchMutate<void>(`/messages/${encodeURIComponent(id)}/feedback`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

export function clearMessageFeedback(id: string) {
  return fetchMutate<void>(`/messages/${encodeURIComponent(id)}/feedback`, {
    method: 'DELETE',
  });
}

export function flagMessageMiscategorized(id: string) {
  return fetchMutate<void>(`/messages/${encodeURIComponent(id)}/miscategorized`, {
    method: 'PATCH',
  });
}

export function clearMessageMiscategorized(id: string) {
  return fetchMutate<void>(`/messages/${encodeURIComponent(id)}/miscategorized`, {
    method: 'DELETE',
  });
}
