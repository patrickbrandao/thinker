import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent, screen, waitFor } from '@testing-library/react';
import LimitRuleModal from '../../src/components/LimitRuleModal';

describe('LimitRuleModal', () => {
  it('preserves user inputs when onSave rejects', async () => {
    const onSave = vi.fn().mockRejectedValue(new Error('Validation failed'));
    render(<LimitRuleModal open onClose={vi.fn()} onSave={onSave} />);

    const thresholdInput = screen.getByLabelText('Threshold') as HTMLInputElement;
    const periodSelect = screen.getByLabelText('Period') as HTMLSelectElement;
    const warningsInput = screen.getByLabelText(/Warn at/i) as HTMLInputElement;

    fireEvent.change(thresholdInput, { target: { value: '250000' } });
    fireEvent.change(periodSelect, { target: { value: 'month' } });
    fireEvent.change(warningsInput, { target: { value: '50, 90' } });

    fireEvent.click(screen.getByRole('button', { name: /Create rule/i }));

    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(thresholdInput.value).toBe('250000');
    expect(periodSelect.value).toBe('month');
    expect(warningsInput.value).toBe('50, 90');
  });

  it('resets the form after onSave succeeds', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(<LimitRuleModal open onClose={vi.fn()} onSave={onSave} />);

    const thresholdInput = screen.getByLabelText('Threshold') as HTMLInputElement;
    fireEvent.change(thresholdInput, { target: { value: '1000' } });
    fireEvent.click(screen.getByRole('button', { name: /Create rule/i }));

    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(thresholdInput.value).toBe(''));
  });
});
