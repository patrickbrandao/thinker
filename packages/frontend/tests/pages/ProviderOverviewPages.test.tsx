import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ComponentType, ReactElement, ReactNode } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router';

const routerState = vi.hoisted(() => ({
  navigate: vi.fn(),
  params: { connectionId: 'conn-openai' } as Record<string, string>,
}));

const apiMocks = vi.hoisted(() => ({
  getAgents: vi.fn(),
  getCustomProviders: vi.fn(),
  getGlobalProviders: vi.fn(),
  getGlobalProviderUsage: vi.fn(),
  disconnectConnection: vi.fn(),
  renameConnection: vi.fn(),
  refreshConnectionModels: vi.fn(),
  getProviderModels: vi.fn(),
  fetchMutate: vi.fn(),
  getOverview: vi.fn(),
  getRecentRequests: vi.fn(),
  getModelUsage: vi.fn(),
  getOverviewAgentUsage: vi.fn(),
  getOverviewProviderUsage: vi.fn(),
  getConnectionDetail: vi.fn(),
  getProviderAnalytics: vi.fn(),
  getPerAgentTimeseries: vi.fn(),
  getPerAgentMessageTimeseries: vi.fn(),
  getReliabilityStats: vi.fn(),
  getRequestStatusTimeseries: vi.fn(),
  getPerAgentCostTimeseries: vi.fn(),
}));

// Real router (Link, useParams); only navigation is spied on.
vi.mock('react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-router')>()),
  useNavigate: () => routerState.navigate,
}));

vi.mock('../../src/services/api/core.js', () => ({
  fetchJson: () => Promise.resolve({ by_class: {}, by_origin: {} }),
  fetchMutate: (...args: unknown[]) => apiMocks.fetchMutate(...args),
  routingPath: (agent: string, path: string) => `/api/v1/routing/${agent}/${path}`,
}));

vi.mock('../../src/services/api.js', async () => {
  const providers = await vi.importActual<typeof import('../../src/services/api/providers')>(
    '../../src/services/api/providers',
  );
  return {
    getAgents: (...args: unknown[]) => apiMocks.getAgents(...args),
    getCustomProviders: (...args: unknown[]) => apiMocks.getCustomProviders(...args),
    getGlobalProviders: (...args: unknown[]) => apiMocks.getGlobalProviders(...args),
    getGlobalProviderUsage: (...args: unknown[]) => apiMocks.getGlobalProviderUsage(...args),
    getRecentRequests: (...args: unknown[]) => apiMocks.getRecentRequests(...args),
    // Real merge so the page's config+usage join stays under test.
    mergeUsage: providers.mergeUsage,
  };
});

vi.mock('../../src/services/api/routing.js', () => ({
  disconnectConnection: (...args: unknown[]) => apiMocks.disconnectConnection(...args),
  renameConnection: (...args: unknown[]) => apiMocks.renameConnection(...args),
  refreshConnectionModels: (...args: unknown[]) => apiMocks.refreshConnectionModels(...args),
}));

vi.mock('../../src/services/api/provider-models.js', () => ({
  getProviderModels: (...args: unknown[]) => apiMocks.getProviderModels(...args),
}));

vi.mock('../../src/services/api/analytics.js', () => ({
  RECOVERED_REQUESTS_TOOLTIP: 'Successful requests that were recovered by fallback.',
  REQUEST_SUCCESS_RATE_TOOLTIP:
    'Successful requests over all requests. Recovered requests count as successful.',
  TOTAL_ATTEMPTS_TOOLTIP:
    'Every provider call counts here, including fallback retries. One request can produce several attempts.',
  MODEL_SUCCESS_RATE_TOOLTIP: 'Successful attempts over all attempts for this model.',
  PROVIDER_SUCCESS_RATE_TOOLTIP: 'Successful attempts over all attempts for this provider.',
  CONNECTION_SUCCESS_RATE_TOOLTIP_30D:
    'Successful attempts over all attempts for this connection, over the last 30 days.',
  CONNECTION_SUCCESS_RATE_TOOLTIP:
    'Successful attempts over all attempts for this connection, on the filtered period.',
  CONNECTION_HARNESS_SUCCESS_RATE_TOOLTIP:
    'Successful attempts over all attempts for this harness on this connection.',
  HARNESS_SUCCESS_RATE_TOOLTIP: 'Successful requests over all requests for this harness.',
  HARNESS_TOTAL_REQUESTS_TOOLTIP:
    'Logical requests from this harness, one per call, whatever the number of attempts.',
  attemptSuccessRate: (row: { attempts: number; succeeded?: number }) =>
    !row.attempts || row.succeeded == null ? null : row.succeeded / row.attempts,
  getOverview: (...args: unknown[]) => apiMocks.getOverview(...args),
  getModelUsage: (...args: unknown[]) => apiMocks.getModelUsage(...args),
  getOverviewAgentUsage: (...args: unknown[]) => apiMocks.getOverviewAgentUsage(...args),
  getOverviewProviderUsage: (...args: unknown[]) => apiMocks.getOverviewProviderUsage(...args),
  getConnectionDetail: (...args: unknown[]) => apiMocks.getConnectionDetail(...args),
  getProviderAnalytics: (...args: unknown[]) => apiMocks.getProviderAnalytics(...args),
  getPerAgentTimeseries: (...args: unknown[]) => apiMocks.getPerAgentTimeseries(...args),
  getPerAgentMessageTimeseries: (...args: unknown[]) =>
    apiMocks.getPerAgentMessageTimeseries(...args),
  getPerAgentCostTimeseries: (...args: unknown[]) => apiMocks.getPerAgentCostTimeseries(...args),
  getReliabilityStats: (...args: unknown[]) => apiMocks.getReliabilityStats(...args),
  getRequestStatusTimeseries: (...args: unknown[]) => apiMocks.getRequestStatusTimeseries(...args),
  getPerProviderReliability: () => Promise.resolve([]),
  getPerModelReliability: () => Promise.resolve([]),
  getPerAgentReliability: () => Promise.resolve([]),
  getErrorBreakdown: () => Promise.resolve({ by_class: {}, by_origin: {} }),
}));

vi.mock('../../src/services/providers.js', () => ({
  PROVIDERS: [
    { id: 'openai', name: 'OpenAI' },
    { id: 'anthropic', name: 'Anthropic', supportsSubscription: true },
    { id: 'ollama', name: 'Ollama', localOnly: true },
  ],
  LOCAL_PROVIDERS: [{ id: 'ollama', name: 'Ollama', localOnly: true }],
  AZURE_PROVIDER: { id: 'azure', name: 'Azure OpenAI / Foundry' },
}));

vi.mock('../../src/components/ProviderIcon.jsx', () => ({
  // Return null for custom: ids and for the special 'mystery' provider so both
  // the custom and non-custom icon-fallback branches are exercised.
  providerIcon: (provider: string) =>
    provider.startsWith('custom:') || provider === 'mystery' ? null : (
      <span data-provider-icon={provider} />
    ),
  // Return null so the colored-initial fallback path is exercised.
  customProviderLogo: () => null,
}));

vi.mock('../../src/components/MultiAgentTokenChart.jsx', () => ({
  AGENT_COLORS: ['#111111', '#222222', '#333333'],
  default: () => <div data-testid="multi-agent-token-chart" />,
}));

vi.mock('../../src/components/ProviderChartCard.jsx', () => ({
  default: (props: {
    activeView: string;
    onViewChange: (view: 'messages' | 'tokens' | 'cost') => void;
    tokensValue: number;
    tokensTrendPct?: number;
    requestsValue: number;
    requestsTrendPct?: number;
    costValue?: number;
    costTrendPct?: number;
    costInfoTooltip?: string;
    range?: string;
    agentTimeseries?: { agents: string[]; timeseries: unknown[] };
    agentRequestTimeseries?: { agents: string[]; timeseries: unknown[] };
    agentCostTimeseries?: { agents: string[]; timeseries: unknown[] };
    requestStatusTimeseries?: { keys: string[] };
    recoveredTimeseries?: { keys: string[] };
    recoveredValue?: number;
    seriesFilters?: ReactNode;
    colorMap?: Record<string, string>;
  }) => (
    <div data-active-view={props.activeView} data-testid="provider-chart-card">
      <button onClick={() => props.onViewChange('messages')}>Requests chart</button>
      <button onClick={() => props.onViewChange('tokens')}>Tokens chart</button>
      <button onClick={() => props.onViewChange('cost')}>Cost chart</button>
      <span>{props.tokensValue}</span>
      <span>{props.tokensTrendPct ?? 0}</span>
      <span>{props.requestsValue}</span>
      <span>{props.requestsTrendPct ?? 0}</span>
      <span>{props.costValue ?? 0}</span>
      <span>{props.costTrendPct ?? 0}</span>
      <span>{props.costInfoTooltip ?? ''}</span>
      <span>{props.range}</span>
      <span data-testid="ts-agents">{props.agentTimeseries?.agents.join(',') ?? ''}</span>
      <span data-testid="msg-agents">{props.agentRequestTimeseries?.agents.join(',') ?? ''}</span>
      <span data-testid="cost-agents">{props.agentCostTimeseries?.agents.join(',') ?? ''}</span>
      <span data-testid="color-keys">{Object.keys(props.colorMap ?? {}).join(',')}</span>
      <span data-testid="status-keys">{props.requestStatusTimeseries?.keys.join(',') ?? ''}</span>
      <span data-testid="recovered-keys">{props.recoveredTimeseries?.keys.join(',') ?? ''}</span>
      <span data-testid="recovered-value">{props.recoveredValue ?? ''}</span>
      <div data-testid="series-filters">{props.seriesFilters}</div>
    </div>
  ),
}));

