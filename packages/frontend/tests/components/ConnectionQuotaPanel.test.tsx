import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const getQuota = vi.fn();
vi.mock('../../src/services/api/quota.js', () => ({
  getConnectionQuota: (...args: unknown[]) => getQuota(...args),
}));

import ConnectionQuotaPanel from '../../src/components/ConnectionQuotaPanel';

const NOW = new Date().toISOString();

function snapshot(extra: Record<string, unknown> = {}) {
  return {
    connectionId: 'c1',
    provider: 'anthropic',
    authType: 'subscription',
    source: 'headers',
    observedAt: NOW,
    windows: [
      {
        id: '5h',
        label: '5 hours',
        usedPercent: 42.4,
        resetsAt: '2030-01-01T00:00:00.000Z',
        status: 'ok',
        source: 'headers',
        observedAt: NOW,
      },
      {
        id: '7d',
        label: '7 days',
        usedPercent: 100,
        status: 'exhausted',
        source: 'headers',
        observedAt: NOW,
      },
    ],
    ...extra,
  };
}

describe('ConnectionQuotaPanel', () => {
  beforeEach(() => getQuota.mockReset());

  it('shows a bar per window, the reset time and where the number came from', async () => {
    getQuota.mockResolvedValue({ quota: snapshot(), pollable: false, pollingEnabled: false });
    render(<ConnectionQuotaPanel connectionId="c1" />);
    await waitFor(() => expect(screen.getByText('42%')).toBeTruthy());
    expect(getQuota).toHaveBeenCalledWith('c1');
    expect(screen.getAllByRole('progressbar')).toHaveLength(2);
    expect(screen.getAllByText(/from response headers/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/resets /)).toHaveLength(1);
    expect(screen.queryByText('Refresh')).toBeNull();
  });

  it('shows the OpenAI month spend against the limit, the tokens and the enforcement notice', async () => {
    getQuota.mockResolvedValue({
      quota: snapshot({
        provider: 'openai',
        authType: 'api_key',
        windows: [],
        spend: {
          amount: 45,
          currency: 'USD',
          limit: 50,
          enforcing: true,
          label: 'Spend this month',
          resetsAt: '2030-01-01T00:00:00.000Z',
          source: 'poll',
          observedAt: NOW,
        },
        usage: {
          period: 'month',
          inputTokens: 1500,
          cachedInputTokens: 200,
          outputTokens: 400,
          requests: 6,
          source: 'poll',
          observedAt: NOW,
        },
      }),
      pollable: true,
      pollingEnabled: true,
      adminKey: { supported: true, configured: true },
    });
    render(<ConnectionQuotaPanel connectionId="c1" />);
    await waitFor(() => expect(screen.getByText('$45.00 / $50.00')).toBeTruthy());
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('90');
    expect(screen.getByText(/90% of the monthly spend limit/)).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toMatch(/spend limit is being enforced/);
    expect(screen.getByText('Tokens this month')).toBeTruthy();
    expect(screen.queryByText(/Add an OpenAI admin key/)).toBeNull();
  });

  it('tells how to enable OpenAI spend when the connection has no admin key', async () => {
    getQuota.mockResolvedValue({
      quota: null,
      pollable: false,
      pollingEnabled: true,
      adminKey: { supported: true, configured: false },
    });
    render(<ConnectionQuotaPanel connectionId="c1" />);
    await waitFor(() => expect(screen.getByText(/Add an OpenAI admin key/)).toBeTruthy());
  });

  it('shows balance and plan, and keeps rate limits collapsed', async () => {
    getQuota.mockResolvedValue({
      quota: snapshot({
        plan: 'Max 20x',
        balance: [
          { amount: 12.5, currency: 'USD', kind: 'prepaid', source: 'poll', observedAt: NOW },
        ],
        windows: [
          {
            id: 'requests',
            label: 'Requests',
            scope: 'gpt-5',
            used: 10,
            limit: 100,
            remaining: 90,
            usedPercent: 10,
            source: 'headers',
            observedAt: NOW,
          },
        ],
      }),
      pollable: false,
      pollingEnabled: false,
    });
    render(<ConnectionQuotaPanel connectionId="c1" />);
    await waitFor(() => expect(screen.getByText('$12.50')).toBeTruthy());
    expect(screen.getByText('Max 20x')).toBeTruthy();
    expect(screen.getByText('Prepaid')).toBeTruthy();
    expect(screen.queryByRole('progressbar')).toBeNull();
    fireEvent.click(screen.getByText('Show 1 rate limits'));
    expect(screen.getAllByRole('progressbar')).toHaveLength(1);
  });

  it('asks the provider again on Refresh when the connection can be polled', async () => {
    getQuota.mockResolvedValue({ quota: null, pollable: true, pollingEnabled: true });
    render(<ConnectionQuotaPanel connectionId="c1" />);
    await waitFor(() => expect(screen.getByText('Refresh')).toBeTruthy());
    getQuota.mockResolvedValue({ quota: snapshot(), pollable: true, pollingEnabled: true });
    fireEvent.click(screen.getByText('Refresh'));
    await waitFor(() => expect(screen.getByText('42%')).toBeTruthy());
    expect(getQuota).toHaveBeenLastCalledWith('c1', true);
  });

  it('renders nothing when there is no quota and nothing to poll', async () => {
    getQuota.mockResolvedValue({ quota: null, pollable: false, pollingEnabled: false });
    const { container } = render(<ConnectionQuotaPanel connectionId="c1" />);
    await waitFor(() => expect(getQuota).toHaveBeenCalled());
    expect(container.innerHTML).toBe('');
  });
});
