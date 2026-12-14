import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { isFree, priceCell, priceSortValue } from '../../../src/pages/providers/ProviderModels';

const account = (
  input: number | null,
  output: number | null,
  kind: 'api_key' | 'subscription' | 'local' = 'api_key',
) => ({
  kind,
  input_price_per_token: input,
  output_price_per_token: output,
});

describe('model catalog prices', () => {
  it('is free only when input and output are both zero', () => {
    expect(isFree(account(0, 0), 'openrouter')).toBe(true);
    expect(isFree(account(0, 0.000001), 'openrouter')).toBe(false);
    expect(isFree(account(0, null), 'openrouter')).toBe(false);
    expect(isFree(account(null, null), 'openrouter')).toBe(false);
  });

  it('never calls a subscription or a local server free', () => {
    expect(isFree(account(0, 0, 'subscription'), 'anthropic')).toBe(false);
    expect(isFree(account(0, 0, 'local'), 'ollama')).toBe(false);
    render(<>{priceCell(account(0, 0, 'subscription'), 'anthropic')}</>);
    expect(screen.getByText('Subscription')).toBeTruthy();
  });

  it('shows Subscription, not the catalog price, for a model included in a plan', () => {
    const { container } = render(
      <>{priceCell(account(0.000003, 0.000015, 'subscription'), 'openai')}</>,
    );
    expect(container.textContent).toBe('Subscription');
    expect(priceSortValue(account(0.000003, 0.000015, 'subscription'), 'openai')).toBeNull();
  });

  it('shows Free instead of $0 / $0', () => {
    render(<>{priceCell(account(0, 0), 'openrouter')}</>);
    expect(screen.getByText('Free')).toBeTruthy();
  });

  it('prices a sign-in that is billed per token (OpenCode Console) like an API key', () => {
    const paid = render(<>{priceCell(account(0.000001, 0.000002, 'subscription'), 'opencode')}</>);
    expect(paid.container.textContent).toBe('$1.00 / $2.00');
    paid.unmount();
    expect(isFree(account(0, 0, 'subscription'), 'opencode')).toBe(true);
    // OpenCode Go is a plan.
    expect(isFree(account(0, 0, 'subscription'), 'opencode-go')).toBe(false);
  });

  it('shows a dash, never Free, when the price is unknown', () => {
    const { container } = render(<>{priceCell(account(null, null), 'custom:1')}</>);
    expect(container.textContent).toBe('—');
  });
});
