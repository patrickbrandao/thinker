import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, fireEvent, waitFor, screen, act } from '@testing-library/react';
import { MemoryRouter, useLocation as useRouterLocation } from 'react-router';

// ── API mocks ───────────────────────────────────────────────────────────────
const mockGetTierAssignments = vi.fn();
const mockGetAvailableModels = vi.fn();
const mockGetProviders = vi.fn();
const mockGetCustomProviders = vi.fn();
const mockGetEnabledProviders = vi.fn();
const mockRefreshModels = vi.fn();
const mockGetPricingHealth = vi.fn();
const mockSetTierResponseMode = vi.fn();
const mockListModelParams = vi.fn();
const mockSetModelParams = vi.fn();
const mockDeleteModelParams = vi.fn();

vi.mock('../../src/services/api.js', () => ({
  getTierAssignments: (...args: unknown[]) => mockGetTierAssignments(...args),
  getAvailableModels: (...args: unknown[]) => mockGetAvailableModels(...args),
  getProviders: (...args: unknown[]) => mockGetProviders(...args),
  getCustomProviders: (...args: unknown[]) => mockGetCustomProviders(...args),
  getEnabledProviders: (...args: unknown[]) => mockGetEnabledProviders(...args),
  refreshModels: (...args: unknown[]) => mockRefreshModels(...args),
  getPricingHealth: (...args: unknown[]) => mockGetPricingHealth(...args),
  setTierResponseMode: (...args: unknown[]) => mockSetTierResponseMode(...args),
  listModelParamSpecIndex: () =>
    Promise.resolve([{ provider: 'openai', authType: 'api_key', model: 'gpt-4o' }]),
  listModelParams: (...args: unknown[]) => mockListModelParams(...args),
  setModelParams: (...args: unknown[]) => mockSetModelParams(...args),
  deleteModelParams: (...args: unknown[]) => mockDeleteModelParams(...args),
  modelParamsKey: (scope: string, provider: string, authType: string, model: string) =>
    `${scope}::${provider.toLowerCase()}::${model}::${authType}`,
  // Re-export types only — no runtime impact
}));

// The virtual models section has its own tests; here it only needs to render.
const mockListVirtualModels = vi.fn().mockResolvedValue([]);
vi.mock('../../src/services/api/virtual-models.js', () => ({
  listVirtualModels: (...args: unknown[]) => mockListVirtualModels(...args),
}));

const mockToastError = vi.fn();
const mockToastSuccess = vi.fn();
const mockToastWarning = vi.fn();
vi.mock('../../src/services/toast-store.js', () => ({
  toast: {
    error: (...args: unknown[]) => mockToastError(...args),
    success: (...args: unknown[]) => mockToastSuccess(...args),
    warning: (...args: unknown[]) => mockToastWarning(...args),
  },
}));

vi.mock('../../src/services/agent-display-name.js', async () => {
  const { signal } = await import('../../src/lib/signal');
  return { agentDisplayNameSignal: signal('Demo'), agentDisplayName: () => 'Demo' };
});

const mockIsRecentlyCreated = vi.fn(() => false);
const mockIsSetupPending = vi.fn(() => false);
const mockClearSetupPending = vi.fn();
vi.mock('../../src/services/recent-agents.js', () => ({
  isRecentlyCreated: (...args: unknown[]) => mockIsRecentlyCreated(...args),
  isSetupPending: (...args: unknown[]) => mockIsSetupPending(...args),
  clearSetupPending: (...args: unknown[]) => mockClearSetupPending(...args),
}));

vi.mock('../../src/services/agent-platform-store.js', () => ({
  agentPlatform: () => 'openclaw',
  agentCategory: () => 'coding',
}));

let lastSetupModalProps: Record<string, unknown> | null = null;
vi.mock('../../src/components/SetupModal.jsx', () => ({
  default: (props: Record<string, unknown>) => {
    lastSetupModalProps = props;
    return (
      <div data-testid="setup-modal" data-open={props.open ? 'true' : 'false'}>
        <button data-testid="setup-close" onClick={() => (props.onClose as () => void)?.()}>
          close
        </button>
        <button data-testid="setup-done" onClick={() => (props.onDone as () => void)?.()}>
          done
        </button>
      </div>
    );
  },
}));

const mockParseCustomProviderParams = vi.fn((_params: unknown): unknown => null);
vi.mock('../../src/services/routing-params.js', () => ({
  parseCustomProviderParams: (params: unknown) => mockParseCustomProviderParams(params),
  parseProviderDeepLink: () => null,
}));

