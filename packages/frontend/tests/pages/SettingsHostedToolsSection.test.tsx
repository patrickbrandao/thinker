import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const mockGet = vi.fn();
const mockUpdate = vi.fn();
vi.mock('../../src/services/api', () => ({
  getHostedToolsPolicy: (...args: unknown[]) => mockGet(...args),
  updateHostedToolsPolicy: (...args: unknown[]) => mockUpdate(...args),
}));
vi.mock('../../src/services/toast-store', () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

import SettingsHostedToolsSection from '../../src/pages/SettingsHostedToolsSection';

describe('SettingsHostedToolsSection', () => {
  beforeEach(() => {
    mockGet.mockResolvedValue({ policy: 'drop' });
    mockUpdate.mockImplementation((_a: string, policy: string) => Promise.resolve({ policy }));
  });

  it('shows the saved policy and saves a new one', async () => {
    render(<SettingsHostedToolsSection agentName="bot" />);
    const select = (await screen.findByLabelText(
      'When a route cannot run them',
    )) as HTMLButtonElement;
    await waitFor(() => expect(select.disabled).toBe(false));
    expect(select.textContent).toContain('Drop and warn');
    fireEvent.click(select);
    fireEvent.click(screen.getByRole('option', { name: 'Refuse (400)' }));
    await waitFor(() => expect(mockUpdate).toHaveBeenCalledWith('bot', 'strict'));
    await waitFor(() => expect(screen.getByText(/answers HTTP 400/)).toBeDefined());
  });
});
