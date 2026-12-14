import { withOrganizationHeader } from '../org-context.js';
import { urlOverridesBody, urlOverridesInit, type UrlOverrides } from './provider-urls.js';
import type {
  AuthType,
  ModelCapability,
  ModelModality,
  ModelRoute,
  ResponseMode,
  OutputModality,
} from 'thinker-shared';
import { BASE_URL, fetchJson, fetchMutate, parseErrorMessage, routingPath } from './core.js';
import type { ChainRouteStatus, LocalModelFacts, LocalModelReport } from 'thinker-shared';
import { t } from '../../i18n/index.js';

export type { AuthType, ModelCapability, ModelModality, ModelRoute, ResponseMode, OutputModality };

export interface RoutingProvider {
  id: string;
  provider: string;
  auth_type: AuthType;
  is_active: boolean;
  has_api_key: boolean;
  /** Visible leading characters of `key_masked` (server-side, never past half the key). */
  key_prefix?: string | null;
  /** The key with at least half of it hidden by `*`; null when no key is stored. */
  key_masked?: string | null;
  /**
   * User-facing key label. Defaults to "Default" for legacy single-key
   * providers; multi-key chains expose user-supplied names like "Personal"
   * or "Work" and are ordered by `priority` (0 = primary).
   */
  label: string;
  priority: number;
  region?: string | null;
  connected_at: string;
  models_fetched_at?: string | null;
  cached_model_count?: number;
}

/* -- Routing: Status -- */

export type RoutingStatusReason =
  'no_provider' | 'no_routable_models' | 'pricing_cache_empty' | null;

export interface RoutingStatus {
  enabled: boolean;
  reason: RoutingStatusReason;
}

export function getRoutingStatus(agentName: string) {
  return fetchJson<RoutingStatus>(routingPath(agentName, 'status'));
}

/* -- Routing: Providers -- */

export function getProviders(agentName: string) {
  return fetchJson<RoutingProvider[]>(routingPath(agentName, 'providers'));
}

export function connectProvider(
  agentName: string,
  data: {
    provider: string;
    apiKey?: string;
    authType?: AuthType;
    label?: string;
    region?: string;
    baseUrl?: string;
    base_url?: string;
    /** API-key connections: replaces the provider's official base URL. */
    accountBaseUrl?: string;
    /** URLs tab: slot id to URL, only the slots the user changed. */
    urlOverrides?: UrlOverrides;
  },
) {
  return fetchMutate<{
    id: string;
    provider: string;
    auth_type: AuthType;
    is_active: boolean;
    label: string;
    priority: number;
    region?: string | null;
  }>(routingPath(agentName, 'providers'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      ...data,
      urlOverrides: undefined,
      ...urlOverridesBody(data.urlOverrides),
    }),
  });
}

export function disconnectProvider(
  agentName: string,
  provider: string,
  authType?: AuthType,
  label?: string,
) {
  const base = routingPath(agentName, `providers/${encodeURIComponent(provider)}`);
  const params = new URLSearchParams();
  if (authType) params.set('authType', authType);
  if (label) params.set('label', label);
  const qs = params.toString();
  const path = qs ? `${base}?${qs}` : base;
  return fetchMutate<{ ok: boolean; notifications: string[] }>(path, { method: 'DELETE' });
}

export function renameProviderKey(
  agentName: string,
  provider: string,
  currentLabel: string,
  newLabel: string,
  authType?: AuthType,
) {
  return fetchMutate<{ id: string; label: string; priority: number }>(
    routingPath(
      agentName,
      `providers/${encodeURIComponent(provider)}/keys/${encodeURIComponent(currentLabel)}`,
    ),
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ newLabel, ...(authType && { authType }) }),
    },
  );
}

/* -- Tenant-level connection management (no harness required) -- */

