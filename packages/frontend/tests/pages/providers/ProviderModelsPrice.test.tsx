import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { isFree, priceCell } from '../../../src/pages/providers/ProviderModels';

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
    expect(isFree(account(0, 0))).toBe(true);
    expect(isFree(account(0, 0.000001))).toBe(false);
    expect(isFree(account(0, null))).toBe(false);
    expect(isFree(account(null, null))).toBe(false);
  });

  it('never calls a subscription or a local server free', () => {
    expect(isFree(account(0, 0, 'subscription'))).toBe(false);
    expect(isFree(account(0, 0, 'local'))).toBe(false);
    render(<>{priceCell(account(0, 0, 'subscription'))}</>);
    expect(screen.getByText('Subscription')).toBeTruthy();
  });

  it('shows Free instead of $0 / $0', () => {
    render(<>{priceCell(account(0, 0))}</>);
    expect(screen.getByText('Free')).toBeTruthy();
  });
});
