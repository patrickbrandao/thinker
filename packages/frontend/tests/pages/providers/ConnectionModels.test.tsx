import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const getProviderModels = vi.fn();
vi.mock('../../../src/services/api/provider-models.js', () => ({
  getProviderModels: (...args: unknown[]) => getProviderModels(...args),
}));
vi.mock('../../../src/services/api/routing.js', () => ({ refreshConnectionModels: vi.fn() }));

import ConnectionModels from '../../../src/pages/providers/ConnectionModels';

function model(
  id: string,
  kind: 'api_key' | 'subscription',
  price: number | null,
  provider = 'openrouter',
) {
  return {
    key: id,
    id,
    display_name: id,
    provider,
    provider_name: null,
    context_window: 1000,
    capabilities: [],
    capability_reasoning: false,
    accounts: [
      {
        connection_id: 'c1',
        label: 'Default',
        kind,
        is_active: true,
        input_price_per_token: price,
        output_price_per_token: price,
        models_fetched_at: null,
      },
    ],
  };
}

describe('ConnectionModels', () => {
  it('refetches the account models when reloadKey changes', async () => {
    getProviderModels.mockResolvedValue({ models: [] });
    const { rerender } = render(<ConnectionModels connectionId="c1" canRefresh={false} />);
    await waitFor(() => expect(getProviderModels).toHaveBeenCalledTimes(1));
    rerender(<ConnectionModels connectionId="c1" canRefresh={false} reloadKey={1} />);
    await waitFor(() => expect(getProviderModels).toHaveBeenCalledTimes(2));
  });

  it('filters by billing, showing every model by default', async () => {
    getProviderModels.mockResolvedValue({
      models: [
        model('free-model', 'api_key', 0),
        model('paid-model', 'api_key', 0.000001),
        // A plan model stays Subscription whatever price a catalog lists.
        model('plan-model', 'subscription', 0.000001, 'anthropic'),
        model('unknown-model', 'api_key', null),
      ],
    });
    const { container } = render(<ConnectionModels connectionId="c1" canRefresh={false} />);
    await screen.findByText('free-model');
    const shown = () =>
      [...container.querySelectorAll('tbody .row-title')].map((el) => el.textContent);
    const all = ['free-model', 'paid-model', 'plan-model', 'unknown-model'];
    expect(screen.getByRole('button', { name: 'All' }).getAttribute('aria-pressed')).toBe('true');
    expect(shown()).toEqual(all);

    fireEvent.click(screen.getByRole('button', { name: 'Free' }));
    expect(shown()).toEqual(['free-model']);
    fireEvent.click(screen.getByRole('button', { name: 'Subscription' }));
    expect(shown()).toEqual(['plan-model']);
    fireEvent.click(screen.getByRole('button', { name: 'Paid' }));
    expect(shown()).toEqual(['paid-model']);
    fireEvent.click(screen.getByRole('button', { name: 'All' }));
    expect(shown()).toEqual(all);
  });
});
