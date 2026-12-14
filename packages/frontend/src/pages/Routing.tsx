import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useLocation, useSearchParams } from 'react-router';
import { Link2, Plus, RefreshCw, Settings } from 'lucide-react';
import RoutingModals from '../components/RoutingModals.js';
import ResponseModeModal from '../components/ResponseModeModal.js';
import { toast } from '../services/toast-store.js';
import { t } from '../i18n/index.js';
import ReadOnlyRegion from '../components/ReadOnlyRegion.jsx';
import { me, roleCan } from '../services/session-store.js';
import { agentDisplayNameSignal } from '../services/agent-display-name.js';
import SetupModal from '../components/SetupModal.jsx';
import { isRecentlyCreated, isSetupPending, clearSetupPending } from '../services/recent-agents.js';
import { agentPlatform, agentCategory } from '../services/agent-platform-store.js';
import { useAgentName } from '../services/routing.js';
import { useSignal } from '../lib/signal.js';
import { useResource } from '../lib/use-resource.js';
import { Button, cx } from '../components/ui.js';
import RoutingVirtualModelsSection from './RoutingVirtualModelsSection.js';
import AutoChainCard from './AutoChainCard.js';
import { RoutingLoadingSkeleton, ActiveProviderIcons } from './RoutingPanels.js';
import { useRoutingActions } from './RoutingActions.js';
import {
  getTierAssignments,
  setTierResponseMode,
  getAvailableModels,
  getProviders,
  getCustomProviders,
  getEnabledProviders,
  refreshModels,
  getPricingHealth,
  listModelParams,
  setModelParams as setModelParamsApi,
  deleteModelParams,
  modelParamsKey,
  type AgentModelParamsRow,
  type AuthType,
  type RequestParamDefaults,
  type ResponseMode,
} from '../services/api.js';
import { parseCustomProviderParams, parseProviderDeepLink } from '../services/routing-params.js';
import NoConnectionsPrompt from '../components/NoConnectionsPrompt.jsx';
import { ROUTE_STATUS_CHANGED_EVENT } from '../services/api/route-status.js';

const PREFILL_PARAMS = ['provider', 'name', 'baseUrl', 'apiKey', 'models'];