// The empty-providers state belongs to another area; only its copy matters here.
vi.mock('../../src/components/NoConnectionsPrompt.jsx', () => ({
  default: () => <div>No providers connected</div>,
}));

// Component / section mocks — keep them minimal so we exercise Routing.tsx logic.
let lastModalsProps: Record<string, unknown> | null = null;
vi.mock('../../src/components/RoutingModals.js', () => ({
  default: (props: Record<string, unknown>) => {
    lastModalsProps = props;
    return (
      <div data-testid="modals">
        <button
          data-testid="modal-trigger-override"
          onClick={() =>
            (props.onOverride as (id: string, m: string, p: string, a?: string) => void)(
              'default',
              'gpt-4o',
              'openai',
              'api_key',
            )
          }
        >
          override
        </button>
        <button
          data-testid="modal-trigger-get-tier"
          onClick={() => (props.getTier as (id: string) => unknown)('default')}
        >
          get-tier
        </button>
        <button
          data-testid="modal-trigger-add-fallback"
          onClick={() =>
            (props.onAddFallback as (id: string, m: string, p: string, a?: string) => void)(
              'default',
              'fb-new',
              'openai',
              'api_key',
            )
          }
        >
          add-fallback
        </button>
        <button
          data-testid="modal-trigger-provider-update"
          onClick={() => (props.onProviderUpdate as () => Promise<void>)?.()}
        >
          provider-update
        </button>
        <button
          data-testid="modal-trigger-provider-poll"
          onClick={() => (props.onProviderPoll as () => Promise<void>)?.()}
        >
          provider-poll
        </button>
        <button
          data-testid="modal-trigger-provider-close"
          onClick={() => (props.onProviderModalClose as () => void)()}
        >
          provider-close
        </button>
        <button
          data-testid="modal-trigger-instruction-close"
          onClick={() => (props.onInstructionClose as () => void)()}
        >
          instruction-close
        </button>
        <button
          data-testid="modal-trigger-fallback-close"
          onClick={() => (props.onFallbackPickerClose as () => void)()}
        >
          fallback-close
        </button>
      </div>
    );
  },
}));

// The routing page renders the `auto` chain card leading the virtual models grid.
let autoCardProps: Record<string, any> | null = null;
vi.mock('../../src/pages/AutoChainCard.js', () => ({
  default: (props: Record<string, unknown>) => {
    autoCardProps = props;
    return <div data-testid="auto-card" />;
  },
}));

vi.mock('../../src/components/ResponseModeModal.js', () => ({
  default: (props: Record<string, unknown>) => {
    return (
      <div data-testid="response-mode-modal">
        <button
          data-testid="response-mode-modal-change"
          onClick={() => (props.onResponseModeChange as (m: string) => void)('stream')}
        >
          change
        </button>
        <button
          data-testid="response-mode-modal-buffered"
          onClick={() => (props.onResponseModeChange as (m: string) => void)('buffered')}
        >
          buffered
        </button>
        <button
          data-testid="response-mode-modal-close"
          onClick={() => (props.onClose as () => void)()}
        >
          close
        </button>
        <button
          data-testid="response-mode-modal-replace"
          onClick={() => (props.onReplace as (tierId: string) => void)('default')}
        >
          replace
        </button>
      </div>
    );
  },
}));

vi.mock('../../src/pages/RoutingPanels.js', () => ({
  RoutingLoadingSkeleton: () => <div data-testid="loading-skeleton" />,
  ActiveProviderIcons: () => <div data-testid="active-providers" />,
}));

const mockActionGetTier = vi.fn();
const mockActionHandleOverride = vi.fn();
const mockActionHandleResetAll = vi.fn();
const mockActionHandleReset = vi.fn();
const mockActionHandleAddFallback = vi.fn();
const mockActionHandleFallbackUpdate = vi.fn();
vi.mock('../../src/pages/RoutingActions.js', () => ({
  useRoutingActions: () => ({
    changingTier: null,
    resettingAll: false,
    resettingTier: null,
    addingFallback: null,
    getTier: (...args: unknown[]) => mockActionGetTier(...args),
    getFallbacksFor: () => [],
    handleOverride: (...args: unknown[]) => mockActionHandleOverride(...args),
    handleResetAll: (...args: unknown[]) => mockActionHandleResetAll(...args),
    handleReset: (...args: unknown[]) => mockActionHandleReset(...args),
    handleAddFallback: (...args: unknown[]) => mockActionHandleAddFallback(...args),
    handleFallbackUpdate: (...args: unknown[]) => mockActionHandleFallbackUpdate(...args),
  }),
}));

