import ConnectionUrlsTab, {
  type UrlDraft,
  urlDraftErrors,
  urlDraftFrom,
  urlOverrideChanges,
} from '../../components/ConnectionUrlsTab.js';
import { setConnectionUrls, type ConnectionUrl } from '../../services/api/provider-urls.js';
import { getPlaygroundAgent } from '../../services/api/playground.js';
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import {
  getConnectionDetail,
  getProviderAnalytics,
  getPerAgentTimeseries,
  getPerAgentMessageTimeseries,
  getPerAgentCostTimeseries,
  getReliabilityStats,
  getRequestStatusTimeseries,
  attemptSuccessRate,
} from '../../services/api/analytics.js';
import ReliabilityKpiCards, {
  applyKpiFilter,
  kpiChartTab,
  kpiChartTitle,
  kpiDetailsHref,
  type KpiView,
} from '../../components/ReliabilityKpiCards.js';
import { platformIcon, type AuthType } from 'thinker-shared';
import { PROVIDERS } from '../../services/providers.js';
import { providerIcon } from '../../components/ProviderIcon.jsx';
import FilterSelect from '../../components/FilterSelect.jsx';
import { formatNumber, formatCost, formatTimeAgo } from '../../services/formatters.js';
import {
  getAgents,
  getCustomProviders as fetchCustomProviders,
  getGlobalProviders,
} from '../../services/api.js';
import {
  renameConnection,
  disconnectConnection,
  setConnectionStreamWarmup,
  setConnectionStreamIdle,
  setConnectionUpstreamRetry,
  type UpstreamRetryMode,
  setConnectionStreamLoopGuard,
  connectProvider,
  getProviders as getAgentProviders,
  startConnectionReauth,
  cancelConnectionReauth,
  setConnectionAdminKey,
  revealConnectionAdminKey,
} from '../../services/api/routing.js';
import { validateApiKey, validateSubscriptionKey } from '../../services/provider-utils.js';
import ProviderSelectModal from '../../components/ProviderSelectModal.jsx';
import UnifiedChartCard, { type ChartTab } from '../../components/UnifiedChartCard.jsx';
import InfoTooltip from '../../components/InfoTooltip.jsx';
import { upstreamRetryModeLabel } from '../../components/InstanceSettingsPanels.js';
import { AGENT_COLORS } from '../../components/MultiAgentTokenChart.jsx';
import Select from '../../components/Select.jsx';
import { setConnectionBreadcrumb } from '../../services/connection-breadcrumb-store.js';
import { toast } from '../../services/toast-store.js';
import { t, tMaybe } from '../../i18n/index.js';
import {
  MAX_STREAM_WARMUP_SECONDS,
  MIN_STREAM_WARMUP_SECONDS,
  MAX_STREAM_IDLE_SECONDS,
  MIN_STREAM_IDLE_SECONDS,
  parseWarmupSeconds,
  parseIdleSeconds,
  warmupMsToSecondsInput,
  idleMsToSecondsInput,
  streamWarmupError,
  streamIdleError,
} from '../../services/stream-warmup.js';
import ConnectionQuotaPanel from '../../components/ConnectionQuotaPanel.js';
import { roleCan } from '../../services/session-store.js';
import { getModelDisplayName } from '../../services/model-display.js';
import CustomProviderForm from '../../components/CustomProviderForm.jsx';
import LocalServerForm from '../../components/LocalServerForm.jsx';
import ConnectionKeyField from '../../components/ConnectionKeyField.jsx';
import { useResource } from '../../lib/use-resource.js';
import { formatRate as formatPercent } from '../../services/overview-format.js';
import { Button, ButtonLink, EmptyState, Panel, Skel, Switch, Tabs } from '../../components/ui.js';
import { ThemedIcon } from '../../components/setup-ui.js';
import OutboundProxyPanel from '../../components/proxy/OutboundProxyPanel.js';
import ConnectionModels from './ConnectionModels.js';
import TabbedWindow, {
  type FormLayoutParts,
  type WindowSection,
} from '../../components/TabbedWindow.js';

const AUTH_TYPE_KIND: Record<string, string> = {
  subscription: 'subscriptions',
  api_key: 'byok',
  local: 'local',
};

const BACK_LINKS: Record<string, string> = {
  subscription: '/providers/subscriptions',
  api_key: '/providers/usage-based',
  local: '/providers/local',
};

interface AgentRow {
  agent_name: string;
  agent_platform: string | null;
  tokens_30d: number;
  cost_30d: number;
  messages_30d: number;
  attempts_30d?: number;
  succeeded_30d?: number;
  pct_of_total: number;
  last_used: string | null;
}

interface ModelRow {
  model: string;
  tokens: number;
  cost: number;
  messages: number;
  pct_of_total: number;
}

interface ConnectionInfo {
  id: string;
  provider: string;
  auth_type: string;
  label: string;
  cached_model_count: number;
  key_prefix: string | null;
  key_masked?: string | null;
  /** OpenAI API: an optional admin key reads the month's spend and limit. */
  supports_admin_key?: boolean;
  admin_key_masked?: string | null;
  connected_at: string;
  /** Set when the provider signed this subscription out (#757). */
  reconnect_required_at?: string | null;
  reconnect_reason?: string | null;
  is_active: boolean;
  stream_warmup_ms?: number | null;
  stream_idle_timeout_ms?: number | null;
  upstream_retry_mode?: UpstreamRetryMode | null;
  /** Degenerate stream (loop) guard (#766). */
  stream_loop_guard?: boolean;
  base_url?: string | null;
  default_base_url?: string | null;
  supports_base_url?: boolean;
  /** Every URL slot of the account with its override (null = default). */
  urls?: ConnectionUrl[];
  last_used_at: string | null;
}

interface RecentMessage {
  id?: string;
  timestamp?: string;
  model?: string;
  provider?: string;
  input_tokens?: number;
  output_tokens?: number;
}

interface DetailResponse {
  connection: ConnectionInfo | null;
  agents: AgentRow[];
  model_usage: ModelRow[];
  recent_messages: RecentMessage[];
}

function errorMessage(e: unknown, fallback: string): string {
  if (e && typeof e === 'object' && 'message' in e && typeof e.message === 'string' && e.message) {
    return e.message;
  }
  return fallback;
}

interface AnalyticsResponse {
  summary: {
    messages: { value: number; trend_pct: number };
    tokens: { value: number; trend_pct: number };
  };
  token_usage: Array<{ hour?: string; date?: string; input_tokens: number; output_tokens: number }>;
  message_usage: Array<{ hour?: string; date?: string; count: number }>;
  attempts: { total: number; successful: number; success_rate: number };
}

type Series = { agents: string[]; timeseries: Array<Record<string, number | string>> };