vi.mock('../../src/components/UnifiedChartCard.jsx', () => ({
  default: (props: {
    activeTab: string;
    onTabChange: (tab: 'requests' | 'failed' | 'tokens' | 'cost') => void;
    tokensValue: number;
    tokensTrendPct?: number;
    requestsValue: number;
    requestsInfoTooltip?: string;
    requestsTrendPct?: number;
    failedValue?: number;
    failedTrendPct?: number;
    failedTimeseries?: unknown;
    failedFilter?: string;
    onFailedFilterChange?: (f: string) => void;
    costValue?: number;
    costTrendPct?: number;
    costInfoTooltip?: string;
    range?: string;
    agentTimeseries?: { agents: string[]; timeseries: unknown[] };
    agentRequestTimeseries?: { agents: string[]; timeseries: unknown[] };
    agentCostTimeseries?: { agents: string[]; timeseries: unknown[] };
    requestStatusTimeseries?: { keys: string[] };
    recoveredTimeseries?: { keys: string[] };
    recoveredValue?: number;
    seriesFilters?: ReactNode;
    colorMap?: Record<string, string>;
  }) => (
    <div data-active-view={props.activeTab} data-testid="provider-chart-card">
      <button onClick={() => props.onTabChange('requests')}>Requests chart</button>
      <button onClick={() => props.onTabChange('failed')}>Failed chart</button>
      <button onClick={() => props.onTabChange('tokens')}>Tokens chart</button>
      <button onClick={() => props.onTabChange('cost')}>Cost chart</button>
      <span>{props.tokensValue}</span>
      <span>{props.tokensTrendPct ?? 0}</span>
      <span>{props.requestsValue}</span>
      <span>{props.requestsTrendPct ?? 0}</span>
      <span>{props.failedValue ?? 0}</span>
      <span>{props.failedTrendPct ?? 0}</span>
      <span>{props.costValue ?? 0}</span>
      <span>{props.costTrendPct ?? 0}</span>
      <span>{props.costInfoTooltip ?? ''}</span>
      <span>{props.range}</span>
      <span data-testid="requests-info-tooltip">{props.requestsInfoTooltip ?? ''}</span>
      <span data-testid="ts-agents">{props.agentTimeseries?.agents.join(',') ?? ''}</span>
      <span data-testid="msg-agents">{props.agentRequestTimeseries?.agents.join(',') ?? ''}</span>
      <span data-testid="cost-agents">{props.agentCostTimeseries?.agents.join(',') ?? ''}</span>
      <span data-testid="color-keys">{Object.keys(props.colorMap ?? {}).join(',')}</span>
      <span data-testid="status-keys">{props.requestStatusTimeseries?.keys.join(',') ?? ''}</span>
      <span data-testid="recovered-keys">{props.recoveredTimeseries?.keys.join(',') ?? ''}</span>
      <span data-testid="recovered-value">{props.recoveredValue ?? ''}</span>
      <div data-testid="series-filters">{props.seriesFilters}</div>
    </div>
  ),
}));

vi.mock('../../src/components/Sparkline.jsx', () => ({
  default: (props: { data: number[] }) => <span data-testid="sparkline">{props.data.length}</span>,
}));

vi.mock('../../src/components/Select.jsx', () => ({
  default: (props: {
    value: string;
    onChange: (value: string) => void;
    options: Array<{
      label: string;
      value: string;
      disabled?: boolean;
      description?: string;
      badge?: unknown;
    }>;
  }) => (
    <select value={props.value} onChange={(e) => props.onChange(e.currentTarget.value)}>
      {props.options.map((option) => (
        <option key={option.value} value={option.value} disabled={option.disabled}>
          {option.description ? `${option.label} · ${option.description}` : option.label}
        </option>
      ))}
    </select>
  ),
}));

vi.mock('../../src/components/AddAgentModal.jsx', () => ({
  default: (props: { open: boolean; onClose: () => void }) =>
    props.open ? (
      <div data-testid="add-agent-modal">
        <button onClick={props.onClose}>Dismiss add agent</button>
      </div>
    ) : null,
}));

const mockCustomProviderForm = vi.fn();
vi.mock('../../src/components/CustomProviderForm.jsx', () => ({
  default: (props: Record<string, unknown>) => {
    mockCustomProviderForm(props);
    return (
      <div data-testid="custom-provider-form">
        Edit custom provider
        <button onClick={() => (props.onCreated as () => void)()}>form-created</button>
        <button onClick={() => (props.onBack as () => void)()}>form-back</button>
        <button
          onClick={() => {
            if (props.onDeleted) (props.onDeleted as () => void)();
          }}
        >
          form-deleted
        </button>
      </div>
    );
  },
}));

vi.mock('../../src/components/ProviderSelectModal.jsx', () => ({
  default: (props: {
    agentName?: string;
    providers?: unknown[];
    customProviders?: unknown[];
    providerDeepLink?: { providerId: string } | null;
    onClose: () => void;
    onUpdate: () => void;
  }) => (
    <div data-provider={props.providerDeepLink?.providerId ?? ''}>
      Provider modal
      <span>{props.agentName ?? ''}</span>
      <span>{props.providers?.length ?? 0}</span>
      <span data-testid="modal-custom">{props.customProviders?.length ?? 0}</span>
      <button onClick={props.onUpdate}>Modal update</button>
      <button onClick={props.onClose}>Modal close</button>
    </div>
  ),
}));

vi.mock('../../src/components/AuthBadge.jsx', () => ({
  authLabel: (authType: string) => `auth:${authType}`,
  authBadgeFor: (authType: string | null) => <span data-auth-badge={authType ?? ''} />,
}));

// SSE pings are signals pages subscribe to with useSignal; they never fire here.
vi.mock('../../src/services/sse.js', async () => {
  const { signal } = await import('../../src/lib/signal.js');
  return {
    agentPing: signal(0),
    messagePing: signal(0),
    analyticsPing: signal(0),
    routingPing: signal(0),
  };
});

const toastMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn() }));
vi.mock('../../src/services/toast-store.js', () => ({
  toast: {
    success: (...args: unknown[]) => toastMock.success(...args),
    error: (...args: unknown[]) => toastMock.error(...args),
    warning: (...args: unknown[]) => toastMock.warning(...args),
  },
}));

vi.mock('../../src/services/connection-breadcrumb-store.js', () => ({
  setConnectionBreadcrumb: vi.fn(),
}));

const { MOCK_FREE_PLAN_REQUESTS_PER_MONTH } = vi.hoisted(() => ({
  MOCK_FREE_PLAN_REQUESTS_PER_MONTH: 10_000,
}));

vi.mock('thinker-shared', async (importOriginal) => ({
  ...(await importOriginal<typeof import('thinker-shared')>()),
  FREE_PLAN_REQUESTS_PER_MONTH: MOCK_FREE_PLAN_REQUESTS_PER_MONTH,
  PLAN_LIMITS: {
    free: { requestsPerMonth: MOCK_FREE_PLAN_REQUESTS_PER_MONTH },
    pro: { requestsPerMonth: null },
  },
  platformIcon: () => 'robot',
  PLATFORM_LABELS: { codex: 'Codex' },
  // routing-utils (imported by GlobalOverview for stripCustomPrefix) reads
  // these at module scope.
  SHARED_PROVIDERS: [],
  underlyingGatewayModel: (m: string) =>
    m.startsWith('opencode-go/') ? m.slice('opencode-go/'.length) : null,
  inferProviderFromModel: (m: string) => (m.startsWith('custom:') ? 'custom' : null),
  isSuccessStatus: (s: string | null | undefined) => s == null || s === 'ok' || s === 'success',
}));

import ConnectionDetail from '../../src/pages/providers/ConnectionDetail';
import { setConnectionBreadcrumb } from '../../src/services/connection-breadcrumb-store.js';

/** Renders a page inside the router; the connection route reads routerState.params. */
function renderPage(ui: ReactElement, path?: string) {
  const entry =
    path ?? `/providers/connections/${encodeURIComponent(routerState.params.connectionId ?? '')}`;
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route path="/providers/connections/:connectionId" element={ui} />
        <Route path="*" element={ui} />
      </Routes>
    </MemoryRouter>,
  );
}

const overviewResponse = {
  summary: {
    tokens_today: { value: 1200, trend_pct: 12 },
    cost_today: { value: 3.21, trend_pct: -4 },
    messages: { value: 18, trend_pct: 5 },
  },
  token_usage: [{ hour: '2026-06-04 10:00:00', input_tokens: 700, output_tokens: 500 }],
  message_usage: [{ hour: '2026-06-04 10:00:00', count: 18 }],
  cost_by_model: [
    {
      model: 'gpt-5',
      display_name: 'GPT-5',
      tokens: 1200,
      share_pct: 75,
      estimated_cost: 1.23,
      auth_type: 'api_key',
      provider: 'openai',
    },
    {
      // Custom provider row with a backend-resolved name → letter avatar +
      // stripped model text (the literal `custom:` prefix must never render).
      model: 'custom:cp-1/llama-local',
      display_name: 'custom:cp-1/llama-local',
      tokens: 300,
      share_pct: 19,
      estimated_cost: 0.44,
      auth_type: 'api_key',
      provider: 'custom:cp-1',
      custom_provider_name: 'Custom Provider',
    },
    {
      // Deleted custom provider (NULL name) → letter falls back to the model.
      model: 'custom:cp-gone/zeta-model',
      display_name: 'custom:cp-gone/zeta-model',
      tokens: 100,
      share_pct: 6,
      estimated_cost: 0.1,
      auth_type: 'api_key',
      provider: 'custom:cp-gone',
      custom_provider_name: null,
    },
    {
      // Legacy row with no stored provider → no icon, plain display name.
      model: 'orphan-model',
      display_name: 'Orphan Model',
      tokens: 10,
      share_pct: 1,
      estimated_cost: 0.01,
      auth_type: null,
      provider: null,
    },
  ],
  recent_activity: [
    {
      id: 'msg-recent-1',
      timestamp: '2026-06-04T10:00:00Z',
      agent_name: 'demo-agent',
      model: 'gpt-5',
      input_tokens: 800,
      output_tokens: 400,
      total_tokens: 1200,
      provider: 'openai',
      auth_type: 'api_key',
      status: 'ok',
      cost: 1.23,
    },
    {
      id: 'msg-recent-2',
      timestamp: '2026-06-04T09:00:00Z',
      agent_name: 'demo-agent',
      model: 'gpt-5',
      input_tokens: 30,
      output_tokens: 20,
      total_tokens: 50,
      provider: 'openai',
      auth_type: 'api_key',
      status: 'retry',
      cost: 0.01,
    },
    {
      id: 'msg-recent-3',
      timestamp: '2026-06-04T08:00:00Z',
      agent_name: 'worker-agent',
      model: '',
      input_tokens: 0,
      output_tokens: 0,
      total_tokens: 0,
      status: 'error',
      cost: 0,
    },
  ],
  has_data: true,
  has_providers: true,
};