export function disconnectConnection(provider: string, authType?: AuthType, label?: string) {
  const params = new URLSearchParams();
  if (authType) params.set('authType', authType);
  if (label) params.set('label', label);
  const qs = params.toString();
  const base = `/providers/${encodeURIComponent(provider)}`;
  return fetchMutate<{ ok: boolean; notifications: string[] }>(qs ? `${base}?${qs}` : base, {
    method: 'DELETE',
  });
}

export function renameConnection(
  provider: string,
  currentLabel: string,
  newLabel: string,
  authType?: AuthType,
) {
  return fetchMutate<{ id: string; label: string; priority: number }>(
    `/providers/${encodeURIComponent(provider)}/keys/${encodeURIComponent(currentLabel)}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ newLabel, ...(authType && { authType }) }),
    },
  );
}

/**
 * Arm a re-authentication: the next subscription sign-in for this
 * connection's provider updates this connection in place.
 */
export function startConnectionReauth(connectionId: string) {
  return fetchMutate<{ id: string; provider: string; label: string }>(
    `/providers/connections/${encodeURIComponent(connectionId)}/reauth`,
    { method: 'POST' },
  );
}

/** The connection's full API key. Owner only; the backend logs every reveal. */
export function revealConnectionKey(connectionId: string) {
  return fetchMutate<{ id: string; api_key: string }>(
    `/providers/connections/${encodeURIComponent(connectionId)}/reveal-key`,
    { method: 'POST', cache: 'no-store' },
    { silent: true },
  );
}

export function revealConnectionAdminKey(connectionId: string) {
  return fetchMutate<{ id: string; admin_key: string }>(
    `/providers/connections/${encodeURIComponent(connectionId)}/reveal-admin-key`,
    { method: 'POST', cache: 'no-store' },
    { silent: true },
  );
}

/** Set, replace or remove (null) a connection's optional admin key. */
export function setConnectionAdminKey(connectionId: string, adminKey: string | null) {
  return fetchMutate<{ id: string; supports_admin_key: boolean; admin_key_masked: string | null }>(
    `/providers/connections/${encodeURIComponent(connectionId)}/admin-key`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ admin_key: adminKey }),
    },
  );
}

export function cancelConnectionReauth(connectionId: string) {
  return fetchMutate<{ ok: boolean }>(
    `/providers/connections/${encodeURIComponent(connectionId)}/reauth`,
    { method: 'DELETE' },
  );
}

export function setConnectionStreamWarmup(connectionId: string, streamWarmupMs: number | null) {
  return fetchMutate<{ id: string; stream_warmup_ms: number | null }>(
    `/providers/connections/${encodeURIComponent(connectionId)}/stream-warmup`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ stream_warmup_ms: streamWarmupMs }),
    },
  );
}

export function setConnectionStreamIdle(connectionId: string, streamIdleTimeoutMs: number | null) {
  return fetchMutate<{ id: string; stream_idle_timeout_ms: number | null }>(
    `/providers/connections/${encodeURIComponent(connectionId)}/stream-idle`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ stream_idle_timeout_ms: streamIdleTimeoutMs }),
    },
  );
}

export type UpstreamRetryMode = 'off' | 'last-route' | 'always';

/** Set or clear (null) a connection's same-route retry mode override (#764). */
export function setConnectionUpstreamRetry(connectionId: string, mode: UpstreamRetryMode | null) {
  return fetchMutate<{ id: string; upstream_retry_mode: UpstreamRetryMode | null }>(
    `/providers/connections/${encodeURIComponent(connectionId)}/upstream-retry`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ upstream_retry_mode: mode }),
    },
  );
}

/** Turns a connection's degenerate stream (loop) guard on or off (#766). */
export function setConnectionStreamLoopGuard(connectionId: string, enabled: boolean) {
  return fetchMutate<{ id: string; stream_loop_guard: boolean }>(
    `/providers/connections/${encodeURIComponent(connectionId)}/stream-loop-guard`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ stream_loop_guard: enabled }),
    },
  );
}

export function refreshConnectionModels() {
  // A refresh rewrites the models of a local server, which its form edits.
  return fetchMutate<{ ok: boolean }>('/providers/refresh-models', { method: 'POST' }).finally(() =>
    invalidateCustomProvidersCache(),
  );
}

export function reorderProviderKeys(
  agentName: string,
  provider: string,
  labels: string[],
  authType?: AuthType,
) {
  return fetchMutate<Array<{ id: string; label: string; priority: number }>>(
    routingPath(agentName, `providers/${encodeURIComponent(provider)}/keys/order`),
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ labels, ...(authType && { authType }) }),
    },
  );
}

/* -- Routing: Copilot Device Login -- */

export interface DeviceCodeResponse {
  device_code: string;
  user_code: string;
  verification_uri: string;
  expires_in: number;
  interval: number;
}

export type CopilotPollStatus = 'pending' | 'complete' | 'expired' | 'denied' | 'slow_down';

export function copilotDeviceCode(agentName: string, urlOverrides?: UrlOverrides) {
  return fetchMutate<DeviceCodeResponse>(routingPath(agentName, 'copilot/device-code'), {
    method: 'POST',
    ...urlOverridesInit(urlOverrides),
  });
}

export async function copilotPollToken(agentName: string, deviceCode: string) {
  const res = await fetch(`/api/v1${routingPath(agentName, 'copilot/poll-token')}`, {
    credentials: 'include',
    method: 'POST',
    headers: withOrganizationHeader({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ deviceCode }),
  });
  if (!res.ok) throw new Error(t('ui.errors.pollFailed', { status: res.status }));
  return res.json() as Promise<{ status: CopilotPollStatus }>;
}

/* -- Routing: Message recording -- */

export interface RecordingConfig {
  enabled: boolean;
  /** Harness log retention in days; null follows the organization. */
  retention_days: number | null;
  /** The organization's retention (or the instance default) in days. */
  global_retention_days: number;
  /** Model that writes compaction summaries; null uses the request's own. */
  compaction_model?: string | null;
}

export function getRecording(agentName: string) {
  return fetchJson<RecordingConfig>(routingPath(agentName, 'recording'));
}

export function updateRecording(
  agentName: string,
  body: { enabled?: boolean; retention_days?: number | null; compaction_model?: string | null },
) {
  return fetchMutate<RecordingConfig>(routingPath(agentName, 'recording'), {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

/* -- Routing: /v1/models listing -- */

export type ModelListingMode = 'closed' | 'restricted' | 'open';

export interface ModelListingConfig {
  mode: ModelListingMode;
}

export function getModelListing(agentName: string) {
  return fetchJson<ModelListingConfig>(routingPath(agentName, 'model-listing'));
}

export function updateModelListing(agentName: string, mode: ModelListingMode) {
  return fetchMutate<ModelListingConfig>(routingPath(agentName, 'model-listing'), {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mode }),
  });
}

/* -- Routing: hosted tools on translated routes -- */

export type HostedToolsPolicy = 'drop' | 'strict';

export interface HostedToolsConfig {
  policy: HostedToolsPolicy;
}

export function getHostedToolsPolicy(agentName: string) {
  return fetchJson<HostedToolsConfig>(routingPath(agentName, 'hosted-tools'));
}

export function updateHostedToolsPolicy(agentName: string, policy: HostedToolsPolicy) {
  return fetchMutate<HostedToolsConfig>(routingPath(agentName, 'hosted-tools'), {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ policy }),
  });
}

export interface ClaudeCodeSettingsConfig {
  settings: Record<string, unknown> | null;
}

export function getClaudeCodeSettings(agentName: string) {
  return fetchJson<ClaudeCodeSettingsConfig>(routingPath(agentName, 'claude-code-settings'));
}

export function updateClaudeCodeSettings(
  agentName: string,
  settings: Record<string, unknown> | null,
) {
  return fetchMutate<ClaudeCodeSettingsConfig>(routingPath(agentName, 'claude-code-settings'), {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ settings }),
  });
}

/* -- Routing: Tier Assignments -- */

/**
 * Per-route outbound request body parameters merged into the provider
 * request before forwarding. Today's only knob is DeepSeek's `thinking`
 * toggle; new keys (`reasoning_effort`, `safety`, custom-provider params)
 * land here as their UI ships. Storage is per-(agent, route) on the
 * `agent_model_params` table — see `services/api/model-params.ts` for the
 * CRUD client.
 */
export type { RequestParamDefaults } from 'thinker-shared';

export interface TierAssignment {
  id: string;
  agent_id: string;
  tier: string;
  override_route: ModelRoute | null;
  auto_assigned_route: ModelRoute | null;
  fallback_routes: ModelRoute[] | null;
  output_modality?: OutputModality;
  response_mode?: ResponseMode;
  updated_at: string;
  /** Status of each stored route, computed by the backend on every read. */
  route_status?: ChainRouteStatus;
}

export function getTierAssignments(agentName: string) {
  return fetchJson<TierAssignment[]>(routingPath(agentName, 'tiers'));
}

export function overrideTier(
  agentName: string,
  tier: string,
  model: string,
  provider: string,
  authType?: AuthType,
  providerKeyLabel?: string,
) {
  // The backend requires the structured (provider, authType, model) tuple now
  // that legacy column persistence is gone. authType is optional only for
  // backwards-compatible callsites that haven't yet been updated; the request
  // will be rejected by the backend when authType is missing for an ambiguous
  // model name.
  const body: Record<string, unknown> = { model, provider };
  if (authType) {
    body.authType = authType;
    const route: ModelRoute = providerKeyLabel
      ? { provider, authType, model, keyLabel: providerKeyLabel }
      : { provider, authType, model };
    body.route = route;
  }
  if (providerKeyLabel) body.providerKeyLabel = providerKeyLabel;
  return fetchMutate<TierAssignment>(routingPath(agentName, `tiers/${encodeURIComponent(tier)}`), {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

export function resetTier(agentName: string, tier: string) {
  return fetchMutate(routingPath(agentName, `tiers/${encodeURIComponent(tier)}`), {
    method: 'DELETE',
  });
}

export function setTierResponseMode(agentName: string, tier: string, responseMode: ResponseMode) {
  return fetchMutate<TierAssignment>(
    routingPath(agentName, `tiers/${encodeURIComponent(tier)}/response-mode`),
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ response_mode: responseMode }),
    },
  );
}

export function resetAllTiers(agentName: string) {
  return fetchMutate(routingPath(agentName, 'tiers/reset-all'), { method: 'POST' });
}

/* -- Routing: Fallbacks -- */

export function getFallbacks(agentName: string, tier: string) {
  return fetchJson<ModelRoute[]>(
    routingPath(agentName, `tiers/${encodeURIComponent(tier)}/fallbacks`),
  );
}

export function setFallbacks(
  agentName: string,
  tier: string,
  models: string[],
  routes?: ModelRoute[],
) {
  const body: Record<string, unknown> = { models };
  if (routes && routes.length === models.length) body.routes = routes;
  return fetchMutate<ModelRoute[]>(
    routingPath(agentName, `tiers/${encodeURIComponent(tier)}/fallbacks`),
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    },
  );
}

export function clearFallbacks(agentName: string, tier: string) {
  return fetchMutate(routingPath(agentName, `tiers/${encodeURIComponent(tier)}/fallbacks`), {
    method: 'DELETE',
  });
}

/* -- Routing: Available Models -- */

export interface AvailableModel {
  model_name: string;
  provider: string;
  auth_type?: AuthType;
  /** Labels of the accounts (connections) that list this model, primary key first. */
  key_labels?: string[];
  input_price_per_token: number | null;
  output_price_per_token: number | null;
  /** Per-request USD cost for per-request subscriptions (e.g. OpenCode Go). */
  cost_per_request?: number | null;
  context_window: number;
  capability_reasoning: boolean;
  capability_code: boolean;
  capabilities?: ModelCapability[];
  input_modalities?: ModelModality[];
  output_modalities?: ModelModality[];
  quality_score: number;
  /** When the provider retires the model (ISO instant), if announced. */
  retires_at?: string | null;
  display_name?: string | null;
  provider_display_name?: string | null;
}

export function getAvailableModels(agentName: string) {
  return fetchJson<AvailableModel[]>(routingPath(agentName, 'available-models'));
}

export function refreshModels(agentName: string) {
  return fetchMutate<{ ok: boolean }>(routingPath(agentName, 'refresh-models'), {
    method: 'POST',
  });
}

export interface ProviderRefreshResult {
  ok: boolean;
  model_count: number;
  last_fetched_at: string | null;
  error: string | null;
}

export function refreshProviderModels(agentName: string, provider: string, authType?: AuthType) {
  const base = routingPath(agentName, `providers/${encodeURIComponent(provider)}/refresh-models`);
  const path = authType ? `${base}?authType=${authType}` : base;
  return fetchMutate<ProviderRefreshResult>(path, { method: 'POST' }).finally(() =>
    invalidateCustomProvidersCache(),
  );
}

/* -- Agent Enabled Providers -- */

export interface EnabledProviders {
  enabled: string[];
}

export interface AgentProviderDisableImpact {
  affected_tiers: Array<{ tier: string; model: string; position: string }>;
  /** Virtual models (ADR 0004) whose own override or fallbacks use the provider. */
  affected_virtual_models?: Array<{
    id: string;
    name: string;
    agent: string;
    model: string;
    position: string;
  }>;
}

function enabledProvidersPath(agentName: string, suffix = ''): string {
  const encodedAgent = encodeURIComponent(agentName);
  return suffix
    ? `/agents/${encodedAgent}/enabled-providers${suffix.startsWith('/') ? suffix : `/${suffix}`}`
    : `/agents/${encodedAgent}/enabled-providers`;
}

export function getEnabledProviders(agentName: string) {
  return fetchJson<EnabledProviders>(enabledProvidersPath(agentName));
}

export function getAgentProviderDisableImpact(agentName: string, userProviderId: string) {
  return fetchJson<AgentProviderDisableImpact>(
    enabledProvidersPath(agentName, `${encodeURIComponent(userProviderId)}/impact`),
  );
}

export function enableProviderForAgent(agentName: string, userProviderId: string) {
  return fetchMutate<{ ok: boolean }>(
    enabledProvidersPath(agentName, encodeURIComponent(userProviderId)),
    { method: 'PUT' },
  );
}

export function disableProviderForAgent(agentName: string, userProviderId: string) {
  return fetchMutate<{ ok: boolean }>(
    enabledProvidersPath(agentName, encodeURIComponent(userProviderId)),
    { method: 'DELETE' },
  );
}

/* -- Routing: Pricing cache health -- */

export interface PricingHealth {
  model_count: number;
  last_fetched_at: string | null;
  /** False when THINKER_CATALOG_SYNC turns the public catalog sync off. */
  sync_enabled?: boolean;
}

export function getPricingHealth() {
  return fetchJson<PricingHealth>('/routing/pricing-health');
}

export function refreshPricing() {
  return fetchMutate<{ ok: boolean; model_count: number; last_fetched_at: string | null }>(
    '/routing/pricing/refresh',
    { method: 'POST' },
  );
}

/* -- Routing: Custom Providers -- */

export type CustomProviderApiKind = 'openai' | 'anthropic' | 'responses' | 'google' | 'azure';

export interface CustomProviderModel extends LocalModelFacts<LocalModelCapability> {
  model_name: string;
  input_price_per_million_tokens?: number;
  output_price_per_million_tokens?: number;
  price_estimated?: boolean;
  /** Model an Azure deployment serves: its limits and prices apply. */
  base_model?: string;
}

/** A models.dev provider that becomes a custom provider with a key. */
export interface ProviderTemplate {
  id: string;
  name: string;
  /** Null where every account has its own address (Azure). */
  base_url: string | null;
  api_kind: CustomProviderApiKind;
  doc_url: string | null;
  model_count: number;
}

/** Empty when the public catalog was never loaded (THINKER_CATALOG_SYNC=false). */
export async function getProviderTemplates(agentName: string): Promise<ProviderTemplate[]> {
  const path = routingPath(agentName, 'custom-providers/templates');
  return (await fetchJson<{ templates: ProviderTemplate[] }>(path)).templates;
}

export function getProviderTemplate(agentName: string, id: string) {
  return fetchJson<ProviderTemplate & { models: CustomProviderModel[] }>(
    routingPath(agentName, `custom-providers/templates/${encodeURIComponent(id)}`),
  );
}

export type LocalServerType =
  'ollama' | 'lmstudio' | 'llamacpp' | 'vllm' | 'sglang' | 'generic' | 'searxng';
export type LocalModelCapability = 'tools' | 'vision' | 'reasoning';

/** Connection settings of one local server (all user-editable). */
export interface LocalServerConfig {
  scheme: 'http' | 'https';
  host: string;
  port: number;
  path_prefix: string;
  request_timeout_ms: number;
  probe_timeout_ms: number;
}

export interface LocalServerDefaults {
  type: LocalServerType;
  display_name: string;
  /** Env var that pre-fills a new server (OLLAMA_HOST, THINKER_*_BASE_URL). */
  env: string;
  default_port: number;
  config: LocalServerConfig;
}

export interface LocalProbeModel extends LocalModelReport<LocalModelCapability> {
  model_name: string;
  /** Other ids the server answers the same model by. */
  aliases?: string[];
  loaded?: boolean;
}

export interface CustomProviderData {
  id: string;
  name: string;
  /** Public prefix of the provider's model ids (`<alias>/<model>`); null = internal id. */
  alias: string | null;
  base_url: string;
  api_kind: CustomProviderApiKind;
  /** How the key is sent; null = the format's default. */
  auth_header?: string | null;
  /** Decision API the endpoint serves natively (System One or OpenAI Decisions). */
  decision_api_format?: 'systemone' | 'openai_decisions' | null;
  decision_path?: string | null;
  /** Set for local servers (Ollama, LM Studio, llama.cpp, vLLM, SGLang, any compatible one). */
  local_type?: LocalServerType | null;
  local_config?: LocalServerConfig | null;
  has_api_key: boolean;
  /** Key pool in the order the proxy tries it (managed through the provider key endpoints). */
  keys?: Array<{
    label: string;
    key_prefix: string | null;
    key_masked?: string | null;
    priority: number;
  }>;
  /** Primary connection's stream warm-up override in ms; null inherits. */
  stream_warmup_ms?: number | null;
  /** Primary connection's stream idle timeout override in ms; null inherits. */
  stream_idle_timeout_ms?: number | null;
  models: CustomProviderModel[];
  created_at: string;
}

// Module-scoped cache so Overview / MessageLog / Routing don't each refetch
// the same custom-providers list when mounting in sequence. Custom providers
// are user-global, so a create/update/delete from one agent changes the list
// every agent sees — mutations below invalidate ALL entries, and the 'routing'
// SSE event (emitted by the backend on those mutations) does the same for other
// already-open clients.
const customProvidersCache = new Map<string, Promise<CustomProviderData[]>>();

export function invalidateCustomProvidersCache(agentName?: string): void {
  if (agentName === undefined) {
    customProvidersCache.clear();
    return;
  }
  customProvidersCache.delete(agentName);
}

export function getCustomProviders(agentName: string): Promise<CustomProviderData[]> {
  const cached = customProvidersCache.get(agentName);
  if (cached) return cached;
  // Opt out of the shared SWR cache (core.ts): this endpoint already has its own
  // module-scoped cache + invalidation (above), and double-caching would let a
  // stale SWR entry mask the invalidations this function manages.
  const promise = fetchJson<CustomProviderData[]>(
    routingPath(agentName, 'custom-providers'),
    undefined,
    { cache: false },
  ).catch((err) => {
    customProvidersCache.delete(agentName);
    throw err;
  });
  customProvidersCache.set(agentName, promise);
  return promise;
}

export function createCustomProvider(
  agentName: string,
  data: {
    name: string;
    alias?: string | null;
    /** Omitted for a local server: the backend builds it from `local_config`. */
    base_url?: string;
    api_kind?: CustomProviderApiKind;
    auth_header?: string | null;
    decision_api_format?: 'systemone' | 'openai_decisions' | null;
    decision_path?: string | null;
    local_type?: LocalServerType;
    local_config?: Partial<LocalServerConfig>;
    apiKey?: string;
    models: CustomProviderModel[];
  },
) {
  invalidateCustomProvidersCache();
  return fetchMutate<CustomProviderData>(routingPath(agentName, 'custom-providers'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
}

export function updateCustomProvider(
  agentName: string,
  id: string,
  data: {
    name?: string;
    alias?: string | null;
    base_url?: string;
    api_kind?: CustomProviderApiKind;
    auth_header?: string | null;
    local_config?: Partial<LocalServerConfig>;
    /** Empty or null removes the stored key. */
    apiKey?: string | null;
    models?: CustomProviderModel[];
  },
) {
  invalidateCustomProvidersCache();
  return fetchMutate<CustomProviderData>(
    routingPath(agentName, `custom-providers/${encodeURIComponent(id)}`),
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    },
  );
}

export async function probeCustomProvider(
  agentName: string,
  base_url: string,
  apiKey?: string,
  api_kind?: CustomProviderApiKind,
  provider_name?: string,
  // Edit-mode: forwarding the id lets the backend probe with the stored
  // key (the form never has plaintext). See ProbeCustomProviderDto.
  provider_id?: string,
  auth_header?: string | null,
) {
  const res = await fetch(`${BASE_URL}${routingPath(agentName, 'custom-providers/probe')}`, {
    method: 'POST',
    credentials: 'include',
    headers: withOrganizationHeader({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({
      base_url,
      apiKey,
      api_kind,
      provider_name,
      provider_id,
      ...(auth_header ? { auth_header } : {}),
    }),
  });
  if (!res.ok) {
    const message = await parseErrorMessage(res);
    throw new Error(message);
  }
  const text = await res.text();
  if (!text) return { models: [] } as { models: CustomProviderModel[] };
  return JSON.parse(text) as { models: CustomProviderModel[] };
}

/** Pre-filled settings of a new local server, per type. */
export function getLocalServerDefaults(agentName: string) {
  return fetchJson<LocalServerDefaults[]>(
    routingPath(agentName, 'custom-providers/local-defaults'),
  );
}

/**
 * Test a local server with its own software's endpoints and list its chat
 * models. `provider_id` (edit mode) lets the backend reuse the stored key when
 * the settings still point at the saved server.
 */
export async function probeLocalServer(
  agentName: string,
  data: {
    local_type: LocalServerType;
    local_config: Partial<LocalServerConfig>;
    apiKey?: string;
    provider_id?: string;
  },
) {
  const res = await fetch(`${BASE_URL}${routingPath(agentName, 'custom-providers/probe')}`, {
    method: 'POST',
    credentials: 'include',
    headers: withOrganizationHeader({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(data),
  });
  if (!res.ok) throw new Error(await parseErrorMessage(res));
  return (await res.json()) as { version?: string; base_url: string; models: LocalProbeModel[] };
}

export function deleteCustomProvider(agentName: string, id: string) {
  invalidateCustomProvidersCache();
  return fetchMutate<{ ok: boolean }>(
    routingPath(agentName, `custom-providers/${encodeURIComponent(id)}`),
    { method: 'DELETE' },
  );
}