const CD_RANGES = ['24h', '7d', '30d', '90d', '365d'] as const;
const cdRangeOptions = () =>
  CD_RANGES.map((value) => ({ label: t(`providers.detail.range.${value}`), value }));

const readStorage = (key: string): string | null => {
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
};
const writeStorage = (key: string, value: string) => {
  try {
    sessionStorage.setItem(key, value);
  } catch {
    /* ignore */
  }
};

const backLinkFor = (authType: string | undefined) =>
  BACK_LINKS[authType ?? 'subscription'] ?? '/providers/subscriptions';
const backLabelFor = (authType: string | undefined) => {
  const kind = AUTH_TYPE_KIND[authType ?? 'subscription'];
  return (kind && tMaybe(`providers.kind.${kind}`)) ?? t('providers.kind.providers');
};

const formatRate = (rate: number | null) => (rate == null ? '—' : formatPercent(rate));

/** Thin share bar + percentage used by the models and harnesses tables. */
function ShareBar({ pct }: { pct: number }) {
  return (
    <div className="flex items-center gap-2">
      <div className="h-1.5 w-15 overflow-hidden rounded-full bg-s3">
        <div className="h-full rounded-full bg-ok" style={{ width: `${pct}%` }} />
      </div>
      <span className="text-xs text-muted">{pct}%</span>
    </div>
  );
}