const providersResponse = {
  providers: [
    {
      provider: 'openai',
      auth_type: 'api_key',
      connection_count: 1,
      connections: [{ id: 'conn-openai', label: 'Default', is_active: true }],
      total_models: 10,
      consumption_tokens: 1200,
      consumption_messages: 18,
      consumption_cost: 3.21,
      sparkline_7d: [1, 2, 3],
      last_used_at: '2026-06-04T10:00:00Z',
    },
    {
      provider: 'anthropic',
      auth_type: 'subscription',
      connection_count: 1,
      connections: [{ id: 'conn-anthropic', label: 'Claude', is_active: true }],
      total_models: 8,
      consumption_tokens: 900,
      consumption_messages: 12,
      consumption_cost: 0,
      sparkline_7d: [],
      last_used_at: '2026-06-04T10:00:00Z',
    },
    {
      provider: 'ollama',
      auth_type: 'local',
      connection_count: 1,
      connections: [{ id: 'conn-ollama', label: 'Local', is_active: false }],
      total_models: 3,
      consumption_tokens: 600,
      consumption_messages: 8,
      consumption_cost: 0,
      sparkline_7d: [1, 1, 2],
      last_used_at: '2026-06-04T10:00:00Z',
    },
    {
      provider: 'custom:cp-1',
      auth_type: 'api_key',
      // Backend-resolved custom provider name (LEFT JOIN on custom_providers).
      display_name: 'Custom Provider',
      connection_count: 1,
      connections: [{ id: 'conn-custom', label: 'My custom key', is_active: true }],
      total_models: 2,
      consumption_tokens: 300,
      consumption_messages: 4,
      consumption_cost: 0.44,
      sparkline_7d: [0, 1, 1],
      last_used_at: '2026-06-04T10:00:00Z',
    },
    {
      provider: 'custom:cp-2',
      auth_type: 'subscription',
      display_name: 'Sub Custom',
      connection_count: 1,
      connections: [{ id: 'conn-custom-sub', label: 'Default', is_active: true }],
      total_models: 1,
      consumption_tokens: 100,
      consumption_messages: 2,
      consumption_cost: 0,
      sparkline_7d: [],
      last_used_at: '2026-06-04T10:00:00Z',
    },
    {
      provider: 'custom:cp-3',
      auth_type: 'local',
      connection_count: 1,
      connections: [{ id: 'conn-custom-local', label: 'Default', is_active: true }],
      total_models: 1,
      consumption_tokens: 50,
      consumption_messages: 1,
      consumption_cost: 0,
      sparkline_7d: [],
      last_used_at: '2026-06-04T10:00:00Z',
    },
    {
      // Non-custom provider with no icon → exercises the non-custom
      // icon-fallback branch in the provider connections table.
      provider: 'mystery',
      auth_type: 'api_key',
      connection_count: 1,
      connections: [{ id: 'conn-mystery', label: 'Default', is_active: true }],
      total_models: 0,
      consumption_tokens: 10,
      consumption_messages: 1,
      consumption_cost: 0,
      sparkline_7d: [],
      last_used_at: '2026-06-04T10:00:00Z',
    },
  ],
  model_counts: { openai: 10, anthropic: 8, ollama: 3 },
};

// Derive the usage-endpoint payload from the config fixture so GlobalOverview's
// merged provider table shows the same numbers as before the config/usage split.
const usageFrom = (resp: { providers: Array<Record<string, unknown>> }) => ({
  providers: resp.providers.map((p) => ({
    provider: p.provider,
    auth_type: p.auth_type,
    consumption_tokens: p.consumption_tokens ?? 0,
    consumption_messages: p.consumption_messages ?? 0,
    consumption_cost: p.consumption_cost ?? 0,
    last_used_at: p.last_used_at ?? null,
    sparkline_7d: p.sparkline_7d ?? [],
  })),
});

const agentsResponse = {
  agents: [
    {
      agent_name: 'demo-agent',
      display_name: 'Demo Agent',
      agent_category: 'personal',
      agent_platform: 'codex',
      message_count: 18,
      total_tokens: 1200,
      sparkline: [1, 2, 3],
    },
    {
      agent_name: 'worker-agent',
      display_name: 'Worker Agent',
      agent_category: 'personal',
      agent_platform: null,
      message_count: 8,
      total_tokens: 600,
      sparkline: [],
    },
  ],
};

const agentTimeseries = {
  agents: ['demo-agent', 'worker-agent'],
  timeseries: [{ hour: '2026-06-04 10:00:00', 'demo-agent': 1200, 'worker-agent': 600 }],
};

const providerTimeseries = {
  agents: ['openai', 'anthropic'],
  timeseries: [{ hour: '2026-06-04 10:00:00', openai: 1200, anthropic: 900 }],
};

const agentUsageTimeseries = {
  tokenUsage: agentTimeseries,
  messageUsage: agentTimeseries,
  costUsage: agentTimeseries,
};

const providerUsageTimeseries = {
  tokenUsage: providerTimeseries,
  messageUsage: providerTimeseries,
  costUsage: providerTimeseries,
};

const connectionDetail = {
  connection: {
    id: 'conn-openai',
    provider: 'openai',
    auth_type: 'api_key',
    label: 'Default',
    cached_model_count: 10,
    key_prefix: 'sk',
    connected_at: '2026-06-04T09:00:00Z',
    is_active: true,
    last_used_at: '2026-06-04T10:00:00Z',
  },
  agents: [
    {
      agent_name: 'demo-agent',
      agent_platform: 'codex',
      tokens_30d: 1200,
      cost_30d: 1.23,
      messages_30d: 18,
      pct_of_total: 100,
      last_used: '2026-06-04T10:00:00Z',
    },
  ],
  model_usage: [{ model: 'gpt-5', tokens: 1200, cost: 1.23, messages: 18, pct_of_total: 100 }],
  recent_messages: [
    {
      timestamp: '2026-06-04T10:00:00Z',
      model: 'gpt-5',
      description: 'Hi there',
      input_tokens: 700,
      output_tokens: 500,
    },
  ],
};

const connectionAnalytics = {
  summary: {
    messages: { value: 18, trend_pct: 5 },
    tokens: { value: 1200, trend_pct: 12 },
  },
  token_usage: overviewResponse.token_usage,
  message_usage: overviewResponse.message_usage,
};

// 12 requests on this connection: 3 failed, 2 recovered by fallback.
const connectionReliability = {
  success_rate: { value: 0.75, previous: 0.5 },
  fallback_saves: { value: 2, previous: 1 },
  total_requests: { value: 12, previous: 10 },
  errors_remaining: { value: 3, previous: 5 },
};

const connectionRequestStatus = {
  range: '7d',
  by: 'disposition',
  keys: ['ok', 'fallback', 'failed'],
  buckets: [{ bucket: '2026-06-04', counts: [7, 2, 3] }],
};

function makeMemoryStorage() {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear() {
      data.clear();
    },
    getItem(key: string) {
      return data.has(key) ? data.get(key)! : null;
    },
    key(index: number) {
      return Array.from(data.keys())[index] ?? null;
    },
    removeItem(key: string) {
      data.delete(key);
    },
    setItem(key: string, value: string) {
      data.set(key, String(value));
    },
  };
}

function ensureStorageLike(kind: 'localStorage' | 'sessionStorage') {
  const current = globalThis[kind] as Partial<Storage> | undefined;
  const ready =
    current &&
    typeof current.getItem === 'function' &&
    typeof current.setItem === 'function' &&
    typeof current.removeItem === 'function' &&
    typeof current.clear === 'function';
  if (ready) return current;
  const replacement = makeMemoryStorage();
  Object.defineProperty(globalThis, kind, { configurable: true, value: replacement });
  if (typeof window !== 'undefined') {
    Object.defineProperty(window, kind, { configurable: true, value: replacement });
  }
  return replacement;
}

