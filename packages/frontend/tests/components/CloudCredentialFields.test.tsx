import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import CloudCredentialFields from '../../src/components/CloudCredentialFields';
import { providerVariants } from '../../src/components/ProviderWizard';

const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe('CloudCredentialFields', () => {
  it('builds an AWS credential once both required fields are there', () => {
    const onChange = vi.fn();
    render(<CloudCredentialFields kind="aws" onChange={onChange} />);
    type('Access key ID', ' AKIDEXAMPLE ');
    expect(onChange).toHaveBeenLastCalledWith('');
    type('Secret access key', 'shh');
    expect(JSON.parse(onChange.mock.lastCall![0])).toEqual({
      type: 'aws_access_key',
      access_key_id: 'AKIDEXAMPLE',
      secret_access_key: 'shh',
    });
    type('Role ARN to assume (optional)', 'arn:aws:iam::1:role/x');
    expect(JSON.parse(onChange.mock.lastCall![0]).role_arn).toBe('arn:aws:iam::1:role/x');
  });

  it('takes a service account key file and refuses anything else', () => {
    const onChange = vi.fn();
    render(<CloudCredentialFields kind="google" onChange={onChange} />);
    type('Service account key (JSON)', '{"type":"authorized_user"}');
    expect(onChange).toHaveBeenLastCalledWith('', undefined);
    expect(screen.getByRole('alert')).toBeDefined();
    const key = JSON.stringify({ type: 'service_account', project_id: 'p', private_key: 'x' });
    type('Service account key (JSON)', key);
    expect(onChange).toHaveBeenLastCalledWith(key, 'p');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('is offered by the Bedrock and Vertex variants only', () => {
    const cloud = (id: string) =>
      providerVariants(id, 'api_key')?.map((v) => v.preset?.cloudCredential ?? null);
    expect(cloud('bedrock')).toEqual([null, 'aws']);
    expect(cloud('vertex')).toEqual([null, null, 'google']);
    expect(cloud('openai')).toBeUndefined();
  });
});