import Routing from '../../src/pages/Routing';

/** Prints the current search string so tests can see URL param changes. */
function LocationProbe() {
  const location = useRouterLocation();
  return <div data-testid="location-search">{location.search}</div>;
}

function renderRouting(state?: unknown, search = '') {
  return render(
    <MemoryRouter initialEntries={[{ pathname: '/harnesses/demo/routing', search, state }]}>
      <Routing />
      <LocationProbe />
    </MemoryRouter>,
  );
}

const baseProvider = {
  id: 'p1',
  provider: 'openai',
  auth_type: 'api_key' as const,
  is_active: true,
  has_api_key: true,
  connected_at: '2025-01-01',
};

beforeEach(() => {
  vi.clearAllMocks();
  lastModalsProps = null;
  lastSetupModalProps = null;
  localStorage.clear();
  mockIsRecentlyCreated.mockReturnValue(false);
  mockIsSetupPending.mockReturnValue(false);
  mockParseCustomProviderParams.mockReturnValue(null);
  mockGetTierAssignments.mockResolvedValue([]);
  mockGetAvailableModels.mockResolvedValue([]);
  mockGetProviders.mockResolvedValue([baseProvider]);
  mockGetCustomProviders.mockResolvedValue([]);
  mockGetEnabledProviders.mockResolvedValue({ enabled: ['p1'] });
  mockGetPricingHealth.mockResolvedValue({ model_count: 100, last_fetched_at: '2025-01-01' });
  mockSetTierResponseMode.mockImplementation(
    (_agent: string, tier: string, response_mode: 'stream' | 'buffered') =>
      Promise.resolve({ tier, response_mode }),
  );
  mockListModelParams.mockResolvedValue([]);
});

