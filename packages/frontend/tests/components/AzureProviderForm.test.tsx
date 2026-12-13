import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const mockCreate = vi.fn();
const mockTemplate = vi.fn();
vi.mock('../../src/services/api.js', () => ({
  createCustomProvider: (...a: unknown[]) => mockCreate(...a),
  getProviderTemplate: (...a: unknown[]) => mockTemplate(...a),
}));
vi.mock('../../src/services/toast-store.js', () => ({
  toast: { error: vi.fn(), success: vi.fn(), warning: vi.fn() },
}));

import AzureProviderForm from '../../src/components/AzureProviderForm';

const type = (label: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe('AzureProviderForm', () => {
  const onCreated = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    mockCreate.mockResolvedValue({ id: 'cp' });
    mockTemplate.mockResolvedValue({ models: [{ model_name: 'gpt-5-mini' }] });
  });

  const renderForm = (takenNames: string[] = []) =>
    render(
      <AzureProviderForm
        agentName="bot"
        takenNames={takenNames}
        onCreated={onCreated}
        onCancel={vi.fn()}
      />,
    );

  it('creates an azure provider from the named deployments', async () => {
    const { container } = renderForm(['azure']);
    await waitFor(() => expect(container.querySelector('datalist option')).not.toBeNull());
    expect((screen.getByLabelText('Provider name') as HTMLInputElement).value).toBe('Azure 2');

    type('Resource URL', 'https://r.openai.azure.com/');
    type('API Key', ' secret ');
    type('Deployment 1 name', 'fast');
    type('Model served by deployment 1', 'gpt-5-mini');
    fireEvent.click(screen.getByText('Add deployment'));
    type('Deployment 2 name', 'claude-sonnet-4-6');
    fireEvent.click(screen.getByText('Connect'));

    await waitFor(() => expect(onCreated).toHaveBeenCalled());
    expect(mockCreate).toHaveBeenCalledWith('bot', {
      name: 'Azure 2',
      alias: 'azure-2',
      base_url: 'https://r.openai.azure.com/',
      api_kind: 'azure',
      apiKey: 'secret',
      models: [
        { model_name: 'fast', base_model: 'gpt-5-mini' },
        { model_name: 'claude-sonnet-4-6', base_model: 'claude-sonnet-4-6' },
      ],
    });
  });

  it('works without the public catalog and shows why a save failed', async () => {
    mockTemplate.mockRejectedValue(new Error('not found'));
    mockCreate.mockRejectedValue(new Error('Invalid base URL'));
    renderForm();
    expect((screen.getByText('Connect') as HTMLButtonElement).disabled).toBe(true);
    type('Resource URL', 'https://r.openai.azure.com');
    type('API Key', 'k');
    type('Deployment 1 name', 'd');
    fireEvent.click(screen.getByText('Connect'));
    expect((await screen.findByRole('alert')).textContent).toBe('Invalid base URL');
    expect(onCreated).not.toHaveBeenCalled();
  });
});
