import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import AzureProviderForm from '../../src/components/AzureProviderForm';
import CloudCredentialFields from '../../src/components/CloudCredentialFields';

describe('Credential input masking (task 186)', () => {
  it('defines .provider-detail__input--masked with -webkit-text-security in base.css', () => {
    const css = readFileSync(resolve(__dirname, '../../src/styles/base.css'), 'utf8');
    expect(css).toMatch(/\.provider-detail__input--masked\s*\{[^}]*-webkit-text-security:\s*disc/);
  });

  it('masks AWS secret fields with type="password" while keeping access_key_id visible', () => {
    const { container } = render(
      <CloudCredentialFields kind="aws" onChange={vi.fn()} />,
    );
    const accessKey = container.querySelector('#cloud-access_key_id') as HTMLInputElement;
    const secretKey = container.querySelector('#cloud-secret_access_key') as HTMLInputElement;
    const sessionToken = container.querySelector('#cloud-session_token') as HTMLInputElement;

    expect(accessKey.type).toBe('text');
    expect(secretKey.type).toBe('password');
    expect(secretKey.className).toContain('provider-detail__input--masked');
    expect(sessionToken.type).toBe('password');
    expect(sessionToken.className).toContain('provider-detail__input--masked');
  });

  it('applies .provider-detail__input--masked to Google Service Account textarea', () => {
    const { container } = render(
      <CloudCredentialFields kind="google" onChange={vi.fn()} />,
    );
    const textarea = container.querySelector('#cloud-service-account') as HTMLTextAreaElement;
    expect(textarea).not.toBeNull();
    expect(textarea.className).toContain('provider-detail__input--masked');
  });

  it('masks Azure API key input with type="password"', () => {
    const { container } = render(
      <AzureProviderForm agentName="default" onCreated={vi.fn()} onCancel={vi.fn()} />,
    );
    const azureKey = container.querySelector('#azure-key') as HTMLInputElement;
    expect(azureKey.type).toBe('password');
    expect(azureKey.className).toContain('provider-detail__input--masked');
  });
});
