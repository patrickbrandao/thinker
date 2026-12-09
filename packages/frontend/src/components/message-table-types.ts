export interface MessageRow {
  id: string;
  timestamp: string;
  agent_name: string | null;
  /** Client address resolved behind the trusted proxies. */
  client_ip?: string | null;
  model: string | null;
  provider?: string | null;
  custom_provider_name?: string | null;
  display_name?: string | null;
  routing_tier?: string;
  routing_reason?: string;
  specificity_category?: string;
  /** Virtual model (ADR 0004) the request was sent to, as named at the time. */
  virtual_model_id?: string | null;
  virtual_model_name?: string | null;
  input_tokens: number | null;
  output_tokens: number | null;
  total_tokens: number | null;
  cost: number | null;
  /** Priced from the base model's rate: the host had no price for it (#763). */
  cost_estimated?: boolean | null;
  status: string;
  error_message?: string | null;
  error_http_status?: number | null;
  /** Documented Thinker error code ('M100', 'M300', …). Null for provider failures. */
  error_code?: string | null;
  /** WHO caused a failure: provider | transport | config | policy | internal | request. */
  error_origin?: string | null;
  /** WHAT kind of failure it was (rate_limit, auth, billing, no_provider_key, timeout, …). */
  error_class?: string | null;
  auth_type?: string | null;
  fallback_from_model?: string | null;
  fallback_index?: number | null;
  cache_read_tokens?: number | null;
  cache_creation_tokens?: number | null;
  duration_ms?: number | null;
  /** Time to first token of the attempt that answered (#756). */
  ttft_ms?: number | null;
  /** Its output tokens per second after the first token. */
  tokens_per_second?: number | null;
  feedback_rating?: string | null;
  attempt_count?: number;
  /** Attempts served by a fallback route. */
  recovery_count?: number;
}

export function routingTierLabel(tier: string | null | undefined): string | undefined {
  if (!tier) return undefined;
  return tier === 'direct' ? 'DIRECT' : tier;
}

export type MessageColumnKey =
  | 'date'
  | 'message'
  | 'cost'
  | 'totalTokens'
  | 'input'
  | 'output'
  | 'model'
  | 'cache'
  | 'duration'
  | 'ttft'
  | 'tps'
  | 'status'
  | 'attempts'
  | 'agent'
  | 'clientIp';

// Reading order: identity first (status, when, who, what), THEN the
// mechanics (attempts / recovery attempts), then payload and usage. The global
// Requests page inserts the harness column before 'model'.
export const COMPACT_COLUMNS: MessageColumnKey[] = [
  'status',
  'date',
  'model',
  'cost',
  'totalTokens',
  'cache',
  'duration',
];

export const DETAILED_COLUMNS: MessageColumnKey[] = [
  'status',
  'date',
  'clientIp',
  'model',
  'attempts',
  'message',
  'cost',
  'totalTokens',
  'input',
  'output',
  'cache',
  'duration',
  'ttft',
  'tps',
];
