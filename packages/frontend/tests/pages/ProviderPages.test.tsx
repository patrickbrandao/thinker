import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockGetGlobalProviders = vi.fn();
const mockGetAgents = vi.fn();
const mockGetAgentProviders = vi.fn();
const mockGetCustomProviders = vi.fn();
const mockGetPlaygroundAgent = vi.fn();
const mockProviderSelectContent = vi.fn();

const mockNavigate = vi.fn();
vi.mock('react-router', async (orig) => ({
  ...(await orig<typeof import('react-router')>()),
  useNavigate: () => mockNavigate,
}));

vi.mock('../../src/services/api/playground.js', () => ({
  getPlaygroundAgent: (...args: unknown[]) => mockGetPlaygroundAgent(...args),
}));

function Where() {
  const { search } = useLocation();
  return <div data-testid="where">{search}</div>;
}

const renderPage = (node: ReactNode, path = '/providers') =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route
          path="/providers"
          element={
            <>
              {node}
              <Where />
            </>
          }
        />
      </Routes>
    </MemoryRouter>,
  );

vi.mock('../../src/components/ProviderSelectContent.jsx', () => ({
  default: (props: Record<string, unknown>) => {
    mockProviderSelectContent(props);
    return (
      <div data-testid="new-connection-flow">
        <button onClick={() => (props.onUpdate as () => Promise<void>)()}>update</button>
        <button onClick={() => (props.onClose as () => void)()}>close</button>
      </div>
    );
  },
}));

const mockCustomProviderForm = vi.fn();
vi.mock('../../src/components/CustomProviderForm.jsx', () => ({
  default: (props: Record<string, unknown>) => {
    mockCustomProviderForm(props);
    return (
      <div data-testid="custom-provider-form">
        Custom provider form
        <button onClick={() => (props.onCreated as () => void)()}>created</button>
        <button onClick={() => (props.onBack as () => void)()}>back</button>
      </div>
    );
  },
}));

vi.mock('../../src/components/ProviderIcon.jsx', () => ({
  providerIcon: (providerId: string) =>
    providerId === 'openai' ? <span data-testid="provider-icon" /> : null,
}));

vi.mock('../../src/services/providers.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/services/providers.js')>()),
  PROVIDERS: [
    { id: 'openai', name: 'OpenAI', supportsSubscription: true },
    { id: 'anthropic', name: 'Anthropic', supportsSubscription: true },
    {
      id: 'gemini',
      name: 'Google',
      supportsSubscription: true,
      subscriptionClosedNote: 'No new Google sign-ins.',
    },
    { id: 'groq', name: 'Groq' },
    { id: 'ollama', name: 'Ollama', localOnly: true },
  ],
  LOCAL_PROVIDERS: [{ id: 'ollama', name: 'Ollama', localOnly: true }],
}));

vi.mock('../../src/services/formatters.js', () => ({
  customProviderColor: () => '#654321',
  formatNumber: (value: number) => String(value),
  formatCost: (value: number) => `$${value.toFixed(2)}`,
  formatTimeAgo: () => 'recently',
}));

const mockGetProviderUsage = vi.fn();
// Use the real mergeUsage so the merge logic stays under test through the page.
vi.mock('../../src/services/api/providers.js', async () => {
  const actual = await vi.importActual<typeof import('../../src/services/api/providers')>(
    '../../src/services/api/providers',
  );
  return {
    getProviders: (...args: unknown[]) => mockGetGlobalProviders(...args),
    getProviderUsage: (...args: unknown[]) => mockGetProviderUsage(...args),
    mergeUsage: actual.mergeUsage,
    connectionUsage: actual.connectionUsage,
  };
});

vi.mock('../../src/services/api.js', () => ({
  getAgents: (...args: unknown[]) => mockGetAgents(...args),
  getProviders: (...args: unknown[]) => mockGetAgentProviders(...args),
  getCustomProviders: (...args: unknown[]) => mockGetCustomProviders(...args),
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
  getPerProviderReliability: () => Promise.resolve([]),
}));

// SSE ping signals drive the usage resource's deps; stub them with idle
// signals so the page mounts without a live EventSource under jsdom.
vi.mock('../../src/services/sse.js', async () => {
  const { signal } = await import('../../src/lib/signal');
  return { messagePing: signal(0), analyticsPing: signal(0), routingPing: signal(0) };
});

const mockRenameProviderKey = vi.fn();
vi.mock('../../src/services/api/routing.js', () => ({
  renameProviderKey: (...args: unknown[]) => mockRenameProviderKey(...args),
}));

// Sparkline is excluded from coverage and renders a real <canvas>-backed chart;
// stub it so the rename/usage rows render deterministically under jsdom.
vi.mock('../../src/components/Sparkline.jsx', () => ({
  default: (props: { data?: number[] }) => (
    <span data-testid="sparkline">{props.data?.length ?? 0}</span>
  ),
}));