beforeEach(() => {
  vi.clearAllMocks();
  ensureStorageLike('localStorage').clear();
  ensureStorageLike('sessionStorage').clear();
  localStorage.setItem('thinker_global_group', 'provider');
  routerState.navigate.mockReset();
  routerState.params = { connectionId: 'conn-openai' };

  apiMocks.getAgents.mockResolvedValue(agentsResponse);
  apiMocks.getCustomProviders.mockResolvedValue([
    { id: 'cp-1', name: 'Custom Provider' },
    { id: 'cp-2', name: 'Custom Sub' },
    { id: 'cp-3', name: 'Custom Local' },
  ]);
  apiMocks.getGlobalProviders.mockResolvedValue(providersResponse);
  apiMocks.getGlobalProviderUsage.mockResolvedValue(usageFrom(providersResponse));
  apiMocks.disconnectConnection.mockResolvedValue({ ok: true, notifications: [] });
  apiMocks.renameConnection.mockResolvedValue(undefined);
  apiMocks.refreshConnectionModels.mockResolvedValue({ ok: true });
  apiMocks.getProviderModels.mockResolvedValue({
    models: [
      {
        key: 'openai/gpt-5',
        id: 'gpt-5',
        display_name: 'GPT-5 test',
        provider: 'openai',
        provider_name: 'OpenAI',
        context_window: 400000,
        capability_reasoning: true,
        capability_code: true,
        capabilities: [],
        input_modalities: ['text'],
        output_modalities: ['text'],
        supported_endpoints: [],
        long_context_pricing: null,
        accounts: [
          {
            connection_id: 'conn-openai',
            label: 'Default',
            auth_type: 'api_key',
            kind: 'api_key',
            is_active: true,
            input_price_per_token: 0.000001,
            output_price_per_token: 0.000002,
            cache_read_price_per_token: null,
            cache_write_price_per_token: null,
            models_fetched_at: null,
          },
        ],
      },
    ],
  });
  apiMocks.fetchMutate.mockResolvedValue({});
  apiMocks.getOverview.mockResolvedValue(overviewResponse);
  apiMocks.getRecentRequests.mockResolvedValue({ items: overviewResponse.recent_activity });
  apiMocks.getModelUsage.mockResolvedValue({ cost_by_model: overviewResponse.cost_by_model });
  apiMocks.getOverviewAgentUsage.mockResolvedValue(agentUsageTimeseries);
  apiMocks.getOverviewProviderUsage.mockResolvedValue(providerUsageTimeseries);
  apiMocks.getConnectionDetail.mockResolvedValue(connectionDetail);
  apiMocks.getProviderAnalytics.mockResolvedValue(connectionAnalytics);
  apiMocks.getPerAgentTimeseries.mockResolvedValue(agentTimeseries);
  apiMocks.getPerAgentMessageTimeseries.mockResolvedValue(agentTimeseries);
  apiMocks.getPerAgentCostTimeseries.mockResolvedValue(agentTimeseries);
  // Request-world reliability; null/empty by default so the overview pages
  // render as before. ConnectionDetail tests opt in with connectionReliability.
  apiMocks.getReliabilityStats.mockResolvedValue(null);
  apiMocks.getRequestStatusTimeseries.mockResolvedValue({
    range: '7d',
    by: 'disposition',
    keys: [],
    buckets: [],
  });
});

afterEach(() => {
  cleanup();
});

describe('GlobalOverview (analytics)', () => {
  // Lazy so this file imports cleanly while GlobalOverview is still Solid.
  let GlobalOverview: ComponentType = () => null;
  beforeAll(async () => {
    GlobalOverview = (await import('../../src/pages/GlobalOverview'))
      .default as unknown as ComponentType;
  });

  it('renders the dashboard with harness and provider data', async () => {
    const { container } = renderPage(<GlobalOverview />, '/');

    await waitFor(() => expect(screen.getByTestId('provider-chart-card')).toBeDefined());
    expect(screen.getAllByText('Demo Agent').length).toBeGreaterThan(0);
    expect(screen.getAllByText('OpenAI').length).toBeGreaterThan(0);
    // The shared MessageTable renders a binary status: the ok row is "Success"
    // and the non-ok rows (retry + error) both render "Failed".
    expect(screen.getByRole('img', { name: 'Success' })).toBeDefined();
    expect(screen.getAllByRole('img', { name: /^Failed/ }).length).toBe(2);
    // custom provider name resolves asynchronously
    await waitFor(() => expect(screen.getAllByText('Custom Provider').length).toBeGreaterThan(0));
    // model usage + provider connection rows render
    expect(screen.getByText('GPT-5')).toBeDefined();
    // custom cost-by-model rows show the stripped model text (no `custom:`),
    // with a letter avatar from the provider name — or from the model when
    // the provider was deleted (NULL custom_provider_name).
    expect(screen.getByText('llama-local')).toBeDefined();
    expect(screen.getByText('zeta-model')).toBeDefined();
    expect(container.textContent).not.toContain('custom:cp-1/');
    expect(container.textContent).not.toContain('custom:cp-gone/');

    fireEvent.click(screen.getByText('Requests chart'));
    expect(screen.getByTestId('provider-chart-card').getAttribute('data-active-view')).toBe(
      'requests',
    );

    for (const scroller of container.querySelectorAll('.scroll-panel__body')) {
      Object.defineProperties(scroller, {
        scrollHeight: { value: 100, configurable: true },
        scrollTop: { value: 92, configurable: true },
        clientHeight: { value: 10, configurable: true },
      });
      fireEvent.scroll(scroller);
    }
  });

  it('navigates to harness and connection detail on row click', async () => {
    renderPage(<GlobalOverview />, '/');
    await waitFor(() => expect(screen.getByTestId('provider-chart-card')).toBeDefined());

    // provider connection row → connection detail
    const providerCell = screen
      .getAllByText('OpenAI')
      .map((el) => el.closest('tr'))
      .find((tr) => tr?.querySelector('td'));
    fireEvent.click(providerCell!);
    expect(routerState.navigate).toHaveBeenCalledWith('/providers/connections/conn-openai');

    // harness row → harness detail
    const harnessRow = screen
      .getAllByText('Worker Agent')
      .map((el) => el.closest('tr'))
      .find((tr) => tr);
    fireEvent.click(harnessRow!);
    expect(routerState.navigate).toHaveBeenCalledWith('/harnesses/worker-agent');
  });

  it('offers every dashboard range, long windows included, with no plan lock', async () => {
    localStorage.setItem('thinker_global_range', '365d');

    renderPage(<GlobalOverview />, '/');

    await waitFor(() => expect(screen.getByTestId('provider-chart-card')).toBeDefined());
    expect(apiMocks.getOverview).toHaveBeenCalledWith('365d', undefined, true);

    const rangeSelect = screen.getByRole('combobox') as HTMLSelectElement;
    const longOptions = Array.from(rangeSelect.options).filter((option) =>
      ['30d', '90d', '365d'].includes(option.value),
    );
    expect(longOptions.map((option) => option.disabled)).toEqual([false, false, false]);

    fireEvent.change(rangeSelect, { target: { value: '90d' } });
    expect(localStorage.getItem('thinker_global_range')).toBe('90d');
  });

  it('shows custom provider names instead of custom:<uuid> in provider series', async () => {
    localStorage.setItem('thinker_global_group', 'provider');
    const customSeries = {
      agents: ['openai', 'custom:cp-1'],
      timeseries: [{ hour: '2026-06-04 10:00:00', openai: 1200, 'custom:cp-1': 300 }],
    };
    apiMocks.getOverviewProviderUsage.mockResolvedValue({
      tokenUsage: customSeries,
      messageUsage: customSeries,
      costUsage: customSeries,
    });
    // A custom model with no display_name must render its stripped name, not
    // the raw custom:<uuid>/ slug.
    apiMocks.getModelUsage.mockResolvedValue({
      cost_by_model: [
        {
          model: 'custom:cp-1/qwen-2.5',
          display_name: null,
          tokens: 300,
          share_pct: 25,
          estimated_cost: 0.1,
          auth_type: 'api_key',
          provider: 'custom:cp-1',
        },
      ],
    });

    renderPage(<GlobalOverview />, '/');
    await waitFor(() => expect(screen.getByTestId('provider-chart-card')).toBeDefined());

    // Chart series lists the resolved name once customProviderData loads.
    await waitFor(() =>
      expect(screen.getByTestId('ts-agents').textContent).toContain('Custom Provider'),
    );
    expect(screen.getByTestId('ts-agents').textContent).not.toContain('custom:cp-1');

    // Model usage renders the stripped model name.
    expect(screen.getByText('qwen-2.5')).toBeDefined();
  });

  it('shows the empty state when there are no harnesses and no providers', async () => {
    apiMocks.getAgents.mockResolvedValue({ agents: [] });
    apiMocks.getGlobalProviders.mockResolvedValue({ providers: [] });

    renderPage(<GlobalOverview />, '/');
    await waitFor(() => expect(screen.getByText('No activity yet')).toBeDefined());
    expect(screen.getByText('Set up harness')).toBeDefined();

    // The Add Harness modal opens from the empty-state CTA.
    fireEvent.click(screen.getByText('Set up harness'));
    await waitFor(() => expect(screen.getByTestId('add-agent-modal')).toBeDefined());
    fireEvent.click(screen.getByText('Dismiss add agent'));
    await waitFor(() => expect(screen.queryByTestId('add-agent-modal')).toBeNull());
  });

  it('swallows storage errors when dismissing the onboarding modal', async () => {
    apiMocks.getAgents.mockResolvedValue({ agents: [] });
    apiMocks.getGlobalProviders.mockResolvedValue({ providers: [] });

    renderPage(<GlobalOverview />, '/');
    await waitFor(() => expect(screen.getByText('No activity yet')).toBeDefined());
    fireEvent.click(screen.getByText('Set up harness'));
    await waitFor(() => expect(screen.getByTestId('add-agent-modal')).toBeDefined());

    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('storage blocked');
    });
    fireEvent.click(screen.getByText('Dismiss add agent'));
    await waitFor(() => expect(screen.queryByTestId('add-agent-modal')).toBeNull());
    setItem.mockRestore();
  });

  it('shows the no-providers state when harnesses exist without providers', async () => {
    apiMocks.getGlobalProviders.mockResolvedValue({ providers: [] });

    renderPage(<GlobalOverview />, '/');
    await waitFor(() => expect(screen.getByText('No providers connected')).toBeDefined());
    expect(screen.getByText('Connect provider')).toBeDefined();
  });

  it('falls back to empty arrays when the providers and agents calls reject', async () => {
    apiMocks.getAgents.mockRejectedValue(new Error('agents down'));
    apiMocks.getGlobalProviders.mockRejectedValue(new Error('providers down'));

    renderPage(<GlobalOverview />, '/');
    // Both empty → onboarding empty state
    await waitFor(() => expect(screen.getByText('No activity yet')).toBeDefined());
  });

  it('renders config-only when the usage endpoint rejects (usage zeroed)', async () => {
    // Config resolves so the provider table paints; usage rejects → the page's
    // usage resource catch returns [] and the merged rows show 0 tokens.
    apiMocks.getGlobalProviderUsage.mockRejectedValue(new Error('usage down'));

    renderPage(<GlobalOverview />, '/');

    await waitFor(() => expect(screen.getAllByText(/0 tokens/).length).toBeGreaterThan(0));
  });
});