const ConnectionDetail = () => {
  const { connectionId = '' } = useParams<{ connectionId: string }>();
  const navigate = useNavigate();
  const detail = useResource(
    () => getConnectionDetail(connectionId) as Promise<DetailResponse>,
    [connectionId],
  );

  const conn = detail.error ? null : (detail.data?.connection ?? null);
  const provDef = PROVIDERS.find((p) => p.id === conn?.provider);
  const isCustomProvider = conn?.provider?.startsWith('custom:') ?? false;
  const authType = conn?.auth_type;
  const provider = conn?.provider;
  const label = conn?.label;

  // The account's URL slots: on the detail when the backend sends them,
  // otherwise from the provider list (`GET /providers`).
  const urlSlots = useResource(
    async (): Promise<ConnectionUrl[]> => {
      if (!conn) return [];
      if (conn.urls) return conn.urls;
      const { providers } = await getGlobalProviders();
      for (const p of providers) {
        const found = p.connections.find((x) => x.id === conn.id);
        if (found) return found.urls ?? [];
      }
      return [];
    },
    [conn?.id, conn?.urls],
    { enabled: !!conn && !isCustomProvider },
  );
  const connUrls = conn?.urls ?? urlSlots.data ?? [];

  // Only the custom-provider edit form still goes through agent-scoped routes.
  const agents = useResource(async () => {
    try {
      const res = (await getAgents()) as
        | { agents?: Array<{ agent_name: string }> }
        | Array<{ agent_name: string }>
        | null
        | undefined;
      return Array.isArray(res) ? res : (res?.agents ?? []);
    } catch {
      return [] as Array<{ agent_name: string }>;
    }
  }, []);
  // The agent name only addresses the routing endpoints. With no harness yet,
  // the reserved Playground agent stands in (as on the connections page), so
  // the Credential tab (key replacement, admin key) works before the first harness.
  const noHarness = agents.data !== undefined && agents.data.length === 0;
  const playgroundAgent = useResource(
    async () => {
      try {
        return (await getPlaygroundAgent()).name;
      } catch {
        return '';
      }
    },
    [],
    { enabled: noHarness },
  );
  const firstAgentName = (agents.data ?? [])[0]?.agent_name ?? playgroundAgent.data ?? '';

  // Fetch custom provider name for custom: providers
  const customProvider = useResource(
    async () => {
      try {
        const list = await fetchCustomProviders(firstAgentName);
        const providerId = (provider ?? '').replace('custom:', '');
        return list?.find((cp) => cp.id === providerId) ?? null;
      } catch {
        return null;
      }
    },
    [provider, firstAgentName],
    { enabled: isCustomProvider && !!firstAgentName },
  );
  const customProviderData = isCustomProvider ? (customProvider.data ?? null) : null;

  const providerDisplayName = provDef
    ? ((conn?.auth_type === 'subscription' ? provDef.subscriptionName : undefined) ?? provDef.name)
    : customProviderData
      ? (customProviderData.name as string)
      : (provider ?? '');

  const backLink = backLinkFor(authType);
  const localType: string | null = customProviderData?.local_type ?? null;

  const connProvider = conn?.provider;
  const connLabel = conn?.label;
  const connAuthType = conn?.auth_type;
  const connIsActive = conn?.is_active;

  // Set breadcrumb for the topbar; cleared when the page unmounts.
  useEffect(() => {
    if (
      connProvider !== undefined &&
      connLabel !== undefined &&
      connAuthType !== undefined &&
      connIsActive !== undefined
    ) {
      setConnectionBreadcrumb(
        providerDisplayName,
        backLinkFor(connAuthType),
        () => backLabelFor(connAuthType),
        // A local server added as a custom provider shows its runtime's icon.
        localType ?? connProvider,
        connLabel,
        { active: connIsActive, custom: isCustomProvider },
      );
    }
  }, [
    connProvider,
    connLabel,
    connAuthType,
    connIsActive,
    isCustomProvider,
    providerDisplayName,
    localType,
  ]);
  useEffect(() => () => setConnectionBreadcrumb(null), []);

  // Chart state (persisted in sessionStorage)
  const [chartRange, setChartRangeRaw] = useState<string>(() => {
    const v = readStorage(`chart-range:${connectionId}`);
    // Restore any persisted range, including longer windows, so saved
    // selections survive reload instead of silently resetting to the 7d default.
    return v && (CD_RANGES as readonly string[]).includes(v) ? v : '7d';
  });
  const setChartRange = (v: string) => {
    setChartRangeRaw(v);
    writeStorage(`chart-range:${connectionId}`, v);
  };
  // The selected KPI card drives the chart (tab + status filter).
  const [kpiView, setKpiViewRaw] = useState<KpiView>(() => {
    const v = readStorage(`chart-view:${connectionId}`);
    return v === 'tokens' || v === 'cost' || v === 'recovered' || v === 'failed' ? v : 'requests';
  });
  const setKpiView = (v: KpiView) => {
    setKpiViewRaw(v);
    writeStorage(`chart-view:${connectionId}`, v);
  };
  const chartView: ChartTab = kpiChartTab(kpiView);

  // Every chart/summary query is scoped to this exact connection
  // (provider+auth_type+label, plus the tenant_providers id), so two
  // connections that share provider+auth_type don't show each other's usage.
  const scope = [chartRange, authType, provider, label, connectionId];
  const enabled = { enabled: !!conn };
  const a = authType ?? '';
  const p = provider ?? '';

  const analytics = useResource(
    () =>
      getProviderAnalytics(
        a,
        chartRange,
        undefined,
        p,
        label,
        connectionId,
      ) as Promise<AnalyticsResponse>,
    scope,
    enabled,
  );
  const agentTimeseries = useResource(
    () => getPerAgentTimeseries(a, p, chartRange, label, connectionId),
    scope,
    enabled,
  );
  const agentMessageTimeseries = useResource(
    () => getPerAgentMessageTimeseries(a, p, chartRange, label, connectionId),
    scope,
    enabled,
  );
  // Request world, as on the Overview: a request belongs to the connection of
  // its concluding attempt (a rescue by another connection counts there).
  const reliability = useResource(
    () => getReliabilityStats(chartRange, undefined, connectionId),
    scope,
    enabled,
  );
  const statusTs = useResource(
    () => getRequestStatusTimeseries(chartRange, undefined, connectionId),
    scope,
    enabled,
  );
  const filteredStatusTs = useMemo(
    () => applyKpiFilter(statusTs.data, kpiView),
    [statusTs.data, kpiView],
  );

  const isByok = authType === 'api_key';
  const agentCostTimeseries = useResource(
    () => getPerAgentCostTimeseries(a, p, chartRange, label, connectionId),
    scope,
    { enabled: !!conn && isByok },
  );

  // Harness tag selection for chart filtering (persisted in sessionStorage).
  // `null` means "no persisted preference" (→ default to all selected); a Set
  // — even an empty one — means an explicit user choice, so a genuine
  // "Unselect all" survives and isn't coerced back to "all selected".
  const storageKey = `agent-filter:${connectionId}`;
  const [selectedAgents, setSelectedAgents] = useState<Set<string> | null>(() => {
    try {
      const saved = readStorage(storageKey);
      if (saved !== null) return new Set(JSON.parse(saved) as string[]);
    } catch {
      /* ignore */
    }
    return null;
  });
  const persistSelection = (next: Set<string>) => {
    setSelectedAgents(next);
    writeStorage(storageKey, JSON.stringify([...next]));
  };

  // Merge agent lists from every per-harness series.
  const allAgents = [
    ...new Set([
      ...(agentTimeseries.data?.agents ?? []),
      ...(agentMessageTimeseries.data?.agents ?? []),
      ...(agentCostTimeseries.data?.agents ?? []),
    ]),
  ].sort();

  const agentColorMap: Record<string, string> = {};
  allAgents.forEach((agent, i) => {
    agentColorMap[agent] = AGENT_COLORS[i % AGENT_COLORS.length]!;
  });

  // No persisted preference (null) → default to all selected. An explicit
  // (possibly empty) Set is honored as-is so "Unselect all" sticks.
  const effectiveSelected = selectedAgents ?? new Set(allAgents);

  const toggleAgent = (agent: string) => {
    const next = new Set(effectiveSelected);
    if (next.has(agent)) next.delete(agent);
    else next.add(agent);
    persistSelection(next);
  };

  // Filter a series bundle down to the selected agents. An explicit empty
  // selection (genuine "Unselect all") yields empty agents/series, so the chart
  // renders its empty state instead of silently showing everything.
  const filterSeries = (raw: Series | null | undefined): Series | undefined => {
    if (!raw) return undefined;
    const agentsKept = raw.agents.filter((x) => effectiveSelected.has(x));
    const timeseries = raw.timeseries.map((row) => {
      const filtered: Record<string, number | string> = {};
      for (const [k, v] of Object.entries(row)) {
        if (k === 'hour' || k === 'date' || effectiveSelected.has(k)) filtered[k] = v;
      }
      return filtered;
    });
    return { agents: agentsKept, timeseries };
  };

  const harnessFilter = (
    <FilterSelect
      noun={t('providers.detail.harnessesNoun')}
      items={allAgents}
      selected={effectiveSelected}
      colorMap={agentColorMap}
      onToggle={toggleAgent}
      onSelectAll={() => persistSelection(new Set(allAgents))}
      onUnselectAll={() => persistSelection(new Set<string>())}
    />
  );

  // Activity (usage) or the account's model list.
  const [tab, setTab] = useState<'activity' | 'models'>('activity');
  // Bumped when the Manage window saves, so the Models tab refetches.
  const [modelsVersion, setModelsVersion] = useState(0);
  /** After Manage saves: refresh the page, the provider's form data and its models. */
  const reloadAfterSave = () => {
    void detail.reload();
    if (isCustomProvider) void customProvider.reload();
    setModelsVersion((v) => v + 1);
  };

  // Manage window state
  const [showManageModal, setShowManageModal] = useState(false);
  const [manageTab, setManageTab] = useState('general');
  const [savingAll, setSavingAll] = useState(false);
  const [renameValue, setRenameValue] = useState('');
  const [renameError, setRenameError] = useState('');
  const [warmupValue, setWarmupValue] = useState('');
  const [warmupError, setWarmupError] = useState('');
  const [idleValue, setIdleValue] = useState('');
  const [idleError, setIdleError] = useState('');
  const [retryMode, setRetryMode] = useState<UpstreamRetryMode | ''>('');
  const [loopGuard, setLoopGuard] = useState(false);
  const [loopGuardError, setLoopGuardError] = useState('');
  const [urlDraft, setUrlDraft] = useState<UrlDraft>({});
  const [urlsError, setUrlsError] = useState('');
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleteConfirmName, setDeleteConfirmName] = useState('');
  const [deletingConnection, setDeletingConnection] = useState(false);

  const openManageModal = () => {
    if (conn) setRenameValue(conn.label);
    setUrlDraft(urlDraftFrom(connUrls));
    setUrlsError('');
    setRenameError('');
    setWarmupValue(warmupMsToSecondsInput(conn?.stream_warmup_ms));
    setWarmupError('');
    setIdleValue(idleMsToSecondsInput(conn?.stream_idle_timeout_ms));
    setIdleError('');
    setRetryMode(conn?.upstream_retry_mode ?? '');
    setLoopGuard(conn?.stream_loop_guard === true);
    setLoopGuardError('');
    setShowDeleteConfirm(false);
    setDeleteConfirmName('');
    setManageTab('general');
    setShowManageModal(true);
  };

  const closeManageModal = () => {
    setShowManageModal(false);
    setShowDeleteConfirm(false);
    setDeleteConfirmName('');
  };

  const deleteConfirmMatches = !!conn && deleteConfirmName === conn.label;

  const labelChanged = !!conn && renameValue.trim() !== conn.label;
  const urlsLocked = !!conn && !roleCan.editAccountUrls(conn.auth_type);
  const urlChanges = urlsLocked ? {} : urlOverrideChanges(connUrls, urlDraft);
  const urlsChanged = Object.keys(urlChanges).length > 0;
  const warmupUnchanged = parseWarmupSeconds(warmupValue) === (conn?.stream_warmup_ms ?? null);
  const idleUnchanged = parseIdleSeconds(idleValue) === (conn?.stream_idle_timeout_ms ?? null);
  const retryUnchanged = (retryMode || null) === (conn?.upstream_retry_mode ?? null);
  const loopGuardUnchanged = loopGuard === (conn?.stream_loop_guard === true);
  const manageDirty =
    labelChanged ||
    urlsChanged ||
    !warmupUnchanged ||
    !idleUnchanged ||
    !retryUnchanged ||
    !loopGuardUnchanged;

  /** Points the window at the tab holding the field a save failed on. */
  const failOn = (tab: string, set: (m: string) => void, fallback: string) => (e: unknown) => {
    set(errorMessage(e, fallback));
    setManageTab(tab);
    throw e;
  };

  /** Saves the changed fields of the Streaming tab; throws with the error shown there. */
  /** Shows the first invalid Streaming field; nothing is saved. */
  const streamingValid = () => {
    if (parseWarmupSeconds(warmupValue) === undefined) {
      setWarmupError(streamWarmupError());
    } else if (parseIdleSeconds(idleValue) === undefined) {
      setIdleError(streamIdleError());
    } else return true;
    setManageTab('streaming');
    return false;
  };
  const saveStreaming = async (id: string) => {
    const warmupMs = parseWarmupSeconds(warmupValue);
    if (warmupMs === undefined) {
      return failOn('streaming', setWarmupError, '')(new Error(streamWarmupError()));
    }
    const idleMs = parseIdleSeconds(idleValue);
    if (idleMs === undefined) {
      return failOn('streaming', setIdleError, '')(new Error(streamIdleError()));
    }
    const failed = t('providers.detail.saveFailed');
    if (!warmupUnchanged) {
      await setConnectionStreamWarmup(id, warmupMs).catch(
        failOn('streaming', setWarmupError, failed),
      );
    }
    if (!idleUnchanged) {
      await setConnectionStreamIdle(id, idleMs).catch(failOn('streaming', setIdleError, failed));
    }
    if (!retryUnchanged) {
      await setConnectionUpstreamRetry(id, retryMode || null).catch(
        failOn('streaming', setIdleError, failed),
      );
    }
    if (!loopGuardUnchanged) {
      await setConnectionStreamLoopGuard(id, loopGuard).catch(
        failOn('streaming', setLoopGuardError, failed),
      );
    }
  };

  /**
   * Applies every changed setting of the window. Settings keyed by the
   * connection id go first; the rename (keyed by the old label) goes last.
   * A failure points the window at the tab holding the field.
   */
  const handleSaveAll = async () => {
    if (!conn) return;
    const label = renameValue.trim();
    if (!label) {
      setRenameError(t('providers.nameEmpty'));
      setManageTab('general');
      return;
    }
    if (parseWarmupSeconds(warmupValue) === undefined) {
      setWarmupError(streamWarmupError());
      setManageTab('streaming');
      return;
    }
    if (parseIdleSeconds(idleValue) === undefined) {
      setIdleError(streamIdleError());
      setManageTab('streaming');
      return;
    }
    if (urlsChanged && Object.keys(urlDraftErrors(connUrls, urlDraft)).length) {
      setManageTab('urls');
      return;
    }
    setSavingAll(true);
    try {
      if (urlsChanged) {
        await setConnectionUrls(conn.id, urlChanges).catch(
          failOn('urls', setUrlsError, t('providerSetup.urls.saveFailed')),
        );
      }
      await saveStreaming(conn.id);
      if (labelChanged) {
        await renameConnection(conn.provider, conn.label, label, conn.auth_type as AuthType).catch(
          failOn('general', setRenameError, t('providers.renameFailed')),
        );
      }
      toast.success(t('providers.detail.changesSaved'));
      closeManageModal();
      void detail.reload();
      if (urlsChanged) void urlSlots.reload();
    } catch {
      // The field error is shown on its tab.
      void detail.reload();
    } finally {
      setSavingAll(false);
    }
  };

  // Credential replacement keeps the connection row (same id), so harness
  // access, routes and history are untouched. API keys and pasted tokens are
  // rewritten under this connection's label; OAuth subscriptions arm a
  // re-authentication and reopen the provider's sign-in flow.
  const subscriptionMode =
    provDef?.subscriptionAuthMode ?? (provDef?.subscriptionKeyPlaceholder ? 'token' : undefined);
  const credentialMode: 'key' | 'reauth' | null =
    !provDef || provDef.noKeyRequired || authType === 'local'
      ? null
      : authType === 'api_key'
        ? 'key'
        : provDef.deviceLogin ||
            subscriptionMode === 'popup_oauth' ||
            subscriptionMode === 'popup_paste' ||
            subscriptionMode === 'device_code'
          ? 'reauth'
          : subscriptionMode === 'token'
            ? 'key'
            : null;
  const [newKey, setNewKey] = useState('');
  const [replacingKey, setReplacingKey] = useState(false);
  const [newKeyError, setNewKeyError] = useState('');
  const [reauthOpen, setReauthOpen] = useState(false);
  const reauthProviders = useResource(
    () => getAgentProviders(firstAgentName),
    [firstAgentName, reauthOpen],
    { enabled: reauthOpen && !!firstAgentName },
  );

  const handleReplaceKey = async () => {
    if (!conn || !provDef || !firstAgentName) return;
    const check =
      conn.auth_type === 'subscription'
        ? validateSubscriptionKey(provDef, newKey)
        : validateApiKey(provDef, newKey);
    if (!check.valid) {
      setNewKeyError(check.error ?? '');
      return;
    }
    setReplacingKey(true);
    setNewKeyError('');
    try {
      await connectProvider(firstAgentName, {
        provider: conn.provider,
        apiKey: newKey.replace(/\s/g, ''),
        authType: conn.auth_type as AuthType,
        label: conn.label,
      });
      toast.success(t('providers.detail.keyReplaced'));
      setNewKey('');
      void detail.reload();
    } catch (e: unknown) {
      setNewKeyError(errorMessage(e, t('providers.detail.saveFailed')));
    } finally {
      setReplacingKey(false);
    }
  };

  const [newAdminKey, setNewAdminKey] = useState('');
  const [savingAdminKey, setSavingAdminKey] = useState(false);
  const [adminKeyError, setAdminKeyError] = useState('');
  const handleAdminKey = async (value: string | null) => {
    if (!conn) return;
    const key = value === null ? null : value.replace(/\s/g, '');
    if (key !== null && !key.startsWith('sk-admin-')) {
      setAdminKeyError(t('providers.detail.adminKeyInvalid'));
      return;
    }
    setSavingAdminKey(true);
    setAdminKeyError('');
    try {
      await setConnectionAdminKey(conn.id, key);
      toast.success(
        key === null ? t('providers.detail.adminKeyRemoved') : t('providers.detail.adminKeySaved'),
      );
      setNewAdminKey('');
      void detail.reload();
    } catch (e: unknown) {
      setAdminKeyError(errorMessage(e, t('providers.detail.saveFailed')));
    } finally {
      setSavingAdminKey(false);
    }
  };

  const handleReauth = async () => {
    if (!conn) return;
    try {
      await startConnectionReauth(conn.id);
    } catch {
      toast.error(t('providers.detail.reauthFailed'));
      return;
    }
    closeManageModal();
    setReauthOpen(true);
  };

  const handleDisconnect = async () => {
    if (!conn) return;
    if (!conn.is_active && !deleteConfirmMatches) return;
    setDeletingConnection(true);
    try {
      await disconnectConnection(conn.provider, conn.auth_type as AuthType, conn.label);
      toast.success(t('providers.detail.connectionRemoved'));
      navigate(backLink);
    } catch (e: unknown) {
      toast.error(errorMessage(e, t('providers.detail.disconnectFailed')));
    } finally {
      setDeletingConnection(false);
    }
  };

  // A rejected fetch surfaces a retryable error state; a resolved-but-null
  // connection (unknown id / deleted) renders not-found. Neither may leave the
  // loading skeleton spinning forever.
  const hasError = !detail.loading && !!detail.error;
  const notFound = !hasError && !detail.loading && detail.data !== undefined && conn === null;

  if (hasError) {
    return (
      <div className="page">
        <title>{t('providers.detail.loadErrorTitle')}</title>
        <EmptyState
          title={t('providers.detail.loadErrorHeading')}
          description={t('providers.detail.loadErrorBody')}
          action={
            <Button variant="ghost" size="sm" onClick={() => void detail.reload()}>
              {t('common.retry')}
            </Button>
          }
        />
      </div>
    );
  }
  if (notFound) {
    return (
      <div className="page">
        <title>{t('providers.detail.notFoundTitle')}</title>
        <EmptyState
          title={t('providers.detail.notFoundHeading')}
          description={t('providers.detail.notFoundBody')}
          action={
            <ButtonLink to="/" variant="ghost" size="sm">
              {t('providers.detail.backToOverview')}
            </ButtonLink>
          }
        />
      </div>
    );
  }
  if (!detail.data || !conn) {
    return (
      <div className="page">
        <Skel width="100%" height={300} />
      </div>
    );
  }

  const c = conn;
  const data = detail.data;
  const totalCost = (() => {
    const ts = agentCostTimeseries.data;
    if (!ts) return undefined;
    let sum = 0;
    for (const row of ts.timeseries) {
      for (const x of ts.agents) sum += Number(row[x] ?? 0);
    }
    return sum;
  })();

  const emptyRow = (text: string) => (
    <p className="px-4 py-6 text-center text-sm text-muted">{text}</p>
  );
  // ── Manage window ─────────────────────────────────────────────
  const windowIcon = provDef ? (
    <span className="flex size-5 items-center">{providerIcon(provDef.id, 20)}</span>
  ) : customProviderData?.local_type ? (
    <span className="flex size-5 items-center">
      {providerIcon(customProviderData.local_type, 20)}
    </span>
  ) : null;

  const proxySection: WindowSection | null = roleCan.manageProviders()
    ? {
        key: 'proxy',
        label: t('providers.detail.manageTab.proxy'),
        content: (
          <OutboundProxyPanel
            bare
            targetType="connection"
            targetId={c.id}
            canManage
            title={t('proxies.binding.connectionTitle')}
          />
        ),
      }
    : null;

  const streamingSection: WindowSection = {
    key: 'streaming',
    label: t('providers.detail.manageTab.streaming'),
    content: (
      <div className="flex flex-col gap-4">
        {/* Stream warm-up override (#244) */}
        <div>
          <label className="label" htmlFor="connection-stream-warmup">
            {t('providers.detail.streamWarmup')}
          </label>
          <input
            id="connection-stream-warmup"
            type="number"
            min={MIN_STREAM_WARMUP_SECONDS}
            max={MAX_STREAM_WARMUP_SECONDS}
            step="1"
            placeholder={t('providers.detail.inherit')}
            className="field"
            aria-invalid={warmupError ? true : undefined}
            value={warmupValue}
            onChange={(e) => {
              setWarmupValue(e.currentTarget.value);
              setWarmupError('');
            }}
          />
          <p className="hint">{t('providers.detail.warmupHint')}</p>
          {warmupError ? <p className="form-error mt-1">{warmupError}</p> : null}
        </div>
        <div>
          <label className="label" htmlFor="connection-stream-idle">
            {t('providers.detail.streamIdle')}
          </label>
          <input
            id="connection-stream-idle"
            type="number"
            min={MIN_STREAM_IDLE_SECONDS}
            max={MAX_STREAM_IDLE_SECONDS}
            step="1"
            placeholder={t('providers.detail.inherit')}
            className="field"
            aria-invalid={idleError ? true : undefined}
            value={idleValue}
            onChange={(e) => {
              setIdleValue(e.currentTarget.value);
              setIdleError('');
            }}
          />
          <p className="hint">{t('providers.detail.idleHint')}</p>
          {idleError ? <p className="form-error mt-1">{idleError}</p> : null}
        </div>
        {/* Same-route retry mode override (#764) */}
        <div>
          <label className="label" htmlFor="connection-upstream-retry">
            {t('providers.detail.upstreamRetry')}
          </label>
          <select
            id="connection-upstream-retry"
            className="field"
            value={retryMode}
            onChange={(e) => setRetryMode(e.currentTarget.value as UpstreamRetryMode | '')}
          >
            <option value="">{t('providers.detail.inherit')}</option>
            {(['off', 'last-route', 'always'] as const).map((m) => (
              <option key={m} value={m}>
                {upstreamRetryModeLabel(m)}
              </option>
            ))}
          </select>
          <p className="hint">{t('providers.detail.upstreamRetryHint')}</p>
        </div>
        {/* Degenerate stream (loop) guard (#766) */}
        <div>
          <div className="flex items-center justify-between gap-3">
            <span className="label mb-0">{t('providers.detail.loopGuard')}</span>
            <Switch
              checked={loopGuard}
              onChange={(next) => {
                setLoopGuard(next);
                setLoopGuardError('');
              }}
              label={t('providers.detail.loopGuard')}
              disabled={savingAll}
            />
          </div>
          <p className="hint">{t('providers.detail.loopGuardHint')}</p>
          {loopGuardError ? <p className="form-error mt-1">{loopGuardError}</p> : null}
        </div>
      </div>
    ),
  };

  /** Custom provider or local server: its form's tabs, plus credential and proxy. */
  const manageWindow = (parts: FormLayoutParts) => (
    <>
      <TabbedWindow
        open
        onClose={closeManageModal}
        title={`${providerDisplayName} · ${c.label}`}
        icon={windowIcon}
        sections={[
          ...parts.sections,
          ...(c.key_masked && !customProviderData?.local_type
            ? [
                {
                  key: 'credential',
                  label: t('providers.detail.manageTab.credential'),
                  content: (
                    <ConnectionKeyField
                      connectionId={c.id}
                      authType={c.auth_type}
                      keyMasked={c.key_masked}
                    />
                  ),
                },
              ]
            : []),
          // A custom provider's form has its own streaming fields.
          ...(customProviderData?.local_type ? [streamingSection] : []),
          ...(proxySection ? [proxySection] : []),
        ]}
        tab={manageTab}
        onTabChange={setManageTab}
        notice={parts.notice}
        footer={parts.actions}
      />
      {parts.extra}
    </>
  );

  const builtInSections: WindowSection[] = [
    {
      key: 'general',
      label: t('providers.detail.manageTab.general'),
      content: (
        <div className="flex flex-col gap-4">
          <div>
            <label className="label" htmlFor="connection-rename">
              {t('providers.detail.connectionNameLabel')}
            </label>
            <input
              id="connection-rename"
              type="text"
              className="field"
              aria-invalid={renameError ? true : undefined}
              value={renameValue}
              onChange={(e) => {
                setRenameValue(e.currentTarget.value);
                setRenameError('');
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && manageDirty) void handleSaveAll();
              }}
            />
            {renameError ? <p className="form-error mt-1">{renameError}</p> : null}
          </div>
          <p className="m-0 text-sm text-muted">
            {t('providers.detail.connectedVia')}{' '}
            {c.auth_type === 'subscription'
              ? t('providers.detail.viaSubscription')
              : c.auth_type === 'api_key'
                ? t('providers.detail.viaApiKey')
                : t('providers.detail.viaLocal')}
          </p>
        </div>
      ),
    },
    {
      key: 'urls',
      label: t('providerSetup.urls.tab'),
      content: (
        <ConnectionUrlsTab
          slots={connUrls}
          // Stored overrides that loaded after the window opened show too.
          value={{ ...urlDraftFrom(connUrls), ...urlDraft }}
          onChange={(next) => {
            setUrlDraft(next);
            setUrlsError('');
          }}
          disabled={savingAll}
          locked={urlsLocked}
          loading={urlSlots.loading}
          error={urlsError}
        />
      ),
    },
    streamingSection,
  ];
  if (c.is_active && credentialMode && firstAgentName) {
    builtInSections.push({
      key: 'credential',
      label: t('providers.detail.manageTab.credential'),
      content: (
        <div className="connection-credential">
          {credentialMode === 'key' ? (
            <>
              <ConnectionKeyField
                connectionId={c.id}
                authType={c.auth_type}
                keyMasked={c.key_masked}
              />
              <div className="flex items-center gap-2">
                <input
                  id="connection-new-key"
                  type="password"
                  autoComplete="off"
                  className="field flex-1 font-mono"
                  placeholder={t('providers.detail.newKeyPlaceholder')}
                  aria-label={t('providers.detail.newKeyPlaceholder')}
                  aria-invalid={newKeyError ? true : undefined}
                  value={newKey}
                  onChange={(e) => {
                    setNewKey(e.currentTarget.value);
                    setNewKeyError('');
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void handleReplaceKey();
                  }}
                />
                <Button
                  size="sm"
                  disabled={replacingKey || !newKey.trim()}
                  onClick={() => void handleReplaceKey()}
                >
                  {replacingKey
                    ? t('providers.detail.replacingKey')
                    : t('providers.detail.replaceKey')}
                </Button>
              </div>
            </>
          ) : (
            <Button size="sm" className="self-start" onClick={() => void handleReauth()}>
              {t('providers.detail.reauthenticate')}
            </Button>
          )}
          <p className="hint">
            {credentialMode === 'key'
              ? t('providers.detail.credentialKeyHint')
              : t('providers.detail.credentialReauthHint')}
          </p>
          {newKeyError ? <p className="form-error mt-1">{newKeyError}</p> : null}
          {credentialMode === 'key' && c.supports_admin_key ? (
            <div className="mt-4 flex flex-col gap-2">
              <label className="label m-0" htmlFor="connection-admin-key">
                {t('providers.detail.adminKey')}
              </label>
              <ConnectionKeyField
                connectionId={c.id}
                authType={c.auth_type}
                keyMasked={c.admin_key_masked}
                label={t('providers.detail.currentAdminKey')}
                reveal={async (id) => (await revealConnectionAdminKey(id)).admin_key}
              />
              <div className="flex items-center gap-2">
                <input
                  id="connection-admin-key"
                  type="password"
                  autoComplete="off"
                  className="field flex-1 font-mono"
                  placeholder={t('providers.detail.newAdminKeyPlaceholder')}
                  aria-invalid={adminKeyError ? true : undefined}
                  value={newAdminKey}
                  onChange={(e) => {
                    setNewAdminKey(e.currentTarget.value);
                    setAdminKeyError('');
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && newAdminKey.trim()) void handleAdminKey(newAdminKey);
                  }}
                />
                <Button
                  size="sm"
                  disabled={savingAdminKey || !newAdminKey.trim()}
                  onClick={() => void handleAdminKey(newAdminKey)}
                >
                  {c.admin_key_masked
                    ? t('providers.detail.replaceKey')
                    : t('providers.detail.saveAdminKey')}
                </Button>
                {c.admin_key_masked ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={savingAdminKey}
                    onClick={() => void handleAdminKey(null)}
                  >
                    {t('providers.detail.removeAdminKey')}
                  </Button>
                ) : null}
              </div>
              <p className="hint">{t('providers.detail.adminKeyHint')}</p>
              {adminKeyError ? <p className="form-error mt-1">{adminKeyError}</p> : null}
            </div>
          ) : null}
        </div>
      ),
    });
  }
  if (proxySection) builtInSections.push(proxySection);

  const deleteConfirm = (
    <div
      className="flex flex-col gap-3"
      role="alertdialog"
      aria-labelledby="delete-connection-confirm-title"
      aria-describedby="delete-connection-confirm-copy"
    >
      <div className="rounded-control bg-danger-tint p-3">
        <h3 id="delete-connection-confirm-title" className="text-sm text-danger">
          {t('providers.detail.deleteHistoryTitle')}
        </h3>
        <p id="delete-connection-confirm-copy" className="mt-1 text-sm text-dim">
          {t('providers.detail.deleteHistoryBody')}
        </p>
      </div>
      <div>
        <label htmlFor="delete-connection-confirm-input" className="label">
          {t('providers.detail.typeNameToConfirm')}
        </label>
        <input
          id="delete-connection-confirm-input"
          className="field"
          type="text"
          value={deleteConfirmName}
          onChange={(e) => setDeleteConfirmName(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && deleteConfirmMatches) void handleDisconnect();
          }}
          placeholder={c.label}
        />
      </div>
    </div>
  );

  const builtInFooter = showDeleteConfirm ? (
    <div className="flex w-full items-center justify-end gap-2">
      <Button
        variant="ghost"
        size="sm"
        onClick={() => {
          setShowDeleteConfirm(false);
          setDeleteConfirmName('');
        }}
        disabled={deletingConnection}
      >
        {t('providers.detail.cancel')}
      </Button>
      <Button
        variant="danger"
        size="sm"
        onClick={() => void handleDisconnect()}
        disabled={!deleteConfirmMatches || deletingConnection}
      >
        {deletingConnection
          ? t('providers.detail.deleting')
          : t('providers.detail.deleteConnection')}
      </Button>
    </div>
  ) : (
    <div className="flex w-full items-center justify-end gap-2">
      {c.is_active ? (
        <Button
          variant="danger"
          size="sm"
          className="mr-auto"
          onClick={() => void handleDisconnect()}
          disabled={deletingConnection || savingAll}
        >
          {deletingConnection
            ? t('providers.detail.disconnecting')
            : t('providers.detail.disconnect')}
        </Button>
      ) : (
        <Button
          variant="danger"
          size="sm"
          className="mr-auto"
          onClick={() => {
            setDeleteConfirmName('');
            setShowDeleteConfirm(true);
          }}
        >
          {t('providers.detail.delete')}
        </Button>
      )}
      <Button
        variant="ghost"
        size="sm"
        onClick={closeManageModal}
        disabled={savingAll || deletingConnection}
      >
        {t('common.cancel')}
      </Button>
      <Button
        size="sm"
        busy={savingAll}
        disabled={!manageDirty}
        onClick={() => void handleSaveAll()}
      >
        {t('common.saveChanges')}
      </Button>
    </div>
  );

  return (
    <div className="page">
      <title>
        {t('providers.detail.pageTitle', { provider: providerDisplayName, label: c.label })}
      </title>

      <Tabs<'activity' | 'models'>
        className="mb-4"
        label={c.label}
        end={
          roleCan.manageProviders() ? (
            <Button variant="ghost" size="sm" onClick={openManageModal}>
              {t('providers.detail.manage')}
            </Button>
          ) : null
        }
        value={tab}
        onChange={setTab}
        items={[
          { key: 'activity', label: t('providers.detail.tabActivity') },
          {
            key: 'models',
            label: t('providers.detail.tabModels'),
            count: c.cached_model_count || undefined,
          },
        ]}
      />

      {c.is_active && c.reconnect_required_at ? (
        <div
          role="alert"
          className="mb-4 flex flex-wrap items-center gap-3 rounded-control bg-danger-tint p-3"
        >
          <div className="min-w-0 flex-1">
            <h3 className="text-sm text-danger">{t('providers.reconnectRequired')}</h3>
            <p className="mt-1 text-sm text-dim">
              {t('providers.detail.reconnectRequiredBody', {
                reason: c.reconnect_reason ?? 'signed out',
              })}
            </p>
          </div>
          {credentialMode === 'reauth' && firstAgentName && roleCan.manageProviders() ? (
            <Button size="sm" onClick={() => void handleReauth()}>
              {t('providers.detail.reconnect')}
            </Button>
          ) : null}
        </div>
      ) : null}

      {tab === 'models' ? (
        <ConnectionModels
          connectionId={c.id}
          reloadKey={modelsVersion}
          canRefresh={c.is_active && (!isCustomProvider || c.auth_type === 'local')}
          localServer={
            isCustomProvider && c.auth_type === 'local' && firstAgentName
              ? { agentName: firstAgentName, provider: c.provider }
              : undefined
          }
          onRefreshed={() => {
            void detail.reload();
            if (isCustomProvider) void customProvider.reload();
          }}
        />
      ) : (
        <>
          <ConnectionQuotaPanel connectionId={c.id} />
          <div className="overview-filter-bar mb-4 flex min-h-9 flex-wrap items-center justify-start gap-2 rounded-control border border-line bg-elev px-3 py-1.5">
            <span className="text-xs text-muted">{t('overview.periodFilter')}</span>
            <div className="w-44">
              <Select
                label={t('overview.periodFilter')}
                value={chartRange}
                onChange={setChartRange}
                options={cdRangeOptions()}
              />
            </div>
            {allAgents.length > 1 ? harnessFilter : null}
          </div>

          {/* The Overview's reliability cards, on this connection's requests. */}
          <ReliabilityKpiCards
            stats={reliability.data}
            cost={isByok && analytics.data ? { value: totalCost ?? 0, trendPct: 0 } : undefined}
            tokens={
              analytics.data
                ? {
                    value: analytics.data.summary.tokens.value,
                    trendPct: analytics.data.summary.tokens.trend_pct,
                  }
                : undefined
            }
            selected={kpiView}
            onSelect={setKpiView}
          />

          {analytics.data ? (
            <div className="mb-4">
              <UnifiedChartCard
                activeTab={chartView}
                onTabChange={setKpiView}
                title={kpiChartTitle(kpiView)}
                detailsHref={kpiDetailsHref(kpiView, { connectionId, range: chartRange })}
                requestStatusTimeseries={filteredStatusTs}
                tokensValue={analytics.data.summary.tokens.value}
                tokensTrendPct={analytics.data.summary.tokens.trend_pct}
                costValue={isByok ? (totalCost ?? 0) : undefined}
                range={chartRange}
                agentTimeseries={filterSeries(agentTimeseries.data)}
                agentCostTimeseries={isByok ? filterSeries(agentCostTimeseries.data) : undefined}
                colorMap={agentColorMap}
                seriesFilters={
                  chartView !== 'requests' && allAgents.length > 1 ? harnessFilter : undefined
                }
              />
            </div>
          ) : null}

          <div className="flex flex-col gap-4">
            <Panel title={t('providers.detail.recentRequests')} bodyClassName="p-0">
              {data.recent_messages.length > 0 ? (
                <div className="table-wrap max-h-96 rounded-none border-0">
                  <table className="data">
                    <thead>
                      <tr>
                        <th>{t('providers.detail.colDate')}</th>
                        <th>{t('providers.detail.colRequestId')}</th>
                        <th>{t('providers.detail.colModel')}</th>
                        <th className="num">{t('providers.detail.colTokens')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.recent_messages.map((msg, i) => (
                        <tr key={msg.id ?? i}>
                          <td className="whitespace-nowrap">
                            {msg.timestamp ? formatTimeAgo(msg.timestamp) : '—'}
                          </td>
                          <td className="font-mono text-xs text-muted">
                            {msg.id ? msg.id.slice(0, 8) : '—'}
                          </td>
                          <td className="max-w-45 truncate">
                            {msg.model ? (
                              <span className="inline-flex items-center gap-1">
                                <span className="inline-flex size-3.5 shrink-0">
                                  {providerIcon(msg.provider ?? c.provider, 14)}
                                </span>
                                {getModelDisplayName(msg.model)}
                              </span>
                            ) : (
                              '—'
                            )}
                          </td>
                          <td className="num">
                            {formatNumber((msg.input_tokens ?? 0) + (msg.output_tokens ?? 0))}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                emptyRow(t('providers.detail.noRequests'))
              )}
            </Panel>

            <Panel title={t('providers.detail.modelsTitle')} bodyClassName="p-0">
              {data.model_usage.length > 0 ? (
                <div className="table-wrap max-h-96 rounded-none border-0">
                  <table className="data">
                    <thead>
                      <tr>
                        <th>{t('providers.detail.colModel')}</th>
                        <th className="num">{t('providers.detail.colTokens')}</th>
                        <th>{t('providers.detail.colPctTotal')}</th>
                        {isByok ? <th className="num">{t('providers.detail.colCost')}</th> : null}
                      </tr>
                    </thead>
                    <tbody>
                      {data.model_usage.map((m) => (
                        <tr key={m.model}>
                          <td className="row-title max-w-50 truncate">{m.model}</td>
                          <td className="num">{formatNumber(m.tokens)}</td>
                          <td>
                            <ShareBar pct={m.pct_of_total} />
                          </td>
                          {isByok ? (
                            <td className="num font-semibold text-ink">
                              {formatCost(m.cost) ?? '$0.00'}
                            </td>
                          ) : null}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                emptyRow(t('providers.detail.noModelUsage'))
              )}
            </Panel>

            <Panel title={t('providers.detail.harnessesTitle')} bodyClassName="p-0">
              {data.agents.length > 0 ? (
                <div className="table-wrap max-h-96 rounded-none border-0">
                  <table className="data">
                    <thead>
                      <tr>
                        <th>{t('providers.detail.colHarness')}</th>
                        <th className="num">{t('providers.detail.colTokens30d')}</th>
                        <th>{t('providers.detail.colPctTotal')}</th>
                        {isByok ? (
                          <th className="num">{t('providers.detail.colCost30d')}</th>
                        ) : null}
                        <th className="num">
                          <span className="inline-flex items-center gap-1">
                            {t('providers.totalAttempts')}
                            <InfoTooltip text={t('ui.analytics.totalAttempts')} />
                          </span>
                        </th>
                        <th className="num">
                          <span className="inline-flex items-center gap-1">
                            {t('providers.successRate')}
                            <InfoTooltip text={t('ui.analytics.connectionHarnessSuccessRate')} />
                          </span>
                        </th>
                        <th>{t('providers.lastUsed')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.agents.map((agent) => {
                        const platform = platformIcon(agent.agent_platform, null);
                        return (
                          <tr key={agent.agent_name}>
                            <td>
                              <Link
                                to={`/harnesses/${encodeURIComponent(agent.agent_name)}`}
                                className="row-title flex items-center gap-2 no-underline"
                              >
                                {platform ? (
                                  <ThemedIcon
                                    src={platform}
                                    size={16}
                                    className="platform-icon rounded-sm"
                                  />
                                ) : null}
                                {agent.agent_name}
                              </Link>
                            </td>
                            <td className="num">{formatNumber(agent.tokens_30d)}</td>
                            <td>
                              <ShareBar pct={agent.pct_of_total} />
                            </td>
                            {isByok ? (
                              <td className="num">{formatCost(agent.cost_30d) ?? '$0.00'}</td>
                            ) : null}
                            <td className="num">{formatNumber(agent.attempts_30d ?? 0)}</td>
                            <td className="num">
                              {formatRate(
                                attemptSuccessRate({
                                  attempts: agent.attempts_30d ?? 0,
                                  succeeded: agent.succeeded_30d,
                                }),
                              )}
                            </td>
                            <td className="text-muted">
                              {agent.last_used ? formatTimeAgo(agent.last_used) : '—'}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                emptyRow(t('providers.detail.noHarnesses'))
              )}
            </Panel>
          </div>
        </>
      )}

      {/* Custom provider / local server: the form lays itself out as window tabs. */}
      {showManageModal && isCustomProvider && customProviderData ? (
        customProviderData.local_type ? (
          <LocalServerForm
            agentName={firstAgentName}
            type={customProviderData.local_type}
            editData={customProviderData}
            embedded
            layout={(parts) => manageWindow(parts)}
            canSave={streamingValid}
            onSaved={() => {
              // The form saved the server; the Streaming tab belongs to the connection.
              void saveStreaming(c.id)
                .then(closeManageModal, () => undefined)
                .finally(reloadAfterSave);
            }}
            onCancel={closeManageModal}
            onDeleted={() => {
              closeManageModal();
              navigate(backLink);
            }}
          />
        ) : (
          <CustomProviderForm
            agentName={firstAgentName}
            initialData={customProviderData}
            embedded
            layout={(parts) => manageWindow(parts)}
            onCreated={() => {
              closeManageModal();
              reloadAfterSave();
            }}
            onBack={closeManageModal}
            onDeleted={() => {
              closeManageModal();
              navigate(backLink);
            }}
          />
        )
      ) : null}

      {/* Manage connection modal */}
      {reauthOpen && provDef && firstAgentName && reauthProviders.data ? (
        <ProviderSelectModal
          agentName={firstAgentName}
          providers={reauthProviders.data}
          providerDeepLink={{ providerId: provDef.id, authType: 'subscription' }}
          reauthLabel={conn?.label}
          onUpdate={async () => {
            await reauthProviders.reload();
            void detail.reload();
          }}
          onPollProviders={async () => {
            await reauthProviders.reload();
            void detail.reload();
          }}
          onClose={() => {
            setReauthOpen(false);
            // A completed sign-in already consumed the target; this only
            // disarms an abandoned one so a later new account stays new.
            if (conn) void cancelConnectionReauth(conn.id).catch(() => undefined);
            void detail.reload();
          }}
        />
      ) : null}

      {/* Built-in provider account */}
      <TabbedWindow
        open={showManageModal && !(isCustomProvider && customProviderData)}
        onClose={closeManageModal}
        title={`${providerDisplayName} · ${c.label}`}
        icon={windowIcon}
        tab={manageTab}
        onTabChange={setManageTab}
        sections={builtInSections}
        footer={builtInFooter}
      >
        {showDeleteConfirm ? deleteConfirm : undefined}
      </TabbedWindow>
    </div>
  );
};

export default ConnectionDetail;