const mockToastSuccess = vi.fn();
vi.mock('../../src/services/toast-store.js', () => ({
  toast: {
    success: (...args: unknown[]) => mockToastSuccess(...args),
    error: vi.fn(),
    warning: vi.fn(),
  },
}));

import Subscriptions from '../../src/pages/providers/Subscriptions';
import SubscriptionsAdd from '../../src/pages/providers/SubscriptionsAdd';
import Byok from '../../src/pages/providers/Byok';
import ByokAdd from '../../src/pages/providers/ByokAdd';
import ProviderConnectionsPage from '../../src/pages/providers/ProviderConnectionsPage';
import LocalProviders from '../../src/pages/providers/Local';
import LocalAdd from '../../src/pages/providers/LocalAdd';

/** Connections and catalog stacked, as the other provider pages render. */
const ByokBoth = () => <ProviderConnectionsPage kind="byok" />;
const SubscriptionsBoth = () => <ProviderConnectionsPage kind="subscriptions" />;

/** The catalog's provider-type cards (or list rows): each is an "Add <name>"
 * button. Excludes the page toolbar's "Add provider" / "Add custom provider". */
const addCards = () =>
  screen.getAllByRole('button', { name: /^Add (?!provider$|custom provider$)/ });

const connection = (id: string, label: string, active = true) => ({
  id,
  label,
  key_prefix: null,
  priority: 0,
  connected_at: '2026-01-01',
  models_fetched_at: null,
  cached_model_count: 3,
  is_active: active,
});

const globalProvidersResponse = {
  providers: [
    {
      provider: 'openai',
      auth_type: 'subscription',
      connection_count: 1,
      connections: [connection('sub-openai', 'ChatGPT')],
      total_models: 3,
      consumption_tokens: 42,
      consumption_messages: 2,
      consumption_cost: 0,
      last_used_at: '2026-06-01T00:00:00Z',
      sparkline_7d: [],
    },
    {
      provider: 'custom:cp-1',
      auth_type: 'api_key',
      connection_count: 1,
      connections: [connection('key-custom', 'Production', false)],
      total_models: 2,
      consumption_tokens: 7,
      consumption_messages: 1,
      consumption_cost: 0,
      last_used_at: null,
      sparkline_7d: [],
    },
    {
      provider: 'ollama',
      auth_type: 'local',
      connection_count: 1,
      connections: [connection('local-ollama', 'Default')],
      total_models: 5,
      consumption_tokens: 9,
      consumption_messages: 1,
      consumption_cost: 0,
      last_used_at: null,
      sparkline_7d: [],
    },
  ],
  model_counts: { openai: 10, groq: 4, ollama: 5 },
};