describe('ConnectionDetail (analytics)', () => {
  it('renders connection analytics, models, and harness breakdown', async () => {
    const { container } = renderPage(<ConnectionDetail />);

    await waitFor(() => expect(screen.getAllByText('Activity').length).toBeGreaterThan(0));
    // The chart card paints once the connection-scoped analytics resolve.
    await screen.findByTestId('provider-chart-card');
    expect(screen.getAllByText('Harnesses').length).toBeGreaterThan(0);
    expect(screen.getAllByText('gpt-5').length).toBeGreaterThan(0);
    // Recent messages table renders model and token data (description is no longer displayed).
    expect(screen.getByText('Recent Requests')).toBeDefined();
    // The range Select sits in the Period filter bar, as on the Overview.
    expect(screen.getAllByText('Period filter').length).toBeGreaterThan(0);
    // The account status moved to the topbar breadcrumb.
    expect(vi.mocked(setConnectionBreadcrumb).mock.lastCall?.[5]).toEqual({
      active: true,
      custom: false,
    });

    // Manage opens the settings window (not the ProviderSelectModal).
    fireEvent.click(screen.getByText('Manage'));
    expect(screen.getByText('Connection name')).toBeDefined();
    // Close the window via its Cancel button.
    fireEvent.click(screen.getByText('Cancel'));
    await waitFor(() => expect(screen.queryByText('Connection name')).toBeNull());

    // Requests, models and harnesses each render a scrollable data table.
    expect(container.querySelectorAll('.table-wrap table.data')).toHaveLength(3);
  });

  it('sets the topbar breadcrumb and clears it on unmount', async () => {
    const { unmount } = renderPage(<ConnectionDetail />);
    await waitFor(() =>
      expect(setConnectionBreadcrumb).toHaveBeenCalledWith(
        'OpenAI',
        '/providers/usage-based',
        expect.any(Function),
        'openai',
        'Default',
        { active: true, custom: false },
      ),
    );
    unmount();
    expect(setConnectionBreadcrumb).toHaveBeenLastCalledWith(null);
  });

  it('persists chart range and view selection', async () => {
    renderPage(<ConnectionDetail />);
    await waitFor(() => expect(screen.getAllByText('Activity').length).toBeGreaterThan(0));
    // The chart card paints once the connection-scoped analytics resolve.
    await screen.findByTestId('provider-chart-card');

    const rangeSelect = screen.getByRole('combobox') as HTMLSelectElement;
    fireEvent.change(rangeSelect, { target: { value: '365d' } });
    expect(sessionStorage.getItem('chart-range:conn-openai')).toBe('365d');

    fireEvent.click(screen.getByText('Requests chart'));
    expect(sessionStorage.getItem('chart-view:conn-openai')).toBe('requests');
  });

  it('defaults to the Requests tab and filters it by the selected KPI card', async () => {
    apiMocks.getReliabilityStats.mockResolvedValue(connectionReliability);
    apiMocks.getRequestStatusTimeseries.mockResolvedValue(connectionRequestStatus);

    renderPage(<ConnectionDetail />);
    const card = await screen.findByTestId('provider-chart-card');
    expect(card.getAttribute('data-active-view')).toBe('requests');

    // Requests tab: the connection's request status, as on the Overview.
    await waitFor(() =>
      expect(screen.getByTestId('status-keys').textContent).toBe('ok,fallback,failed'),
    );
    // A KPI card narrows the same series to its statuses.
    fireEvent.click(screen.getByText('Recovered requests').closest('.stat-tile')!);
    await waitFor(() => expect(screen.getByTestId('status-keys').textContent).toBe('fallback'));
    // No attempt-world grouping control any more.
    expect(screen.queryByText('By HTTP status')).toBeNull();

    expect(apiMocks.getRequestStatusTimeseries).toHaveBeenCalledWith(
      '7d',
      undefined,
      'conn-openai',
    );
  });

  it('applies the harness selection to the token series', async () => {
    const twoAgents = {
      agents: ['alpha', 'beta'],
      timeseries: [{ hour: '2026-06-04 10:00:00', alpha: 7, beta: 5 }],
    };
    apiMocks.getPerAgentTimeseries.mockResolvedValue(twoAgents);
    apiMocks.getPerAgentMessageTimeseries.mockResolvedValue(twoAgents);
    apiMocks.getPerAgentCostTimeseries.mockResolvedValue(twoAgents);

    renderPage(<ConnectionDetail />);
    await screen.findByTestId('provider-chart-card');
    fireEvent.click(screen.getByText('Tokens chart'));
    await waitFor(() => expect(screen.getByTestId('ts-agents').textContent).toBe('alpha,beta'));
    // The harness filter shows on the Tokens tab.
    expect(screen.getByTestId('series-filters').textContent).toContain('All harnesses (2)');

    fireEvent.click(screen.getAllByText('All harnesses (2)').at(-1)!);
    fireEvent.click(screen.getByText('beta'));
    await waitFor(() => expect(screen.getByTestId('ts-agents').textContent).toBe('alpha'));
    expect(screen.getByTestId('cost-agents').textContent).toBe('alpha');
  });

  it('lays out the header, period filter and stat grid with responsive classes', async () => {
    apiMocks.getReliabilityStats.mockResolvedValue(connectionReliability);
    const { container } = renderPage(<ConnectionDetail />);
    await waitFor(() => expect(screen.getAllByText('Activity').length).toBeGreaterThan(0));
    // No page header: the Manage action sits at the right end of the tab row.
    expect(container.querySelector('.page-head')).toBeNull();
    expect(container.querySelector('.tabs')?.textContent).toContain('Manage');
    // The Period filter bar wraps the range Select at phone width.
    const bar = container.querySelector('.overview-filter-bar');
    expect(bar?.className).toContain('flex-wrap');
    expect(bar?.textContent).toContain('Period filter');
    expect(bar?.querySelector('select')).not.toBeNull();
    // Five cards (with Cost on this BYOK connection) in the auto-fit tile grid,
    // no fixed inline column count.
    const stats = await waitFor(() => {
      const found = container.querySelector('.stat-tiles');
      expect(found).not.toBeNull();
      return found as HTMLElement;
    });
    await waitFor(() => expect(stats.querySelectorAll('.stat-tile')).toHaveLength(5));
    expect(stats.style.gridTemplateColumns).toBe('');
  });

  it('shows the reliability cards for this connection', async () => {
    apiMocks.getReliabilityStats.mockResolvedValue(connectionReliability);
    const { container } = renderPage(<ConnectionDetail />);
    const tileText = (label: string) =>
      [...container.querySelectorAll('.stat-tile')]
        .find((c) => c.querySelector('.stat-label')?.textContent?.startsWith(label))
        ?.querySelector('.stat-value')?.textContent;
    await waitFor(() => expect(container.querySelectorAll('.stat-tile')).toHaveLength(5));
    // 12 requests - 3 failed = 9 successful; 2 recovered by fallback.
    expect(tileText('Successful requests')).toBe('9');
    expect(tileText('Recovered requests')).toBe('2');
    expect(tileText('Recovered by Fallback')).toBeUndefined();
    expect(tileText('Failed requests')).toBe('3');
    expect(container.textContent).not.toMatch(/autofix/i);
    // Request world, scoped to this connection.
    expect(apiMocks.getReliabilityStats).toHaveBeenCalledWith('7d', undefined, 'conn-openai');
  });

  it('selects a KPI card as the chart filter instead of navigating', async () => {
    apiMocks.getReliabilityStats.mockResolvedValue(connectionReliability);
    const { container } = renderPage(<ConnectionDetail />);
    const card = await waitFor(() => {
      const found = [...container.querySelectorAll('.stat-tile')].find((c) =>
        c.querySelector('.stat-label')?.textContent?.startsWith('Failed requests'),
      );
      expect(found).toBeDefined();
      return found!;
    });
    fireEvent.click(card);
    expect(card.getAttribute('aria-pressed')).toBe('true');
    expect(routerState.navigate).not.toHaveBeenCalled();
  });

  it('opens the inline manage modal from the connection detail', async () => {
    renderPage(<ConnectionDetail />);
    await waitFor(() => expect(screen.getAllByText('Activity').length).toBeGreaterThan(0));

    fireEvent.click(screen.getByText('Manage'));
    // The settings window opens on its General tab, with the connection name.
    expect(screen.getByText('Connection name')).toBeDefined();
    expect(screen.getByRole('tab', { name: 'Streaming' })).toBeDefined();
    fireEvent.click(screen.getByText('Cancel'));
  });

  it('renders inactive custom connection with reactivation copy', async () => {
    routerState.params = { connectionId: 'conn-custom' };
    apiMocks.getConnectionDetail.mockResolvedValue({
      connection: {
        id: 'conn-custom',
        provider: 'custom:cp-1',
        auth_type: 'subscription',
        label: 'Custom',
        cached_model_count: 0,
        key_prefix: null,
        connected_at: '2026-06-04T09:00:00Z',
        is_active: false,
        last_used_at: null,
      },
      agents: [],
      model_usage: [],
      recent_messages: [],
    });
    apiMocks.getProviderAnalytics.mockResolvedValue({
      summary: {
        messages: { value: 0, trend_pct: 0 },
        tokens: { value: 0, trend_pct: 0 },
      },
      token_usage: [],
      message_usage: [],
    });
    apiMocks.getPerAgentTimeseries.mockResolvedValue({ agents: [], timeseries: [] });
    apiMocks.getPerAgentMessageTimeseries.mockResolvedValue({ agents: [], timeseries: [] });
    apiMocks.getPerAgentCostTimeseries.mockResolvedValue({ agents: [], timeseries: [] });

    renderPage(<ConnectionDetail />);

    await screen.findByText('No requests yet.');
    // Inactive + Custom now render as topbar breadcrumb badges.
    // The effect that sets them may run after the page paints.
    await waitFor(() =>
      expect(vi.mocked(setConnectionBreadcrumb).mock.lastCall?.[5]).toEqual({
        active: false,
        custom: true,
      }),
    );
    expect(screen.getByText('No requests yet.')).toBeDefined();
    expect(screen.getByText('No model usage data yet.')).toBeDefined();
    expect(screen.getByText('No harnesses have used this provider yet.')).toBeDefined();
    // Manage button is present even for inactive connections.
    expect(screen.getByText('Manage')).toBeDefined();
    // The back link lives in the top bar breadcrumb now, not in the page.
    expect(screen.queryByText(/← Subscriptions/)).toBeNull();
  });

  it('requires typing an inactive connection name before deleting usage history', async () => {
    routerState.params = { connectionId: 'conn-anthropic' };
    apiMocks.getConnectionDetail.mockResolvedValue({
      ...connectionDetail,
      connection: {
        ...connectionDetail.connection,
        id: 'conn-anthropic',
        provider: 'anthropic',
        auth_type: 'subscription',
        label: 'Default',
        key_prefix: null,
        cached_model_count: 0,
        is_active: false,
      },
    });

    renderPage(<ConnectionDetail />);
    await screen.findByText('Manage');
    expect(vi.mocked(setConnectionBreadcrumb).mock.lastCall?.[5]).toMatchObject({ active: false });

    fireEvent.click(screen.getByText('Manage'));
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));

    const dialog = screen.getByRole('alertdialog', { name: 'Delete usage history?' });
    expect(dialog).toBeDefined();
    expect(dialog.textContent).not.toContain('Connection');
    expect(dialog.textContent).not.toContain('Default');
    expect(dialog.textContent).not.toContain('Enter Default exactly.');
    expect(document.querySelector('.connection-delete-confirmation__target')).toBeNull();
    expect(document.querySelector('.connection-delete-confirmation__hint')).toBeNull();
    const deleteButton = screen.getByRole('button', {
      name: 'Delete connection',
    }) as HTMLButtonElement;
    expect(deleteButton.disabled).toBe(true);

    const confirmInput = screen.getByLabelText(
      'Type the connection name to confirm',
    ) as HTMLInputElement;
    fireEvent.input(confirmInput, { target: { value: 'Wrong' } });
    expect(deleteButton.disabled).toBe(true);
    expect(apiMocks.disconnectConnection).not.toHaveBeenCalled();

    fireEvent.input(confirmInput, { target: { value: 'Default' } });
    expect(deleteButton.disabled).toBe(false);
    fireEvent.click(deleteButton);

    await waitFor(() =>
      expect(apiMocks.disconnectConnection).toHaveBeenCalledWith(
        'anthropic',
        'subscription',
        'Default',
      ),
    );
    expect(routerState.navigate).toHaveBeenCalledWith('/providers/subscriptions');
  });

  it('shows a loading state until the connection detail resolves', async () => {
    let resolveDetail!: (value: unknown) => void;
    apiMocks.getConnectionDetail.mockReturnValue(
      new Promise((resolve) => {
        resolveDetail = resolve;
      }),
    );

    const { container } = renderPage(<ConnectionDetail />);
    // Loading state renders a skeleton placeholder (no "Loading..." text).
    expect(container.querySelector('.skel')).not.toBeNull();

    resolveDetail(connectionDetail);
    await waitFor(() => expect(screen.getAllByText('Activity').length).toBeGreaterThan(0));
  });

  it('shows a not-found state for a missing/deleted connection (P3)', async () => {
    // A resolved-but-null connection must render not-found, never spin on the
    // loading fallback forever.
    apiMocks.getConnectionDetail.mockResolvedValue({
      connection: null,
      agents: [],
      model_usage: [],
      recent_messages: [],
    });

    renderPage(<ConnectionDetail />);
    await waitFor(() => expect(screen.getByText('Connection not found')).toBeDefined());
    expect(screen.queryByText('Loading...')).toBeNull();
    expect(screen.getByText('Back to overview')).toBeDefined();
  });

  it('shows a retryable error state when the connection detail fetch fails', async () => {
    // A rejected fetch must render a retryable error state, not spin the loading
    // skeleton forever (calling detail() re-throws on error in Solid).
    apiMocks.getConnectionDetail.mockRejectedValueOnce(new Error('network down'));

    const { container } = renderPage(<ConnectionDetail />);
    await waitFor(() => expect(screen.getByText("Couldn't load this connection")).toBeDefined());
    expect(container.querySelector('.skel')).toBeNull();

    // Retry re-fetches; on success the connection renders.
    apiMocks.getConnectionDetail.mockResolvedValueOnce(connectionDetail);
    fireEvent.click(screen.getByText('Retry'));
    await waitFor(() => expect(screen.getAllByText('Activity').length).toBeGreaterThan(0));
  });

  it('scopes every chart query to the connection label (P2)', async () => {
    // The detail page must pass the connection's label to all chart/summary
    // queries so two connections sharing provider+auth_type but differing by
    // label don't show each other's usage.
    routerState.params = { connectionId: 'conn-work' };
    apiMocks.getConnectionDetail.mockResolvedValue({
      ...connectionDetail,
      connection: { ...connectionDetail.connection, id: 'conn-work', label: 'Work' },
    });

    renderPage(<ConnectionDetail />);
    await waitFor(() => expect(apiMocks.getProviderAnalytics).toHaveBeenCalled());

    // analytics summary/timeseries: getProviderAnalytics(authType, range, agent, provider, label, id)
    const analyticsCall = apiMocks.getProviderAnalytics.mock.calls.at(-1)!;
    expect(analyticsCall[4]).toBe('Work');
    expect(analyticsCall[5]).toBe('conn-work');
    // per-agent token/message/cost fetchers: (...args, range, label)
    expect(apiMocks.getPerAgentTimeseries.mock.calls.at(-1)![3]).toBe('Work');
    expect(apiMocks.getPerAgentMessageTimeseries.mock.calls.at(-1)![3]).toBe('Work');
    expect(apiMocks.getPerAgentCostTimeseries.mock.calls.at(-1)![3]).toBe('Work');
    expect(apiMocks.getPerAgentTimeseries.mock.calls.at(-1)![4]).toBe('conn-work');
    // Request-world cards and chart: (range, agent, connectionId).
    expect(apiMocks.getReliabilityStats).toHaveBeenLastCalledWith('7d', undefined, 'conn-work');
    expect(apiMocks.getRequestStatusTimeseries).toHaveBeenLastCalledWith(
      '7d',
      undefined,
      'conn-work',
    );
  });

  it('opens the inline manage modal for a custom provider connection', async () => {
    routerState.params = { connectionId: 'conn-custom' };
    apiMocks.getConnectionDetail.mockResolvedValue({
      ...connectionDetail,
      connection: {
        ...connectionDetail.connection,
        id: 'conn-custom',
        provider: 'custom:cp-1',
        label: 'Custom key',
      },
    });

    renderPage(<ConnectionDetail />);
    await screen.findByText('Manage');

    fireEvent.click(screen.getByText('Manage'));
    // Custom providers open the CustomProviderForm in edit mode
    await waitFor(() => expect(screen.getByText('Edit custom provider')).toBeDefined());
  });

  const setupCustomConnectionDetail = () => {
    routerState.params = { connectionId: 'conn-custom' };
    apiMocks.getConnectionDetail.mockResolvedValue({
      ...connectionDetail,
      connection: {
        ...connectionDetail.connection,
        id: 'conn-custom',
        provider: 'custom:cp-1',
        label: 'Custom key',
      },
    });
  };

  it('closes the custom provider edit modal and refetches on onCreated', async () => {
    setupCustomConnectionDetail();
    renderPage(<ConnectionDetail />);
    await screen.findByText('Manage');

    fireEvent.click(screen.getByText('Manage'));
    await waitFor(() => expect(screen.getByTestId('custom-provider-form')).toBeDefined());

    fireEvent.click(screen.getByText('form-created'));
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Edit custom provider' })).toBeNull(),
    );
    // Detail is refetched after onCreated.
    expect(apiMocks.getConnectionDetail.mock.calls.length).toBeGreaterThan(1);
  });

  it('closes the custom provider edit modal on onBack', async () => {
    setupCustomConnectionDetail();
    renderPage(<ConnectionDetail />);
    await screen.findByText('Manage');

    fireEvent.click(screen.getByText('Manage'));
    await waitFor(() => expect(screen.getByTestId('custom-provider-form')).toBeDefined());

    fireEvent.click(screen.getByText('form-back'));
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Edit custom provider' })).toBeNull(),
    );
  });

  it('closes the custom provider edit modal and navigates back on onDeleted', async () => {
    setupCustomConnectionDetail();
    renderPage(<ConnectionDetail />);
    await screen.findByText('Manage');

    fireEvent.click(screen.getByText('Manage'));
    await waitFor(() => expect(screen.getByTestId('custom-provider-form')).toBeDefined());

    fireEvent.click(screen.getByText('form-deleted'));
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Edit custom provider' })).toBeNull(),
    );
    // onDeleted navigates to backLink() (usage-based for api_key auth type).
    expect(routerState.navigate).toHaveBeenCalledWith('/providers/usage-based');
  });

  it('falls back to empty data when the custom provider lookup rejects', async () => {
    routerState.params = { connectionId: 'conn-custom' };
    apiMocks.getConnectionDetail.mockResolvedValue({
      ...connectionDetail,
      connection: {
        ...connectionDetail.connection,
        id: 'conn-custom',
        provider: 'custom:cp-1',
        label: 'Custom key',
      },
    });
    // Custom provider name lookup rejects → resolver returns null → provider id
    // is shown as the display name.
    apiMocks.getCustomProviders.mockRejectedValue(new Error('custom lookup failed'));

    renderPage(<ConnectionDetail />);
    await screen.findByText('Manage');
    // Lookup failed → the provider id stands in for the name in the breadcrumb.
    await waitFor(() =>
      expect(setConnectionBreadcrumb).toHaveBeenCalledWith(
        'custom:cp-1',
        '/providers/usage-based',
        expect.any(Function),
        'custom:cp-1',
        'Custom key',
        { active: true, custom: true },
      ),
    );
  });

  it('falls back to no providers when the harness list cannot load', async () => {
    apiMocks.getAgents.mockRejectedValue(new Error('agents down'));

    renderPage(<ConnectionDetail />);
    await waitFor(() => expect(screen.getAllByText('Activity').length).toBeGreaterThan(0));

    // Manage still opens the inline modal even when harness list fails.
    fireEvent.click(screen.getByText('Manage'));
    expect(screen.getByText('Connection name')).toBeDefined();
    fireEvent.click(screen.getByText('Cancel'));
  });

  it('swallows storage failures across chart and filter persistence', async () => {
    const getItem = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('storage blocked');
    });
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('storage blocked');
    });

    renderPage(<ConnectionDetail />);
    await waitFor(() => expect(screen.getAllByText('Activity').length).toBeGreaterThan(0));
    // The chart card paints once the connection-scoped analytics resolve.
    await screen.findByTestId('provider-chart-card');

    // range + view persistence both throw and are swallowed
    fireEvent.change(screen.getByRole('combobox'), { target: { value: '30d' } });
    fireEvent.click(screen.getByText('Requests chart'));

    // filter persistence (toggle / select all) all throw + swallow
    fireEvent.click(screen.getByText('All harnesses (2)'));
    const toggle = screen.getAllByText('demo-agent').find((el) => el.closest('.filter-select'));
    fireEvent.click(toggle!);
    fireEvent.click(screen.getByText('Select all'));

    getItem.mockRestore();
    setItem.mockRestore();
  });

  // Helper: open the manage modal and return the rename input.
  const openModelsTab = async () => {
    await waitFor(() => expect(screen.getAllByText('Activity').length).toBeGreaterThan(0));
    fireEvent.click(screen.getByRole('tab', { name: /Models/ }));
    await screen.findByText('GPT-5 test');
  };

  const openManageModal = async () => {
    await waitFor(() => expect(screen.getAllByText('Activity').length).toBeGreaterThan(0));
    fireEvent.click(screen.getByText('Manage'));
    return screen.getByDisplayValue('Default') as HTMLInputElement;
  };

  it('renames a connection and refetches on success', async () => {
    renderPage(<ConnectionDetail />);
    const input = await openManageModal();

    fireEvent.input(input, { target: { value: 'Renamed' } });
    fireEvent.click(screen.getByText('Save changes'));

    await waitFor(() =>
      expect(apiMocks.renameConnection).toHaveBeenCalledWith(
        'openai',
        'Default',
        'Renamed',
        'api_key',
      ),
    );
    expect(toastMock.success).toHaveBeenCalledWith('Changes saved');
    // Modal closes on success.
    await waitFor(() => expect(screen.queryByText('Connection name')).toBeNull());
    // Detail is refetched (initial load + refetch).
    expect(apiMocks.getConnectionDetail.mock.calls.length).toBeGreaterThan(1);
  });

  it('edits URLs on their own tab after General and restores a default with PATCH urls', async () => {
    apiMocks.getConnectionDetail.mockResolvedValue({
      ...connectionDetail,
      connection: {
        ...connectionDetail.connection,
        urls: [
          {
            id: 'inference',
            purpose: 'inference',
            kind: 'base',
            credential: 'access',
            default: 'https://api.openai.com/v1',
            value: 'https://proxy.test/v1',
          },
          {
            id: 'models',
            purpose: 'models',
            kind: 'url',
            credential: 'access',
            default: 'https://api.openai.com/v1/models',
            value: null,
          },
        ],
      },
    });
    renderPage(<ConnectionDetail />);
    await openManageModal();

    const tabs = screen.getAllByRole('tab').map((tab) => tab.textContent);
    expect(tabs.indexOf('URLs')).toBe(tabs.indexOf('General') + 1);
    fireEvent.click(screen.getByRole('tab', { name: 'URLs' }));
    expect((screen.getByLabelText('Inference') as HTMLInputElement).value).toBe(
      'https://proxy.test/v1',
    );
    expect((screen.getByLabelText('Model list') as HTMLInputElement).placeholder).toBe(
      'https://api.openai.com/v1/models',
    );
    fireEvent.click(screen.getByText('Restore default'));
    fireEvent.click(screen.getByText('Save changes'));

    await waitFor(() =>
      expect(apiMocks.fetchMutate).toHaveBeenCalledWith(
        '/providers/connections/conn-openai/urls',
        expect.objectContaining({
          method: 'PATCH',
          body: JSON.stringify({ overrides: { inference: null } }),
        }),
      ),
    );
    expect(toastMock.success).toHaveBeenCalledWith('Changes saved');
  });

  it('saves a rename without sending URLs', async () => {
    renderPage(<ConnectionDetail />);
    const input = await openManageModal();

    fireEvent.input(input, { target: { value: 'Renamed' } });
    fireEvent.click(screen.getByText('Save changes'));

    await waitFor(() => expect(apiMocks.renameConnection).toHaveBeenCalled());
    const paths = apiMocks.fetchMutate.mock.calls.map((call) => String(call[0]));
    expect(paths.some((path) => path.endsWith('/urls'))).toBe(false);
  });

  it('shows an inline error when renaming a connection fails', async () => {
    apiMocks.renameConnection.mockRejectedValueOnce(new Error('rename boom'));
    renderPage(<ConnectionDetail />);
    const input = await openManageModal();

    fireEvent.input(input, { target: { value: 'Renamed' } });
    fireEvent.click(screen.getByText('Save changes'));

    // The thrown message surfaces inline (line 938 renders renameError()).
    await waitFor(() => expect(screen.getByText('rename boom')).toBeDefined());
    expect(toastMock.success).not.toHaveBeenCalled();
    // Modal stays open so the user can retry.
    expect(screen.getByText('Connection name')).toBeDefined();
  });

  it('falls back to a generic message when the rename error has no message', async () => {
    apiMocks.renameConnection.mockRejectedValueOnce({});
    renderPage(<ConnectionDetail />);
    const input = await openManageModal();

    fireEvent.input(input, { target: { value: 'Renamed' } });
    fireEvent.click(screen.getByText('Save changes'));

    await waitFor(() => expect(screen.getByText('Failed to rename')).toBeDefined());
  });

  it('rejects an empty rename with a validation message', async () => {
    renderPage(<ConnectionDetail />);
    const input = await openManageModal();

    // Whitespace-only trims to empty → validation error, no API call.
    fireEvent.input(input, { target: { value: '   ' } });
    fireEvent.click(screen.getByText('Save changes'));

    await waitFor(() => expect(screen.getByText('Name cannot be empty')).toBeDefined());
    expect(apiMocks.renameConnection).not.toHaveBeenCalled();
  });

  it('keeps Save disabled and makes no API call while nothing changed', async () => {
    renderPage(<ConnectionDetail />);
    const input = await openManageModal();

    expect((screen.getByText('Save changes') as HTMLButtonElement).disabled).toBe(true);
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(screen.getByText('Connection name')).toBeDefined();
    expect(apiMocks.renameConnection).not.toHaveBeenCalled();
  });

  it('renames a connection when the workspace has no harness', async () => {
    apiMocks.getAgents.mockResolvedValue({ agents: [] });
    renderPage(<ConnectionDetail />);
    const input = await openManageModal();

    fireEvent.input(input, { target: { value: 'Renamed' } });
    fireEvent.click(screen.getByText('Save changes'));

    await waitFor(() =>
      expect(apiMocks.renameConnection).toHaveBeenCalledWith(
        'openai',
        'Default',
        'Renamed',
        'api_key',
      ),
    );
    expect(toastMock.success).toHaveBeenCalledWith('Changes saved');
  });

  it('disconnects a connection and navigates back on success', async () => {
    renderPage(<ConnectionDetail />);
    await openManageModal();

    fireEvent.click(screen.getByText('Disconnect'));

    await waitFor(() =>
      expect(apiMocks.disconnectConnection).toHaveBeenCalledWith('openai', 'api_key', 'Default'),
    );
    expect(toastMock.success).toHaveBeenCalledWith('Connection removed');
    // BYOK connection → back link is the usage-based providers page.
    expect(routerState.navigate).toHaveBeenCalledWith('/providers/usage-based');
  });

  it('disables the Disconnect and Cancel buttons and shows progress while in flight', async () => {
    let resolveDisconnect!: (value: unknown) => void;
    apiMocks.disconnectConnection.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveDisconnect = resolve;
      }),
    );
    renderPage(<ConnectionDetail />);
    await openManageModal();

    const disconnectBtn = screen.getByText('Disconnect') as HTMLButtonElement;
    fireEvent.click(disconnectBtn);

    const inFlightBtn = (await waitFor(() =>
      screen.getByText('Disconnecting...'),
    )) as HTMLButtonElement;
    expect(inFlightBtn.disabled).toBe(true);
    expect((screen.getByText('Cancel') as HTMLButtonElement).disabled).toBe(true);

    resolveDisconnect({ notifications: [] });
    await waitFor(() =>
      expect(routerState.navigate).toHaveBeenCalledWith('/providers/usage-based'),
    );
  });

  it('shows an error toast when disconnecting fails', async () => {
    apiMocks.disconnectConnection.mockRejectedValueOnce(new Error('disconnect boom'));
    renderPage(<ConnectionDetail />);
    await openManageModal();

    fireEvent.click(screen.getByText('Disconnect'));

    await waitFor(() => expect(toastMock.error).toHaveBeenCalledWith('disconnect boom'));
    expect(routerState.navigate).not.toHaveBeenCalled();
  });

  it('falls back to a generic message when the disconnect error has no message', async () => {
    apiMocks.disconnectConnection.mockRejectedValueOnce({});
    renderPage(<ConnectionDetail />);
    await openManageModal();

    fireEvent.click(screen.getByText('Disconnect'));

    await waitFor(() => expect(toastMock.error).toHaveBeenCalledWith('Failed to disconnect'));
  });

  it('disconnects a connection when the workspace has no harness', async () => {
    apiMocks.getAgents.mockResolvedValue({ agents: [] });
    renderPage(<ConnectionDetail />);
    await openManageModal();

    fireEvent.click(screen.getByText('Disconnect'));

    await waitFor(() =>
      expect(apiMocks.disconnectConnection).toHaveBeenCalledWith('openai', 'api_key', 'Default'),
    );
    expect(toastMock.success).toHaveBeenCalledWith('Connection removed');
    expect(routerState.navigate).toHaveBeenCalledWith('/providers/usage-based');
  });

  it('refreshes models and refetches on success', async () => {
    renderPage(<ConnectionDetail />);
    await openModelsTab();

    fireEvent.click(screen.getByText('Refresh models'));

    await waitFor(() => expect(apiMocks.refreshConnectionModels).toHaveBeenCalledWith());
    expect(toastMock.success).toHaveBeenCalledWith('Models refreshed');
    await waitFor(() => expect(apiMocks.getConnectionDetail.mock.calls.length).toBeGreaterThan(1));
  });

  it('shows an error toast when refreshing models fails', async () => {
    apiMocks.refreshConnectionModels.mockRejectedValueOnce(new Error('refresh boom'));
    renderPage(<ConnectionDetail />);
    await openModelsTab();

    fireEvent.click(screen.getByText('Refresh models'));

    await waitFor(() => expect(toastMock.error).toHaveBeenCalledWith('Failed to refresh models'));
  });

  it('refreshes models when the workspace has no harness', async () => {
    apiMocks.getAgents.mockResolvedValue({ agents: [] });
    renderPage(<ConnectionDetail />);
    await openModelsTab();

    fireEvent.click(screen.getByText('Refresh models'));

    await waitFor(() => expect(apiMocks.refreshConnectionModels).toHaveBeenCalled());
    expect(toastMock.success).toHaveBeenCalledWith('Models refreshed');
  });

  it('hides model refresh for a custom provider in the fallback modal', async () => {
    // No harness → the custom-provider form can't load, so the generic modal
    // shows. Discovery skips custom providers, so offering refresh would lie.
    apiMocks.getAgents.mockResolvedValue({ agents: [] });
    routerState.params = { connectionId: 'conn-custom' };
    apiMocks.getConnectionDetail.mockResolvedValue({
      ...connectionDetail,
      connection: { ...connectionDetail.connection, id: 'conn-custom', provider: 'custom:cp-1' },
    });
    renderPage(<ConnectionDetail />);
    await openManageModal();

    expect(screen.getByText('Connection name')).toBeDefined();
    expect(screen.queryByText('Refresh models')).toBeNull();
    expect(screen.getByText('Disconnect')).toBeDefined();
  });

  it('closes the manage window when Escape is pressed', async () => {
    renderPage(<ConnectionDetail />);
    await openManageModal();
    expect(screen.getByText('Connection name')).toBeDefined();
    // A floating window, not a modal: no backdrop over the page.
    expect(document.querySelector('.overlay')).toBeNull();

    fireEvent.keyDown(document, { key: 'Escape' });

    await waitFor(() => expect(screen.queryByText('Connection name')).toBeNull());
  });

  it('renders the subscription connection-info copy for an active subscription', async () => {
    routerState.params = { connectionId: 'conn-anthropic' };
    apiMocks.getConnectionDetail.mockResolvedValue({
      ...connectionDetail,
      connection: {
        ...connectionDetail.connection,
        id: 'conn-anthropic',
        provider: 'anthropic',
        auth_type: 'subscription',
        label: 'Claude',
        is_active: true,
      },
    });

    renderPage(<ConnectionDetail />);
    await screen.findByText('Manage');

    fireEvent.click(screen.getByText('Manage'));
    // Active subscription → "Connected via subscription" (line 963 truthy branch).
    await waitFor(() => expect(screen.getByText(/Connected via\s+subscription/)).toBeDefined());
  });

  it('renders a dash for a recent message with no model', async () => {
    apiMocks.getConnectionDetail.mockResolvedValue({
      ...connectionDetail,
      recent_messages: [
        { timestamp: '2026-06-04T10:00:00Z', model: null, input_tokens: 0, output_tokens: 0 },
      ],
    });

    const { container } = renderPage(<ConnectionDetail />);
    await waitFor(() => expect(screen.getAllByText('Activity').length).toBeGreaterThan(0));
    // The model cell falls back to an em dash when msg.model is falsy (line 708).
    const dashCell = Array.from(container.querySelectorAll('td')).find(
      (td) => td.textContent?.trim() === '—',
    );
    expect(dashCell).toBeDefined();
  });

  it('requires confirmation before deleting an inactive connection', async () => {
    routerState.params = { connectionId: 'conn-inactive' };
    apiMocks.getConnectionDetail.mockResolvedValue({
      ...connectionDetail,
      connection: {
        ...connectionDetail.connection,
        id: 'conn-inactive',
        is_active: false,
        label: 'Stale',
      },
    });

    renderPage(<ConnectionDetail />);
    await screen.findByText('Manage');

    fireEvent.click(screen.getByText('Manage'));
    expect(screen.getByText('Connection name')).toBeDefined();
    expect(screen.queryByText('Disconnect')).toBeNull();
    expect(screen.getByText('Delete')).toBeDefined();
    fireEvent.click(screen.getByText('Delete'));

    expect(screen.getByRole('alertdialog', { name: 'Delete usage history?' })).toBeDefined();
    expect(screen.getByLabelText('Type the connection name to confirm')).toBeDefined();
    fireEvent.click(screen.getByText('Cancel'));

    expect(screen.queryByRole('alertdialog', { name: 'Delete usage history?' })).toBeNull();
    expect(screen.getByText('Delete')).toBeDefined();
    fireEvent.click(screen.getByText('Cancel'));

    await waitFor(() => expect(screen.queryByText('Connection name')).toBeNull());
    expect(apiMocks.disconnectConnection).not.toHaveBeenCalled();
  });

  it('deletes an inactive subscription connection and navigates back on success', async () => {
    routerState.params = { connectionId: 'conn-inactive-subscription' };
    apiMocks.getConnectionDetail.mockResolvedValue({
      ...connectionDetail,
      connection: {
        ...connectionDetail.connection,
        id: 'conn-inactive-subscription',
        provider: 'anthropic',
        auth_type: 'subscription',
        is_active: false,
        label: 'Old Claude',
      },
    });

    renderPage(<ConnectionDetail />);
    await screen.findByText('Manage');

    fireEvent.click(screen.getByText('Manage'));
    fireEvent.click(screen.getByText('Delete'));
    const deleteButton = screen.getByRole('button', {
      name: 'Delete connection',
    }) as HTMLButtonElement;
    expect(deleteButton.disabled).toBe(true);
    fireEvent.input(screen.getByLabelText('Type the connection name to confirm'), {
      target: { value: 'Old Claude' },
    });
    expect(deleteButton.disabled).toBe(false);
    fireEvent.click(deleteButton);

    await waitFor(() =>
      expect(apiMocks.disconnectConnection).toHaveBeenCalledWith(
        'anthropic',
        'subscription',
        'Old Claude',
      ),
    );
    expect(routerState.navigate).toHaveBeenCalledWith('/providers/subscriptions');
  });
});
