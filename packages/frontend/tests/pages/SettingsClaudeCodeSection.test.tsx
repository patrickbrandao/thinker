import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const getSettings = vi.fn();
const updateSettings = vi.fn();
vi.mock('../../src/services/api.js', () => ({
  getClaudeCodeSettings: (...a: unknown[]) => getSettings(...a),
  updateClaudeCodeSettings: (...a: unknown[]) => updateSettings(...a),
}));
vi.mock('../../src/services/toast-store.js', () => ({ toast: { success: vi.fn() } }));

import SettingsClaudeCodeSection from '../../src/pages/SettingsClaudeCodeSection';

const box = () => screen.getByRole('textbox') as HTMLTextAreaElement;
const save = () => screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement;

describe('SettingsClaudeCodeSection', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getSettings.mockResolvedValue({ settings: { model: 'fast' } });
    updateSettings.mockImplementation((_agent, settings) => Promise.resolve({ settings }));
  });

  it('saves a JSON object and refuses anything else', async () => {
    render(<SettingsClaudeCodeSection agentName="laptop" />);
    await waitFor(() => expect(box().value).toContain('"model": "fast"'), { timeout: 10_000 });
    expect(save().disabled).toBe(true);
    fireEvent.change(box(), { target: { value: '[1]' } });
    expect(screen.getByRole('alert')).toBeTruthy();
    expect(save().disabled).toBe(true);
    fireEvent.change(box(), { target: { value: '{"a":1}' } });
    fireEvent.click(save());
    await waitFor(() => expect(updateSettings).toHaveBeenCalledWith('laptop', { a: 1 }));
  });

  it('clears the settings with an empty box', async () => {
    render(<SettingsClaudeCodeSection agentName="laptop" />);
    await waitFor(() => expect(box().value).not.toBe(''), { timeout: 10_000 });
    fireEvent.change(box(), { target: { value: ' ' } });
    fireEvent.click(save());
    await waitFor(() => expect(updateSettings).toHaveBeenCalledWith('laptop', null));
  });
});