describe('Routing page', () => {
  it('renders the routing content without a duplicate page heading', async () => {
    // The standalone routing description paragraph was removed when the page
    // moved under the agent-detail tabbed shell. The routing surface still
    // renders, and (as before) must not introduce its own <h1> page heading.
    const { container } = renderRouting();
    await waitFor(() => {
      expect(screen.getByTestId('auto-card')).toBeDefined();
    });
    expect(container.querySelector('h1')).toBeNull();
  });

  it('renders the virtual models section and the create button in the toolbar', async () => {
    const { container } = renderRouting();
    await waitFor(() => {
      expect(mockListVirtualModels).toHaveBeenCalledWith('demo');
    });
    const create = container.querySelector('.routing-create-virtual-model') as HTMLButtonElement;
    expect(create.textContent).toContain('Create virtual model');
    expect(screen.queryByText('Create custom tier')).toBeNull();
  });

  it('renders the empty providers state when no providers are connected', async () => {
    mockGetProviders.mockResolvedValue([]);
    renderRouting();
    await waitFor(() => {
      expect(screen.getByText('No providers connected')).toBeDefined();
    });
  });

  it('passes only enabled providers into the model picker path', async () => {
    mockGetProviders.mockResolvedValue([
      baseProvider,
      {
        id: 'p2',
        provider: 'anthropic',
        auth_type: 'subscription',
        is_active: true,
        has_api_key: false,
        connected_at: '2025-01-01',
      },
    ]);
    mockGetEnabledProviders.mockResolvedValue({ enabled: ['p1'] });
    renderRouting();

    await waitFor(() => {
      expect(screen.getByTestId('auto-card')).toBeDefined();
    });

    const pickerProviders = lastModalsProps!.connectedProviders as (typeof baseProvider)[];
    expect(pickerProviders.map((provider) => provider.id)).toEqual(['p1']);
  });

  it('shows the Refresh models button when at least one provider is active', async () => {
    renderRouting();
    await waitFor(() => {
      expect(screen.getByText('Refresh models')).toBeDefined();
    });
  });

  it('invokes refreshModels when the Refresh button is clicked', async () => {
    mockRefreshModels.mockResolvedValue({ ok: true });
    renderRouting();
    await waitFor(() => {
      expect(screen.getByText('Refresh models')).toBeDefined();
    });
    fireEvent.click(screen.getByText('Refresh models'));
    await waitFor(() => {
      expect(mockRefreshModels).toHaveBeenCalledWith('demo');
      expect(mockToastSuccess).toHaveBeenCalledWith('Models refreshed');
    });
  });

  it('toasts an error when refresh fails', async () => {
    mockRefreshModels.mockRejectedValue(new Error('boom'));
    renderRouting();
    await waitFor(() => {
      expect(screen.getByText('Refresh models')).toBeDefined();
    });
    fireEvent.click(screen.getByText('Refresh models'));
    await waitFor(() => {
      expect(mockToastError).toHaveBeenCalledWith('Failed to refresh models');
    });
  });

  it('shows a pricing warning toast when model_count is 0', async () => {
    mockGetPricingHealth.mockResolvedValue({ model_count: 0, last_fetched_at: null });
    renderRouting();
    await waitFor(() => {
      expect(mockToastWarning).toHaveBeenCalledWith(
        'Model pricing data is unavailable. Model cost details may be incomplete.',
      );
    });
    expect(screen.queryByText(/Pricing catalog is empty/)).toBeNull();
    expect(screen.queryByText(/openrouter/i)).toBeNull();
  });

  it('explains the empty pricing data when catalog sync is turned off', async () => {
    mockGetPricingHealth.mockResolvedValue({
      model_count: 0,
      last_fetched_at: null,
      sync_enabled: false,
    });
    renderRouting();
    await waitFor(() => {
      expect(mockToastWarning).toHaveBeenCalledWith(
        'Model pricing data is unavailable because catalog sync is turned off (THINKER_CATALOG_SYNC). Model cost details may be incomplete.',
      );
    });
  });

  it('keeps the generic pricing warning when catalog sync is on', async () => {
    mockGetPricingHealth.mockResolvedValue({
      model_count: 0,
      last_fetched_at: null,
      sync_enabled: true,
    });
    renderRouting();
    await waitFor(() => {
      expect(mockToastWarning).toHaveBeenCalledWith(
        'Model pricing data is unavailable. Model cost details may be incomplete.',
      );
    });
  });

  it('does not show a pricing warning when pricing data is loaded', async () => {
    renderRouting();
    await waitFor(() => {
      expect(mockGetPricingHealth).toHaveBeenCalled();
    });
    expect(mockToastWarning).not.toHaveBeenCalled();
  });

  async function openResponseModeModal(container: HTMLElement) {
    await waitFor(() => {
      expect(container.querySelector('.response-mode-btn')).not.toBeNull();
    });
    fireEvent.click(container.querySelector('.response-mode-btn') as HTMLButtonElement);
    await waitFor(() => {
      expect(screen.getByTestId('response-mode-modal')).toBeDefined();
    });
  }

  it('shows buffered copy when default response mode is set back to buffered', async () => {
    const { container } = renderRouting();
    await openResponseModeModal(container);
    fireEvent.click(screen.getByTestId('response-mode-modal-buffered'));
    await waitFor(() => {
      expect(mockSetTierResponseMode).toHaveBeenCalledWith('demo', 'default', 'buffered');
      expect(mockToastSuccess).toHaveBeenCalledWith('Buffered response mode enabled');
    });
  });

  it('toasts the API error when default response mode update fails', async () => {
    mockSetTierResponseMode.mockRejectedValue(new Error('response boom'));
    const { container } = renderRouting();
    await openResponseModeModal(container);
    fireEvent.click(screen.getByTestId('response-mode-modal-change'));
    await waitFor(() => {
      expect(mockToastError).toHaveBeenCalledWith('response boom');
    });
  });

  it('provides a lightweight onProviderPoll that only refetches providers', async () => {
    renderRouting();
    await waitFor(() => {
      expect(screen.getByTestId('modal-trigger-provider-poll')).toBeDefined();
    });
    fireEvent.click(screen.getByTestId('modal-trigger-provider-poll'));
    await waitFor(() => {
      expect(mockGetProviders).toHaveBeenCalled();
    });
  });

  it('renders the loading skeleton while connectedProviders is loading', () => {
    mockGetProviders.mockReturnValue(new Promise(() => {})); // never resolves
    renderRouting();
    expect(screen.queryByTestId('loading-skeleton')).not.toBeNull();
  });

  it('calls refetchAll on provider update from the modals', async () => {
    renderRouting();
    await waitFor(() => {
      expect(screen.getByTestId('modal-trigger-provider-update')).toBeDefined();
    });
    fireEvent.click(screen.getByTestId('modal-trigger-provider-update'));
    await waitFor(() => {
      // refetchAll triggers all six fetchers — at least getProviders gets called again
      expect(mockGetProviders).toHaveBeenCalledTimes(2);
    });
  });

  it('keeps the routing page mounted when model refresh completes after a selection', async () => {
    let resolveProviderRefresh!: (providers: (typeof baseProvider)[]) => void;
    mockGetProviders.mockResolvedValueOnce([baseProvider]).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveProviderRefresh = resolve;
        }),
    );

    const { container } = renderRouting();
    await openResponseModeModal(container);
    fireEvent.click(screen.getByTestId('response-mode-modal-replace'));
    await waitFor(() => {
      expect(lastModalsProps?.dropdownTier).toBe('default');
    });
    fireEvent.click(screen.getByTestId('modal-trigger-override'));
    await waitFor(() => {
      expect(lastModalsProps?.dropdownTier).toBeNull();
    });

    fireEvent.click(screen.getByTestId('modal-trigger-provider-update'));
    await waitFor(() => {
      expect(mockGetProviders).toHaveBeenCalledTimes(2);
    });

    expect(screen.queryByTestId('loading-skeleton')).toBeNull();
    expect(screen.getByTestId('auto-card')).toBeDefined();

    resolveProviderRefresh([baseProvider]);
  });

  it('opens the dropdown picker for the tier the response mode modal asks to replace', async () => {
    const { container } = renderRouting();
    await openResponseModeModal(container);
    fireEvent.click(screen.getByTestId('response-mode-modal-replace'));
    await waitFor(() => {
      expect(lastModalsProps?.dropdownTier).toBe('default');
    });
  });

  it('auto-opens the provider modal when location.state.openProviders is set', async () => {
    renderRouting({ openProviders: true });
    await waitFor(() => {
      // The provider modal's prop reaches lastModalsProps when showProviderModal()=true
      expect(lastModalsProps).not.toBeNull();
    });
  });

  it('clears the dropdown tier when the modals trigger an override', async () => {
    const { container } = renderRouting();
    await openResponseModeModal(container);
    // Open the dropdown first via the response mode modal's replace action.
    fireEvent.click(screen.getByTestId('response-mode-modal-replace'));
    await waitFor(() => {
      expect(lastModalsProps?.dropdownTier).toBe('default');
    });
    // Then trigger an override — Routing.tsx wraps actions.handleOverride and
    // resets the dropdown tier in the same call.
    fireEvent.click(screen.getByTestId('modal-trigger-override'));
    await waitFor(() => {
      // dropdownTier signal cleared back to null.
      expect(lastModalsProps?.dropdownTier).toBeNull();
      // actions.handleOverride was invoked with the args from the modal trigger.
      expect(mockActionHandleOverride).toHaveBeenCalledWith(
        'default',
        'gpt-4o',
        'openai',
        'api_key',
      );
    });
  });

  it('calls actions.handleAddFallback when modals add a fallback', async () => {
    renderRouting();
    await waitFor(() => {
      expect(screen.getByTestId('modal-trigger-add-fallback')).toBeDefined();
    });
    fireEvent.click(screen.getByTestId('modal-trigger-add-fallback'));
    // The default-tier path delegates to actions.handleAddFallback.
    await waitFor(() => {
      expect(mockActionHandleAddFallback).toHaveBeenCalledWith(
        'default',
        'fb-new',
        'openai',
        'api_key',
      );
    });
  });

  it('clears prefill search params when closing the provider modal with prefill present', async () => {
    // The params parser returns a truthy prefill for THIS test so the close
    // handler hits the setSearchParams branch.
    mockParseCustomProviderParams.mockReturnValue({ name: 'X', baseUrl: 'https://x' });
    renderRouting(
      undefined,
      '?provider=custom&name=X&baseUrl=https%3A%2F%2Fx&apiKey=k&models=m&tab=1',
    );
    await waitFor(() => {
      expect(lastModalsProps).not.toBeNull();
    });
    expect(lastModalsProps?.showProviderModal).toBe(true);
    fireEvent.click(screen.getByTestId('modal-trigger-provider-close'));
    await waitFor(() => {
      expect(screen.getByTestId('location-search').textContent).toBe('?tab=1');
    });
  });

  it('getTier returns the generalist assignment when one exists', async () => {
    const generalist = { tier: 'default', response_mode: 'buffered' as const };
    mockActionGetTier.mockReturnValue(generalist);
    renderRouting();
    await waitFor(() => {
      expect(screen.getByTestId('modal-trigger-get-tier')).toBeDefined();
    });
    mockActionGetTier.mockClear();
    fireEvent.click(screen.getByTestId('modal-trigger-get-tier'));
    // The modal-side getTier delegates to actions.getTier('default').
    expect(mockActionGetTier).toHaveBeenCalledWith('default');
    // Outer getTier returns the assignment verbatim.
    expect((lastModalsProps?.getTier as (id: string) => unknown)('default')).toBe(generalist);
  });

  // Verify the per-model params wiring. The auto card mock exposes the
  // setModelParams / getModelParams handlers handed down by Routing.tsx; the
  // assertions confirm those calls reach the /model-params endpoint and that
  // the local cache updates without a refetch.
  type ParamsSetter = (
    scope: string,
    provider: string,
    authType: string,
    model: string,
    p: { thinking: { type: 'enabled' | 'disabled' } } | null,
  ) => Promise<unknown>;
  type ParamsGetter = (
    scope: string,
    provider: string,
    authType: string,
    model: string,
  ) => { thinking?: { type: 'enabled' | 'disabled' } } | null;

  it('setModelParams on the auto card calls the new endpoint and updates the cache', async () => {
    // Seed the cache with a stale row for the same route + a sibling row for
    // a different route so the de-dupe filter both removes the match (lines
    // covering provider/authType/model comparison) and keeps the non-match.
    mockListModelParams.mockResolvedValue([
      {
        scope: 'tier:default',
        provider: 'DeepSeek',
        authType: 'api_key',
        model: 'deepseek-v4',
        params: { thinking: { type: 'enabled' } },
      },
      {
        scope: 'tier:default',
        provider: 'openai',
        authType: 'api_key',
        model: 'gpt-4o',
        params: { thinking: { type: 'enabled' } },
      },
    ]);
    mockSetModelParams.mockResolvedValue({
      scope: 'tier:default',
      provider: 'deepseek',
      authType: 'api_key',
      model: 'deepseek-v4',
      params: { thinking: { type: 'disabled' } },
    });
    renderRouting();
    await waitFor(() => {
      expect(
        (autoCardProps?.getModelParams as ParamsGetter | undefined)?.(
          'tier:default',
          'openai',
          'api_key',
          'gpt-4o',
        ),
      ).toEqual({ thinking: { type: 'enabled' } });
    });
    await act(async () => {
      await (autoCardProps!.setModelParams as ParamsSetter)(
        'tier:default',
        'deepseek',
        'api_key',
        'deepseek-v4',
        { thinking: { type: 'disabled' } },
      );
    });
    expect(mockSetModelParams).toHaveBeenCalledWith('demo', {
      scope: 'tier:default',
      provider: 'deepseek',
      authType: 'api_key',
      model: 'deepseek-v4',
      params: { thinking: { type: 'disabled' } },
    });
    await waitFor(() => {
      const get = autoCardProps!.getModelParams as ParamsGetter;
      // The stale row for the same route is replaced by the saved one...
      expect(get('tier:default', 'deepseek', 'api_key', 'deepseek-v4')).toEqual({
        thinking: { type: 'disabled' },
      });
      // ...and the sibling row is kept.
      expect(get('tier:default', 'openai', 'api_key', 'gpt-4o')).toEqual({
        thinking: { type: 'enabled' },
      });
    });
  });

  it('setModelParams with null deletes via the new endpoint', async () => {
    // Seed two rows so the delete-path filter callback both excludes the
    // match (case-insensitive provider compare) and retains the sibling.
    mockListModelParams.mockResolvedValue([
      {
        scope: 'tier:default',
        provider: 'DeepSeek',
        authType: 'api_key',
        model: 'deepseek-v4',
        params: { thinking: { type: 'disabled' } },
      },
      {
        scope: 'tier:default',
        provider: 'anthropic',
        authType: 'api_key',
        model: 'claude-3-5-sonnet',
        params: { thinking: { type: 'disabled' } },
      },
    ]);
    mockDeleteModelParams.mockResolvedValue({ ok: true });
    renderRouting();
    await waitFor(() => {
      expect(
        (autoCardProps?.getModelParams as ParamsGetter | undefined)?.(
          'tier:default',
          'anthropic',
          'api_key',
          'claude-3-5-sonnet',
        ),
      ).toEqual({ thinking: { type: 'disabled' } });
    });
    await act(async () => {
      await (autoCardProps!.setModelParams as ParamsSetter)(
        'tier:default',
        'deepseek',
        'api_key',
        'deepseek-v4',
        null,
      );
    });
    expect(mockDeleteModelParams).toHaveBeenCalledWith('demo', {
      scope: 'tier:default',
      provider: 'deepseek',
      authType: 'api_key',
      model: 'deepseek-v4',
    });
    await waitFor(() => {
      const get = autoCardProps!.getModelParams as ParamsGetter;
      expect(get('tier:default', 'deepseek', 'api_key', 'deepseek-v4')).toBeNull();
      expect(get('tier:default', 'anthropic', 'api_key', 'claude-3-5-sonnet')).toEqual({
        thinking: { type: 'disabled' },
      });
    });
  });

  it('getModelParams reads the shared cache without a fetch per surface', async () => {
    const saved = { thinking: { type: 'disabled' as const } };
    mockListModelParams.mockResolvedValue([
      {
        scope: 'tier:default',
        provider: 'deepseek',
        authType: 'api_key' as const,
        model: 'deepseek-v4',
        params: saved,
      },
    ]);
    renderRouting();
    await waitFor(() => {
      expect(
        (autoCardProps?.getModelParams as ParamsGetter | undefined)?.(
          'tier:default',
          'deepseek',
          'api_key',
          'deepseek-v4',
        ),
      ).toEqual(saved);
    });
    // listModelParams is called exactly once on mount, not per surface.
    expect(mockListModelParams).toHaveBeenCalledTimes(1);
    expect(mockListModelParams).toHaveBeenCalledWith('demo');
    // A different scope misses the cache.
    expect(
      (autoCardProps!.getModelParams as ParamsGetter)(
        'virtual:x',
        'deepseek',
        'api_key',
        'deepseek-v4',
      ),
    ).toBeNull();
    expect(mockSetModelParams).not.toHaveBeenCalled();
    expect(mockDeleteModelParams).not.toHaveBeenCalled();
  });

  it('renders the response mode button in the routing toolbar', async () => {
    // The response-mode button sits in the toolbar row (rendered once providers exist).
    const { container } = renderRouting();
    await waitFor(() => {
      expect(container.querySelector('.response-mode-btn')).not.toBeNull();
    });
    const btn = container.querySelector('.response-mode-btn');
    expect(btn?.textContent).toContain('Response mode');
  });

  it('opens the ResponseModeModal when clicking the response mode button', async () => {
    const { container } = renderRouting();
    await waitFor(() => {
      expect(container.querySelector('.response-mode-btn')).not.toBeNull();
    });
    fireEvent.click(container.querySelector('.response-mode-btn') as HTMLButtonElement);
    await waitFor(() => {
      expect(screen.getByTestId('response-mode-modal')).toBeDefined();
    });
  });

  it('closes the ResponseModeModal via onClose', async () => {
    const { container } = renderRouting();
    await waitFor(() => {
      expect(container.querySelector('.response-mode-btn')).not.toBeNull();
    });
    fireEvent.click(container.querySelector('.response-mode-btn') as HTMLButtonElement);
    await waitFor(() => {
      expect(screen.getByTestId('response-mode-modal')).toBeDefined();
    });
    fireEvent.click(screen.getByTestId('response-mode-modal-close'));
    await waitFor(() => {
      expect(screen.queryByTestId('response-mode-modal')).toBeNull();
    });
  });

  it('calls onReplace on the ResponseModeModal which closes it and opens dropdown', async () => {
    const { container } = renderRouting();
    await waitFor(() => {
      expect(container.querySelector('.response-mode-btn')).not.toBeNull();
    });
    fireEvent.click(container.querySelector('.response-mode-btn') as HTMLButtonElement);
    await waitFor(() => {
      expect(screen.getByTestId('response-mode-modal')).toBeDefined();
    });
    fireEvent.click(screen.getByTestId('response-mode-modal-replace'));
    // Modal closes, dropdown tier is set to 'default'
    await waitFor(() => {
      expect(screen.queryByTestId('response-mode-modal')).toBeNull();
      expect(lastModalsProps?.dropdownTier).toBe('default');
    });
  });

  it('fires onResponseModeChange on the ResponseModeModal which calls handleDefaultResponseModeChange', async () => {
    const { container } = renderRouting();
    await waitFor(() => {
      expect(container.querySelector('.response-mode-btn')).not.toBeNull();
    });
    fireEvent.click(container.querySelector('.response-mode-btn') as HTMLButtonElement);
    await waitFor(() => {
      expect(screen.getByTestId('response-mode-modal')).toBeDefined();
    });
    fireEvent.click(screen.getByTestId('response-mode-modal-change'));
    await waitFor(() => {
      expect(mockSetTierResponseMode).toHaveBeenCalledTimes(1);
      expect(mockSetTierResponseMode).toHaveBeenCalledWith('demo', 'default', 'stream');
      expect(mockToastSuccess).toHaveBeenCalledWith('Streaming response mode enabled');
    });
  });

  describe('setup modal', () => {
    it('opens the SetupModal for a freshly-created agent and wires its handlers', async () => {
      mockIsRecentlyCreated.mockReturnValue(true);
      renderRouting();
      await waitFor(() => {
        expect(screen.getByTestId('setup-modal')).toBeDefined();
      });
      // (a) Recently-created agent → modal opens.
      expect(screen.getByTestId('setup-modal').getAttribute('data-open')).toBe('true');
      expect(mockIsRecentlyCreated).toHaveBeenCalledWith('demo');

      // (b) onDone marks the agent as completed, clears pending, closes the modal.
      fireEvent.click(screen.getByTestId('setup-done'));
      await waitFor(() => {
        expect(localStorage.getItem('setup_completed_demo')).toBe('1');
        expect(lastSetupModalProps?.open as boolean).toBe(false);
      });
      expect(mockClearSetupPending).toHaveBeenCalledWith('demo');
      expect(screen.getByTestId('setup-modal').getAttribute('data-open')).toBe('false');
    });

    it('opens the SetupModal when setup is pending (survives a refresh)', async () => {
      // Refresh-simulated mount: the in-memory recently-created flag is gone,
      // but the persistent pending flag is still set → modal must reopen.
      mockIsRecentlyCreated.mockReturnValue(false);
      mockIsSetupPending.mockReturnValue(true);
      renderRouting();
      await waitFor(() => {
        expect(screen.getByTestId('setup-modal').getAttribute('data-open')).toBe('true');
      });
      expect(mockIsSetupPending).toHaveBeenCalledWith('demo');
    });

    it('keeps the SetupModal closed when pending but already dismissed', async () => {
      mockIsSetupPending.mockReturnValue(true);
      localStorage.setItem('setup_dismissed_demo', '1');
      renderRouting();
      await waitFor(() => {
        expect(screen.getByTestId('setup-modal')).toBeDefined();
      });
      expect(screen.getByTestId('setup-modal').getAttribute('data-open')).toBe('false');
    });

    it('keeps the SetupModal closed when pending but already completed', async () => {
      mockIsSetupPending.mockReturnValue(true);
      localStorage.setItem('setup_completed_demo', '1');
      renderRouting();
      await waitFor(() => {
        expect(screen.getByTestId('setup-modal')).toBeDefined();
      });
      expect(screen.getByTestId('setup-modal').getAttribute('data-open')).toBe('false');
    });

    it('marks the agent dismissed, clears pending, and closes when onClose fires', async () => {
      mockIsRecentlyCreated.mockReturnValue(true);
      renderRouting();
      await waitFor(() => {
        expect(screen.getByTestId('setup-modal').getAttribute('data-open')).toBe('true');
      });
      // (c) onClose sets the dismissed flag, clears pending, and closes the modal.
      fireEvent.click(screen.getByTestId('setup-close'));
      await waitFor(() => {
        expect(localStorage.getItem('setup_dismissed_demo')).toBe('1');
        expect(screen.getByTestId('setup-modal').getAttribute('data-open')).toBe('false');
      });
      expect(mockClearSetupPending).toHaveBeenCalledWith('demo');
    });

    it('keeps the SetupModal closed for an agent that is neither recent nor pending', async () => {
      mockIsRecentlyCreated.mockReturnValue(false);
      mockIsSetupPending.mockReturnValue(false);
      renderRouting();
      await waitFor(() => {
        expect(screen.getByTestId('setup-modal')).toBeDefined();
      });
      expect(screen.getByTestId('setup-modal').getAttribute('data-open')).toBe('false');
    });
  });

  describe('unified view', () => {
    it('renders the auto card in the virtual models grid, without tabs or footer', async () => {
      const { container } = renderRouting();
      await waitFor(() => {
        expect(screen.getByTestId('auto-card')).toBeDefined();
      });
      expect(screen.queryByRole('tablist')).toBeNull();
      expect(
        container.querySelector('.virtual-model-list [data-testid="auto-card"]'),
      ).not.toBeNull();
      expect(screen.queryByText('Reset all to auto')).toBeNull();
      expect(screen.queryByText('How routing works')).toBeNull();
      expect(screen.queryByText('Setup instructions')).toBeNull();
    });

    it('hands the auto card a tier reload', async () => {
      renderRouting();
      await waitFor(() => {
        expect(autoCardProps).not.toBeNull();
      });
      expect(autoCardProps!.agentName).toBeTruthy();
      const calls = mockGetTierAssignments.mock.calls.length;
      await act(async () => {
        await autoCardProps!.reloadTiers();
      });
      expect(mockGetTierAssignments.mock.calls.length).toBeGreaterThan(calls);
    });
  });
});