export default function Routing() {
  const agentName = useAgentName() ?? '';
  // Raw URL segment, used for the setup localStorage keys (as before).
  const agentSlug = encodeURIComponent(agentName);
  const location = useLocation();
  const locationState = location.state as
    { openProviders?: boolean; newApiKey?: string } | null | undefined;
  const [searchParams, setSearchParams] = useSearchParams();
  useSignal(me);
  const canManage = roleCan.manageProviders();
  const displayName = useSignal(agentDisplayNameSignal);

  // Newly created agents land on this tab; show the setup modal here too (it
  // used to live only on Overview). The open gate keys off a persistent
  // "setup pending" flag (localStorage) so the modal reliably reopens after a
  // page refresh until the user dismisses or completes it. The in-memory
  // `isRecentlyCreated` is kept as an in-session OR but is not required to
  // survive reloads.
  const [setupOpen, setSetupOpen] = useState(
    () =>
      (isSetupPending(agentName) || isRecentlyCreated(agentName)) &&
      !localStorage.getItem(`setup_completed_${agentSlug}`) &&
      !localStorage.getItem(`setup_dismissed_${agentSlug}`),
  );

  const searchRecord = useMemo(() => Object.fromEntries(searchParams.entries()), [searchParams]);
  const customProviderPrefill = useMemo(
    () => parseCustomProviderParams(searchRecord),
    [searchRecord],
  );
  const providerDeepLink = useMemo(() => parseProviderDeepLink(searchRecord), [searchRecord]);

  const tiers = useResource(() => getTierAssignments(agentName), [agentName]);
  const models = useResource(() => getAvailableModels(agentName), [agentName]);
  const connectedProviders = useResource(() => getProviders(agentName), [agentName]);
  const customProviders = useResource(() => getCustomProviders(agentName), [agentName]);
  const enabledProviders = useResource(
    () => getEnabledProviders(agentName).catch(() => ({ enabled: [] as string[] })),
    [agentName],
  );
  const [changingDefaultResponseMode, setChangingDefaultResponseMode] = useState(false);

  // Opener of the virtual model create modal, for the toolbar button.
  const virtualModelCreator = useRef<(() => void) | undefined>(undefined);
  const setVirtualModelCreator = useCallback((open: () => void) => {
    virtualModelCreator.current = open;
  }, []);
  const virtualModelLinker = useRef<(() => void) | undefined>(undefined);
  const setVirtualModelLinker = useCallback((open: () => void) => {
    virtualModelLinker.current = open;
  }, []);

  // Per-route model params, fetched once and threaded down. Scope separates
  // the Default tier and virtual models so
  // the same model can have different values in different routing surfaces.
  const modelParams = useResource(
    () => listModelParams(agentName).catch(() => [] as AgentModelParamsRow[]),
    [agentName],
  );
  const modelParamsMap = useMemo(() => {
    const map = new Map<string, RequestParamDefaults>();
    for (const row of modelParams.data ?? []) {
      map.set(modelParamsKey(row.scope, row.provider, row.authType, row.model), row.params);
    }
    return map;
  }, [modelParams.data]);
  const getModelParamsFor = (
    scope: string,
    provider: string,
    authType: AuthType,
    model: string,
  ): RequestParamDefaults | null =>
    modelParamsMap.get(modelParamsKey(scope, provider, authType, model)) ?? null;

  const sameRoute =
    (scope: string, provider: string, authType: AuthType, model: string) =>
    (r: AgentModelParamsRow) =>
      r.scope === scope &&
      r.provider.toLowerCase() === provider.toLowerCase() &&
      r.authType === authType &&
      r.model === model;

  const setModelParamsFor = async (
    scope: string,
    provider: string,
    authType: AuthType,
    model: string,
    next: RequestParamDefaults | null,
  ): Promise<void> => {
    const matches = sameRoute(scope, provider, authType, model);
    if (next === null) {
      // Dialog returns null when the user collapses back to the provider's
      // natural default. Delete the row so the table stays clean and the
      // dashboard snapshot reflects the provider default, not an explicit
      // override.
      await deleteModelParams(agentName, { scope, provider, authType, model });
      modelParams.setData((rows) => (rows ?? []).filter((r) => !matches(r)));
      return;
    }
    const saved = await setModelParamsApi(agentName, {
      scope,
      provider,
      authType,
      model,
      params: next,
    });
    modelParams.setData((rows) => [...(rows ?? []).filter((r) => !matches(r)), saved]);
  };

  useEffect(() => {
    const reload = () => {
      void tiers.reload();
    };
    window.addEventListener(ROUTE_STATUS_CHANGED_EVENT, reload);
    return () => window.removeEventListener(ROUTE_STATUS_CHANGED_EVENT, reload);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reload handles are stable per resource
  }, [agentName]);

  const refetchAll = async () => {
    await Promise.all([
      connectedProviders.reload(),
      customProviders.reload(),
      tiers.reload(),
      models.reload(),
      enabledProviders.reload(),
    ]);
  };

  const [dropdownTier, setDropdownTier] = useState<string | null>(null);
  const [showProviderModal, setShowProviderModal] = useState(
    () => !!locationState?.openProviders || !!customProviderPrefill || !!providerDeepLink,
  );
  const [responseModeModalOpen, setResponseModeModalOpen] = useState(false);
  const [instructionModal, setInstructionModal] = useState<'enable' | 'disable' | null>(null);
  const [instructionProvider, setInstructionProvider] = useState<string | null>(null);
  const [fallbackPickerTier, setFallbackPickerTier] = useState<string | null>(null);
  const [refreshingModels, setRefreshingModels] = useState(false);
  const pricingHealth = useResource(() => getPricingHealth(), []);
  const pricingWarningShown = useRef(false);
  const [wasEnabledBeforeModal, setWasEnabledBeforeModal] = useState(false);
  const [hadProvidersBeforeModal, setHadProvidersBeforeModal] = useState(false);

  useEffect(() => {
    const health = pricingHealth.data;
    if (!health) return;
    if (health.model_count > 0) {
      pricingWarningShown.current = false;
      return;
    }
    if (pricingWarningShown.current) return;
    pricingWarningShown.current = true;
    toast.warning(
      health.sync_enabled === false
        ? t('routing.page.pricingSyncOff')
        : t('routing.page.pricingUnavailable'),
    );
  }, [pricingHealth.data]);

  const actions = useRoutingActions({
    agentName,
    tiers: tiers.data,
    mutateTiers: tiers.setData,
    refetchAll,
    setInstructionModal,
  });

  const defaultResponseMode: ResponseMode =
    actions.getTier('default')?.response_mode === 'stream' ? 'stream' : 'buffered';

  const handleDefaultResponseModeChange = async (responseMode: ResponseMode) => {
    setChangingDefaultResponseMode(true);
    try {
      const updated = await setTierResponseMode(agentName, 'default', responseMode);
      tiers.setData((prev) => {
        const rows = prev ?? [];
        return rows.some((row) => row.tier === updated.tier)
          ? rows.map((row) => (row.tier === updated.tier ? updated : row))
          : [...rows, updated];
      });
      toast.success(
        responseMode === 'stream'
          ? t('routing.streamModeEnabled')
          : t('routing.bufferedModeEnabled'),
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('routing.responseModeFailed'));
    } finally {
      setChangingDefaultResponseMode(false);
    }
  };

  const handleOverride: typeof actions.handleOverride = async (...args) => {
    setDropdownTier(null);
    return actions.handleOverride(...args);
  };

  const handleAddFallback: typeof actions.handleAddFallback = async (...args) => {
    setFallbackPickerTier(null);
    return actions.handleAddFallback(...args);
  };

  const enabledProviderIds = new Set(enabledProviders.data?.enabled ?? []);
  const enabledConnectedProviders = (connectedProviders.data ?? []).filter((provider) =>
    enabledProviderIds.has(provider.id),
  );
  const isEnabled = enabledConnectedProviders.some((p) => p.is_active);
  const activeProviders = enabledConnectedProviders.filter((p) => p.is_active);
  const hasProviders = activeProviders.length > 0;
  const modelList = models.data ?? [];
  const customProviderList = customProviders.data ?? [];

  // Kept for callers that reopen the provider modal (e.g. future toolbar).
  const openProviderModal = () => {
    setWasEnabledBeforeModal(isEnabled);
    setHadProvidersBeforeModal((connectedProviders.data?.length ?? 0) > 0);
    setShowProviderModal(true);
  };
  void openProviderModal;

  const closeProviderModal = () => {
    setShowProviderModal(false);
    if (customProviderPrefill || providerDeepLink) {
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev);
        for (const key of PREFILL_PARAMS) next.delete(key);
        return next;
      });
    }
    if (!wasEnabledBeforeModal && isEnabled && hadProvidersBeforeModal) {
      setInstructionModal('enable');
    }
  };

  const name = displayName ?? agentName;

  const virtualModels = (leading?: ReactNode) => (
    <ReadOnlyRegion readOnly={!canManage}>
      <RoutingVirtualModelsSection
        agentName={agentName}
        models={modelList}
        customProviders={customProviderList}
        connectedProviders={enabledConnectedProviders}
        leading={leading}
        onCreateRef={setVirtualModelCreator}
        onLinkRef={setVirtualModelLinker}
        getModelParams={getModelParamsFor}
        setModelParams={setModelParamsFor}
      />
    </ReadOnlyRegion>
  );

  // The `auto` card leads the grid of virtual models.
  const renderUnified = () =>
    virtualModels(
      <AutoChainCard
        agentName={agentName}
        tier={actions.getTier('default')}
        models={modelList}
        customProviders={customProviderList}
        connectedProviders={enabledConnectedProviders}
        reloadTiers={() => tiers.reload()}
        getModelParams={getModelParamsFor}
        setModelParams={setModelParamsFor}
      />,
    );

  return (
    <div className="flex flex-col gap-4">
      <title>{t('common.pageTitle', { page: t('routing.page.title', { name }) })}</title>
      <meta name="description" content={t('routing.page.metaDescription', { name })} />

      {connectedProviders.data === undefined || enabledProviders.data === undefined ? (
        <RoutingLoadingSkeleton />
      ) : !hasProviders ? (
        <NoConnectionsPrompt />
      ) : (
        <>
          <ReadOnlyRegion readOnly={!canManage} notice={t('routing.page.readOnlyNotice')}>
            {/* Provider icons + action buttons in a single row */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              {isEnabled ? (
                <ActiveProviderIcons
                  activeProviders={activeProviders}
                  customProviders={customProviderList}
                />
              ) : null}
              <div className="ml-auto flex flex-wrap gap-2">
                <Button
                  variant="ghost"
                  size="sm"
                  className="routing-create-virtual-model"
                  onClick={() => virtualModelCreator.current?.()}
                >
                  <Plus className="size-3.5" aria-hidden="true" />
                  {t('models.section.create')}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="routing-link-virtual-model"
                  onClick={() => virtualModelLinker.current?.()}
                >
                  <Link2 className="size-3.5" aria-hidden="true" />
                  {t('models.section.link')}
                </Button>
                {isEnabled ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={refreshingModels}
                    onClick={async () => {
                      setRefreshingModels(true);
                      try {
                        await refreshModels(agentName);
                        void models.reload();
                        void tiers.reload();
                        toast.success(t('routing.page.modelsRefreshed'));
                      } catch {
                        toast.error(t('routing.page.refreshModelsFailed'));
                      } finally {
                        setRefreshingModels(false);
                      }
                    }}
                  >
                    <RefreshCw
                      className={cx('size-3.5', refreshingModels && 'animate-spin')}
                      aria-hidden="true"
                    />
                    {refreshingModels
                      ? t('routing.page.refreshing')
                      : t('routing.page.refreshModels')}
                  </Button>
                ) : null}
                <Button
                  variant="ghost"
                  size="sm"
                  className="response-mode-btn"
                  onClick={() => setResponseModeModalOpen(true)}
                >
                  <Settings className="size-3.5" aria-hidden="true" />
                  {t('routing.page.responseModeLabel', {
                    mode:
                      defaultResponseMode === 'stream'
                        ? t('routing.stream')
                        : t('routing.buffered'),
                  })}
                </Button>
              </div>
            </div>
          </ReadOnlyRegion>

          {renderUnified()}
        </>
      )}

      {responseModeModalOpen ? (
        <ResponseModeModal
          responseMode={defaultResponseMode}
          onResponseModeChange={async (mode) => {
            await handleDefaultResponseModeChange(mode);
          }}
          disabled={changingDefaultResponseMode}
          tiers={tiers.data ?? []}
          models={modelList}
          onClose={() => setResponseModeModalOpen(false)}
          onReplace={(tierId) => {
            setResponseModeModalOpen(false);
            setDropdownTier(tierId);
          }}
        />
      ) : null}

      <RoutingModals
        agentName={agentName}
        dropdownTier={dropdownTier}
        onDropdownClose={() => setDropdownTier(null)}
        fallbackPickerTier={fallbackPickerTier}
        onFallbackPickerClose={() => setFallbackPickerTier(null)}
        showProviderModal={showProviderModal}
        onProviderModalClose={closeProviderModal}
        customProviderPrefill={customProviderPrefill}
        providerDeepLink={providerDeepLink}
        instructionModal={instructionModal}
        instructionProvider={instructionProvider}
        onInstructionClose={() => {
          setInstructionModal(null);
          setInstructionProvider(null);
        }}
        models={modelList}
        tiers={tiers.data ?? []}
        customProviders={customProviderList}
        connectedProviders={enabledConnectedProviders}
        getTier={(tierId) => actions.getTier(tierId)}
        onOverride={handleOverride}
        onAddFallback={handleAddFallback}
        onProviderUpdate={refetchAll}
        onProviderPoll={async () => {
          await connectedProviders.reload();
        }}
      />

      <SetupModal
        open={setupOpen}
        agentName={agentName}
        apiKey={locationState?.newApiKey ?? null}
        agentPlatform={agentPlatform()}
        agentCategory={agentCategory()}
        onClose={() => {
          localStorage.setItem(`setup_dismissed_${agentSlug}`, '1');
          clearSetupPending(agentName);
          setSetupOpen(false);
        }}
        onDone={() => {
          localStorage.setItem(`setup_completed_${agentSlug}`, '1');
          clearSetupPending(agentName);
          setSetupOpen(false);
        }}
      />
    </div>
  );
}