describe('provider pages', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // No Playground agent unless a case provides one.
    mockGetPlaygroundAgent.mockRejectedValue(new Error('no playground'));
    mockRenameProviderKey.mockResolvedValue(undefined);
    mockGetGlobalProviders.mockResolvedValue(globalProvidersResponse);
    // The usage endpoint returns the per-(provider, auth_type) stats that the
    // page merges into config. Derive it from the same fixture so the existing
    // usage assertions still hold.
    mockGetProviderUsage.mockResolvedValue({
      providers: globalProvidersResponse.providers.map((p) => ({
        provider: p.provider,
        auth_type: p.auth_type,
        key_label: 'Default',
        consumption_tokens: p.consumption_tokens,
        consumption_messages: p.consumption_messages,
        consumption_cost: p.consumption_cost,
        attempts_30d: p.auth_type === 'subscription' ? 129 : 188,
        succeeded_30d: p.auth_type === 'subscription' ? 119 : 148,
        last_used_at: p.last_used_at,
        sparkline_7d: p.sparkline_7d,
      })),
    });
    mockGetAgents.mockResolvedValue({ agents: [{ agent_name: 'demo-agent' }] });
    mockGetAgentProviders.mockResolvedValue([{ id: 'route-provider' }]);
    mockGetCustomProviders.mockResolvedValue([
      {
        id: 'cp-1',
        name: 'Custom Gateway',
        base_url: 'https://example.test/v1',
        api_kind: 'openai',
        has_api_key: true,
        models: [],
        created_at: '2026-01-01',
      },
    ]);
  });

  // Both the connected rows and the supported-provider list render from the
  // (synchronous) global-providers resource, but the rename + connect handlers
  // depend on firstAgentName() — which only populates once the agents resource
  // resolves. The supported-provider "Connect" button is disabled until then
  // (disabled={!firstAgentName()}), so an enabled Connect button is the signal
  // that the agent is available before we drive those handlers.
  const waitForConnectedAgent = async (anchorText = 'Production') => {
    await waitFor(() => expect(screen.getByText(anchorText)).toBeDefined());
    await waitFor(() => expect(mockGetCustomProviders).toHaveBeenCalledWith('demo-agent'));
  };

  it('renders the subscriptions page and opens the new-connection window', async () => {
    renderPage(<SubscriptionsBoth />);

    await waitFor(() => {
      expect(screen.getByText('My subscription connections')).toBeDefined();
      expect(screen.getByText('ChatGPT')).toBeDefined();
    });

    fireEvent.click(addCards()[0]!);
    await waitFor(() => {
      // A non-modal window titled after the provider, straight into its new connection.
      expect(screen.getByRole('dialog', { name: 'New connection: OpenAI' })).toBeDefined();
      expect(screen.getByTestId('new-connection-flow')).toBeDefined();
      expect(mockProviderSelectContent).toHaveBeenCalledWith(
        expect.objectContaining({
          agentName: 'demo-agent',
          providers: [{ id: 'route-provider' }],
          newConnection: true,
        }),
      );
    });
    fireEvent.click(screen.getByText('update'));
    await waitFor(() => {
      expect(mockGetAgentProviders.mock.calls.length).toBeGreaterThanOrEqual(2);
    });
    fireEvent.click(screen.getByText('close'));
    await waitFor(() => {
      expect(screen.queryByTestId('new-connection-flow')).toBeNull();
    });
  });

  it('renders inactive subscription rows even when they have no usage', async () => {
    mockGetGlobalProviders.mockResolvedValue({
      ...globalProvidersResponse,
      providers: [
        ...globalProvidersResponse.providers,
        {
          provider: 'anthropic',
          auth_type: 'subscription',
          connection_count: 1,
          connections: [connection('sub-old-claude', 'Old Claude', false)],
          total_models: 0,
          consumption_tokens: 0,
          consumption_messages: 0,
          consumption_cost: 0,
          last_used_at: null,
          sparkline_7d: [],
        },
      ],
    });

    renderPage(<SubscriptionsBoth />);

    await waitFor(() => expect(screen.getByText('Old Claude')).toBeDefined());
    expect(screen.getAllByText('Inactive').length).toBeGreaterThan(0);

    fireEvent.click(screen.getByText('Old Claude').closest('tr')!);
    expect(mockNavigate).toHaveBeenCalledWith('/providers/connections/sub-old-claude');
  });

  // #757: a subscription the provider signed out shows it on its row.
  it('flags a subscription that needs reconnecting', async () => {
    mockGetGlobalProviders.mockResolvedValue({
      ...globalProvidersResponse,
      providers: [
        ...globalProvidersResponse.providers,
        {
          provider: 'anthropic',
          auth_type: 'subscription',
          connection_count: 1,
          connections: [
            {
              ...connection('sub-dead-claude', 'Dead Claude'),
              reconnect_required_at: '2026-12-09T00:00:00.000Z',
              reconnect_reason: 'invalid_grant',
            },
          ],
          total_models: 0,
          consumption_tokens: 0,
          consumption_messages: 0,
          consumption_cost: 0,
          last_used_at: null,
          sparkline_7d: [],
        },
      ],
    });

    renderPage(<SubscriptionsBoth />);

    await waitFor(() => expect(screen.getByText('Dead Claude')).toBeDefined());
    const row = screen.getByText('Dead Claude').closest('tr')!;
    expect(row.textContent).toContain('Reconnect required');
    expect(row.textContent).not.toContain('Active');
  });

  it('keeps a provider closed to new subscriptions out of the catalog until connected', async () => {
    renderPage(<SubscriptionsBoth />);
    // Anthropic has no connection in the fixture, so it only shows once the catalog renders.
    await waitFor(() => expect(screen.getByText('Anthropic')).toBeDefined());
    expect(screen.queryByText('Google')).toBeNull();
  });

  it('drops a closed provider from the catalog once its connections are inactive', async () => {
    mockGetGlobalProviders.mockResolvedValue({
      ...globalProvidersResponse,
      providers: [
        ...globalProvidersResponse.providers,
        {
          provider: 'gemini',
          auth_type: 'subscription',
          connection_count: 1,
          connections: [connection('sub-google-old', 'Old Google', false)],
          total_models: 0,
          consumption_tokens: 0,
          consumption_messages: 0,
          consumption_cost: 0,
          last_used_at: null,
          sparkline_7d: [],
        },
      ],
    });

    renderPage(<SubscriptionsBoth />);

    await waitFor(() => expect(screen.getByText('Old Google')).toBeDefined());
    // Listed once, in the connections table only.
    expect(screen.getAllByText('Google').length).toBe(1);
  });

  it('keeps an existing connection to a closed provider listed and reachable', async () => {
    mockGetGlobalProviders.mockResolvedValue({
      ...globalProvidersResponse,
      providers: [
        ...globalProvidersResponse.providers,
        {
          provider: 'gemini',
          auth_type: 'subscription',
          connection_count: 1,
          connections: [connection('sub-google', 'Work Google')],
          total_models: 3,
          consumption_tokens: 0,
          consumption_messages: 0,
          consumption_cost: 0,
          last_used_at: null,
          sparkline_7d: [],
        },
      ],
    });

    renderPage(<SubscriptionsBoth />);

    await waitFor(() => expect(screen.getByText('Work Google')).toBeDefined());
    // Once in the connections table, once in the catalog.
    expect(screen.getAllByText('Google').length).toBe(2);
    fireEvent.click(screen.getByText('Work Google').closest('tr')!);
    expect(mockNavigate).toHaveBeenCalledWith('/providers/connections/sub-google');
  });

  it('deep-links the connect modal to a specific provider when added from its row', async () => {
    renderPage(<SubscriptionsBoth />);

    // Each supported-provider row carries its own "Connect" button; clicking it
    // opens straight into that provider's connection form (deep link) rather
    // than the generic picker list. Index 0 is the first supported provider
    // (OpenAI). Wait until the agents resource resolves so the button enables.
    await waitFor(() => {
      expect((addCards()[0] as HTMLButtonElement).disabled).toBe(false);
    });

    fireEvent.click(addCards()[0]!);
    await waitFor(() => {
      expect(mockProviderSelectContent).toHaveBeenCalledWith(
        expect.objectContaining({
          providerDeepLink: { providerId: 'openai', authType: 'subscription' },
        }),
      );
    });
  });

  it('renders the subscriptions list with its connect button and connections only', async () => {
    renderPage(<Subscriptions />);

    await waitFor(() => expect(screen.getByText('ChatGPT')).toBeDefined());
    expect(screen.queryByText('My subscription connections')).toBeNull();
    expect(screen.queryByText('Supported subscription providers')).toBeNull();
    expect(screen.queryByText('Add custom provider')).toBeNull();

    fireEvent.click(screen.getByText('Connect to a provider'));
    expect(mockNavigate).toHaveBeenCalledWith('/providers/subscriptions/add');
  });

  it('renders the subscriptions add page with the provider catalog only', async () => {
    renderPage(<SubscriptionsAdd />);

    await waitFor(() => {
      expect(screen.getByText('Supported subscription providers')).toBeDefined();
      expect(addCards().length).toBeGreaterThan(0);
    });
    expect(screen.queryByText('ChatGPT')).toBeNull();
  });

  it('renders the usage-based list with its toolbar and connections only', async () => {
    renderPage(<Byok />);

    await waitFor(() => {
      expect(screen.getByText('Custom Gateway')).toBeDefined();
      expect(screen.getByText('Inactive')).toBeDefined();
    });
    const add = screen.getByText('Add provider').closest('button')!;
    const custom = screen.getByText('Add custom provider').closest('button')!;
    // "Add provider" sits left of "Add custom provider".
    expect(add.compareDocumentPosition(custom) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // Each connection shows how many models it serves.
    expect(screen.getByText('Models')).toBeDefined();
    expect(screen.getByText('3')).toBeDefined();
    expect(screen.queryByText('My usage-based connections')).toBeNull();
    expect(screen.queryByText('Supported usage-based providers')).toBeNull();
    // Usage stats moved to the Overview.
    expect(screen.queryByText(/Total API cost/)).toBeNull();
    expect(screen.queryByText(/tokens/)).toBeNull();

    fireEvent.click(add);
    expect(mockNavigate).toHaveBeenCalledWith('/providers/usage-based/add');
  });

  it('shows an empty state on the usage-based list without connections', async () => {
    mockGetGlobalProviders.mockResolvedValue({ providers: [], model_counts: {} });
    renderPage(<Byok />);
    await waitFor(() => expect(screen.getByText(/No usage-based connections yet/)).toBeDefined());
  });

  it('forwards the add=true deep-link from the list to the add page', async () => {
    renderPage(<Byok />, '/providers?add=true');
    await waitFor(() =>
      expect(mockNavigate).toHaveBeenCalledWith('/providers/usage-based/add?add=true', {
        replace: true,
      }),
    );
  });

  it('renders the usage-based add page with the provider catalog only', async () => {
    renderPage(<ByokAdd />);

    await waitFor(() => {
      expect(screen.getByText('Supported usage-based providers')).toBeDefined();
      expect(addCards().length).toBeGreaterThan(0);
    });
    expect(screen.queryByText('Production')).toBeNull();
    expect(screen.queryByText('Add custom provider')).toBeNull();
  });

  it('renders the local list with its add-server button and servers only', async () => {
    mockGetCustomProviders.mockResolvedValue([
      {
        id: 'srv-1',
        name: 'Ollama Office',
        base_url: 'http://10.0.0.5:11434/v1',
        api_kind: 'openai',
        local_type: 'ollama',
        local_config: {
          scheme: 'http',
          host: '10.0.0.5',
          port: 11434,
          path_prefix: '/ollama',
          request_timeout_ms: 1,
          probe_timeout_ms: 1,
        },
        has_api_key: false,
        models: [],
        created_at: '2026-01-01',
      },
    ]);
    renderPage(<LocalProviders />);

    await waitFor(() => expect(screen.getByText('Ollama Office')).toBeDefined());
    expect(screen.getByText('http://10.0.0.5:11434/ollama')).toBeDefined();
    expect(screen.getByText('Name')).toBeDefined();
    expect(screen.getByText('URL')).toBeDefined();
    expect(screen.getByText('Models')).toBeDefined();
    expect(screen.getByText('Edit')).toBeDefined();
    expect(screen.queryByText('My local connections')).toBeNull();
    expect(screen.queryByLabelText('List view')).toBeNull();

    fireEvent.click(screen.getByText('Add AI server'));
    expect(mockNavigate).toHaveBeenCalledWith('/providers/local/add');
  });

  it('keeps the local table headers when no server is registered', async () => {
    mockGetCustomProviders.mockResolvedValue([]);
    renderPage(<LocalProviders />);

    await waitFor(() => expect(screen.getByText('No local AI servers registered')).toBeDefined());
    expect(screen.getByText('Name')).toBeDefined();
    expect(screen.getByText('URL')).toBeDefined();
  });

  it('renders the local add page with the server types and no heading', async () => {
    renderPage(<LocalAdd />);

    await waitFor(() => expect(screen.getByLabelText('List view')).toBeDefined());
    expect(screen.queryByText('Supported local providers')).toBeNull();
    expect(addCards().length).toBeGreaterThan(0);
  });

  it('lands on the catalog from add=true and clears the query param', async () => {
    renderPage(<LocalAdd />, '/providers?add=true&keep=1');

    await waitFor(() => {
      // The deep-link handling lives in an effect (not the render body), and
      // clears the param so a refresh/back-nav can't re-trigger it.
      expect(screen.getByTestId('where').textContent).toBe('?keep=1');
    });
    // The catalog is the picker: no provider chosen yet, so no window opens.
    expect(screen.queryByTestId('new-connection-flow')).toBeNull();
  });

  it('does not auto-open the modal without the add=true deep-link', async () => {
    renderPage(<SubscriptionsBoth />, '/providers?keep=1');

    await waitFor(() => {
      expect(screen.getByText('My subscription connections')).toBeDefined();
    });
    // No deep-link → the effect must not touch the params or open the modal.
    expect(screen.getByTestId('where').textContent).toBe('?keep=1');
    expect(screen.queryByTestId('new-connection-flow')).toBeNull();
  });

  it('keeps Connect enabled with no harness by falling back to the Playground agent', async () => {
    mockGetAgents.mockResolvedValue({ agents: [] });
    mockGetPlaygroundAgent.mockResolvedValue({ name: 'playground' });
    renderPage(<ByokBoth />);

    await waitFor(() => {
      expect((addCards()[0] as HTMLButtonElement).disabled).toBe(false);
    });
    fireEvent.click(addCards()[0]!);
    await waitFor(() => {
      expect(mockProviderSelectContent).toHaveBeenCalledWith(
        expect.objectContaining({ agentName: 'playground' }),
      );
    });
    expect(mockGetAgentProviders).toHaveBeenCalledWith('playground');
  });

  it('disables Add buttons when no agent exists for the modal context', async () => {
    mockGetAgents.mockResolvedValue({ agents: [] });
    renderPage(<ByokBoth />);

    await waitFor(() => {
      const addButton = addCards()[0] as HTMLButtonElement;
      expect(addButton.disabled).toBe(true);
    });
  });

  it('renders supported providers when API calls fail', async () => {
    mockGetGlobalProviders.mockRejectedValue(new Error('providers failed'));
    mockGetAgents.mockRejectedValue(new Error('agents failed'));
    mockGetAgentProviders.mockRejectedValue(new Error('agent providers failed'));
    mockGetCustomProviders.mockRejectedValue(new Error('custom providers failed'));

    renderPage(<SubscriptionsBoth />);

    await waitFor(() => {
      expect(screen.getByText('Supported subscription providers')).toBeDefined();
      expect(screen.getByText('OpenAI')).toBeDefined();
      expect((addCards()[0] as HTMLButtonElement).disabled).toBe(true);
    });
  });

  it('opens the modal with empty lists when modal context fetches fail', async () => {
    mockGetAgentProviders.mockRejectedValue(new Error('agent providers failed'));
    mockGetCustomProviders.mockRejectedValue(new Error('custom providers failed'));

    renderPage(<ByokAdd />);

    await waitFor(() => {
      expect((addCards()[0] as HTMLButtonElement).disabled).toBe(false);
    });
    fireEvent.click(addCards()[0]!);
    await waitFor(() => {
      expect(mockProviderSelectContent).toHaveBeenCalledWith(
        expect.objectContaining({
          agentName: 'demo-agent',
          providers: [],
          customProviders: [],
        }),
      );
    });
  });

  it('navigates to the connection detail via row click, keyboard, and View details', async () => {
    renderPage(<Byok />);
    // The custom:cp-1 connection (label "Production") is inactive but has usage,
    // so it renders as a connected row.
    await waitFor(() => expect(screen.getByText('Production')).toBeDefined());

    const row = screen.getByText('Production').closest('tr')!;

    // View details button → navigate (and stop propagation).
    fireEvent.click(screen.getByText('View details'));
    expect(mockNavigate).toHaveBeenCalledWith('/providers/connections/key-custom');

    mockNavigate.mockClear();
    // Keyboard activation on the row itself (target === currentTarget) → navigate.
    fireEvent.keyDown(row, { key: 'Enter' });
    expect(mockNavigate).toHaveBeenCalledWith('/providers/connections/key-custom');

    mockNavigate.mockClear();
    fireEvent.keyDown(row, { key: ' ' });
    expect(mockNavigate).toHaveBeenCalledWith('/providers/connections/key-custom');

    mockNavigate.mockClear();
    // A non-activating key on the row is ignored.
    fireEvent.keyDown(row, { key: 'a' });
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('ignores keyboard events bubbling up from a child element of the row', async () => {
    renderPage(<Byok />);
    await waitFor(() => expect(screen.getByText('Production')).toBeDefined());

    // Dispatch the keydown from a descendant (the provider name span) so that
    // event.target !== event.currentTarget and the handler early-returns.
    const child = screen.getByText('Production');
    fireEvent.keyDown(child, { key: 'Enter' });
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('renames a connection inline and refetches on success', async () => {
    renderPage(<Byok />);
    await waitForConnectedAgent();

    // Enter rename mode via the per-row edit button.
    fireEvent.click(screen.getByLabelText('Rename Production'));
    const input = (await screen.findByDisplayValue('Production')) as HTMLInputElement;

    // Edit the value, then save via the Save button.
    fireEvent.change(input, { target: { value: 'Renamed key' } });
    fireEvent.click(screen.getByText('Save'));

    await waitFor(() => {
      expect(mockRenameProviderKey).toHaveBeenCalledWith(
        'demo-agent',
        'custom:cp-1',
        'Production',
        'Renamed key',
        'api_key',
      );
      expect(mockToastSuccess).toHaveBeenCalledWith('Connection renamed');
    });
    // After success the input is dismissed (renamingId cleared).
    await waitFor(() => expect(screen.queryByDisplayValue('Renamed key')).toBeNull());
  });

  it('saves a rename when pressing Enter in the input', async () => {
    renderPage(<Byok />);
    await waitForConnectedAgent();

    fireEvent.click(screen.getByLabelText('Rename Production'));
    const input = (await screen.findByDisplayValue('Production')) as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'Via enter' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    await waitFor(() => {
      expect(mockRenameProviderKey).toHaveBeenCalledWith(
        'demo-agent',
        'custom:cp-1',
        'Production',
        'Via enter',
        'api_key',
      );
    });
  });

  it('shows a validation error when the new name is empty', async () => {
    renderPage(<Byok />);
    await waitForConnectedAgent();

    fireEvent.click(screen.getByLabelText('Rename Production'));
    const input = (await screen.findByDisplayValue('Production')) as HTMLInputElement;
    fireEvent.change(input, { target: { value: '   ' } });
    fireEvent.click(screen.getByText('Save'));

    await waitFor(() => expect(screen.getByText('Name cannot be empty')).toBeDefined());
    expect(mockRenameProviderKey).not.toHaveBeenCalled();
  });

  it('cancels the rename without calling the API when the name is unchanged', async () => {
    renderPage(<Byok />);
    await waitFor(() => expect(screen.getByText('Production')).toBeDefined());

    fireEvent.click(screen.getByLabelText('Rename Production'));
    const input = (await screen.findByDisplayValue('Production')) as HTMLInputElement;
    // Saving with the same value just exits rename mode (no API call).
    fireEvent.click(screen.getByText('Save'));

    await waitFor(() => expect(screen.queryByDisplayValue('Production')).toBeNull());
    expect(mockRenameProviderKey).not.toHaveBeenCalled();
  });

  it('cancels the rename via the Cancel button and via Escape', async () => {
    renderPage(<Byok />);
    await waitFor(() => expect(screen.getByText('Production')).toBeDefined());

    // Cancel button path.
    fireEvent.click(screen.getByLabelText('Rename Production'));
    await screen.findByDisplayValue('Production');
    fireEvent.click(screen.getByText('Cancel'));
    await waitFor(() => expect(screen.queryByDisplayValue('Production')).toBeNull());

    // Escape-key path.
    fireEvent.click(screen.getByLabelText('Rename Production'));
    const input = (await screen.findByDisplayValue('Production')) as HTMLInputElement;
    fireEvent.keyDown(input, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByDisplayValue('Production')).toBeNull());
    expect(mockRenameProviderKey).not.toHaveBeenCalled();
  });

  it('surfaces the API error message when a rename fails', async () => {
    mockRenameProviderKey.mockRejectedValue(new Error('Name already taken'));
    renderPage(<Byok />);
    await waitForConnectedAgent();

    fireEvent.click(screen.getByLabelText('Rename Production'));
    const input = (await screen.findByDisplayValue('Production')) as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'Clashing name' } });
    fireEvent.click(screen.getByText('Save'));

    await waitFor(() => expect(screen.getByText('Name already taken')).toBeDefined());
    // The input stays open so the user can correct the name.
    expect(screen.getByDisplayValue('Clashing name')).toBeDefined();
  });

  it('falls back to a generic message when a rename rejects without a message', async () => {
    mockRenameProviderKey.mockRejectedValue({});
    renderPage(<Byok />);
    await waitForConnectedAgent();

    fireEvent.click(screen.getByLabelText('Rename Production'));
    const input = (await screen.findByDisplayValue('Production')) as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'Another name' } });
    fireEvent.click(screen.getByText('Save'));

    await waitFor(() => expect(screen.getByText('Failed to rename')).toBeDefined());
  });

  it('aborts a rename when there is no agent to scope it to', async () => {
    // With no agent, firstAgentName() is empty and submitRename early-returns
    // before touching the API.
    mockGetAgents.mockResolvedValue({ agents: [] });
    // A connection still renders because it has usage, even without an agent.
    renderPage(<Byok />);
    await waitFor(() => expect(screen.getByText('Production')).toBeDefined());

    fireEvent.click(screen.getByLabelText('Rename Production'));
    const input = (await screen.findByDisplayValue('Production')) as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'No agent name' } });
    fireEvent.click(screen.getByText('Save'));

    // No API call and the input stays open (no toast, no rename).
    expect(mockRenameProviderKey).not.toHaveBeenCalled();
    expect(screen.getByDisplayValue('No agent name')).toBeDefined();
  });

  it('renders the list view with active-connection counts and opens the connect modal', async () => {
    renderPage(<SubscriptionsBoth />);
    await waitForConnectedAgent('ChatGPT');

    // Switch from the default grid view to the list view.
    fireEvent.click(screen.getByLabelText('List view'));

    // OpenAI has one active subscription connection → the active-count label
    // renders in the list row.
    await waitFor(() => expect(screen.getByText('1 session')).toBeDefined());

    // The list-view per-provider Connect button opens the modal deep-linked to
    // that provider. Scope to the OpenAI row inside the supported-provider list
    // table (the connected-rows table also shows "OpenAI", but its first button
    // is the rename pencil — pick the row whose button is "Add OpenAI").
    const openaiConnect = screen
      .getAllByText('OpenAI')
      .map((el) => el.closest('tr'))
      .map((tr) =>
        Array.from(tr?.querySelectorAll('button') ?? []).find(
          (btn) => btn.getAttribute('aria-label') === 'Add OpenAI',
        ),
      )
      .find((btn): btn is HTMLButtonElement => !!btn)!;
    fireEvent.click(openaiConnect);

    await waitFor(() => {
      expect(mockProviderSelectContent).toHaveBeenCalledWith(
        expect.objectContaining({
          providerDeepLink: { providerId: 'openai', authType: 'subscription' },
        }),
      );
    });
  });

  it('disables the list-view Connect button when no agent exists', async () => {
    mockGetAgents.mockResolvedValue({ agents: [] });
    renderPage(<SubscriptionsBoth />);
    await waitFor(() => expect(screen.getByText('My subscription connections')).toBeDefined());

    fireEvent.click(screen.getByLabelText('List view'));

    await waitFor(() => {
      const connectButtons = addCards() as HTMLButtonElement[];
      expect(connectButtons.every((btn) => btn.disabled)).toBe(true);
    });
  });

  it('pluralizes the session label for multiple connections', async () => {
    // Two active connections under one provider → plural "connections".
    mockGetGlobalProviders.mockResolvedValue({
      providers: [
        {
          provider: 'openai',
          auth_type: 'subscription',
          connection_count: 2,
          connections: [connection('sub-1', 'Plan A'), connection('sub-2', 'Plan B')],
          total_models: 3,
          consumption_tokens: 42,
          consumption_messages: 2,
          consumption_cost: 0,
          last_used_at: '2026-06-01T00:00:00Z',
          sparkline_7d: [],
        },
      ],
      model_counts: {},
    });

    renderPage(<SubscriptionsBoth />);
    await waitFor(() => expect(screen.getByText('Plan A')).toBeDefined());

    fireEvent.click(screen.getByLabelText('List view'));
    await waitFor(() => expect(screen.getByText('2 sessions')).toBeDefined());
  });

  it('labels local providers with their session count in the list view', async () => {
    renderPage(<LocalAdd />);
    await waitFor(() => expect(screen.getByLabelText('List view')).toBeDefined());

    fireEvent.click(screen.getByLabelText('List view'));
    // Local providers show the same session count as the other kinds.
    await waitFor(() => expect(screen.getAllByText(/^\d+ sessions?$/).length).toBeGreaterThan(0));
  });

  it('opens and closes the custom provider modal on the BYOK page', async () => {
    renderPage(<Byok />);
    await waitFor(() => expect(screen.getByText('Add custom provider')).toBeDefined());

    // Wait for agent to load so the modal can render (guarded by firstAgentName()).
    await waitFor(() => expect(mockGetCustomProviders).toHaveBeenCalledWith('demo-agent'));

    fireEvent.click(screen.getByText('Add custom provider'));
    await waitFor(() =>
      expect(screen.getByRole('dialog', { name: 'Add custom provider' })).toBeDefined(),
    );
    expect(mockCustomProviderForm).toHaveBeenCalledWith(
      expect.objectContaining({ agentName: 'demo-agent' }),
    );
    // initialData must NOT be passed in create mode.
    expect(mockCustomProviderForm).toHaveBeenCalledWith(
      expect.not.objectContaining({ initialData: expect.anything() }),
    );

    // Close via Escape key.
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Add custom provider' })).toBeNull(),
    );
    // Closing refetches both global and custom providers.
    expect(mockGetGlobalProviders.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(mockGetCustomProviders.mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it('closes the custom provider window via its close button', async () => {
    renderPage(<Byok />);
    await waitFor(() => expect(mockGetCustomProviders).toHaveBeenCalledWith('demo-agent'));

    fireEvent.click(screen.getByText('Add custom provider'));
    const win = await screen.findByRole('dialog', { name: 'Add custom provider' });
    // A floating window has no backdrop: only its own X closes it.
    fireEvent.click(within(win).getByLabelText('Close'));
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Add custom provider' })).toBeNull(),
    );
  });

  it('closes the custom modal when the form fires onCreated', async () => {
    renderPage(<Byok />);
    await waitFor(() => expect(mockGetCustomProviders).toHaveBeenCalledWith('demo-agent'));

    fireEvent.click(screen.getByText('Add custom provider'));
    await waitFor(() => expect(screen.getByTestId('custom-provider-form')).toBeDefined());

    fireEvent.click(screen.getByText('created'));
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Add custom provider' })).toBeNull(),
    );
  });

  it('closes the custom modal when the form fires onBack', async () => {
    renderPage(<Byok />);
    await waitFor(() => expect(mockGetCustomProviders).toHaveBeenCalledWith('demo-agent'));

    fireEvent.click(screen.getByText('Add custom provider'));
    await waitFor(() => expect(screen.getByTestId('custom-provider-form')).toBeDefined());

    fireEvent.click(screen.getByText('back'));
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Add custom provider' })).toBeNull(),
    );
  });

  // ── Connections list ────────────────────────────────────────────────────
  const manyConnections = (count: number) => ({
    providers: [
      {
        provider: 'openai',
        auth_type: 'api_key',
        connection_count: count,
        connections: Array.from({ length: count }, (_, i) =>
          connection(`key-${i}`, `Key ${i + 1}`),
        ),
        total_models: 3,
        consumption_tokens: 1,
        consumption_messages: 1,
        consumption_cost: 0,
        last_used_at: null,
        sparkline_7d: [],
      },
    ],
    model_counts: {},
  });

  it('lists every connection at full height, without a show-all toggle', async () => {
    mockGetGlobalProviders.mockResolvedValue(manyConnections(9));
    mockGetProviderUsage.mockResolvedValue({ providers: [] });
    const { container } = renderPage(<Byok />);
    await waitFor(() => expect(screen.getByText('Key 9')).toBeDefined());

    expect(screen.getByText('Key 1')).toBeDefined();
    expect(container.querySelector('.connections-panel--collapsed')).toBeNull();
    expect(screen.queryByText(/^Show all /)).toBeNull();
  });
});
