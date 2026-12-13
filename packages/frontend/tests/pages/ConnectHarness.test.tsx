import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

let searchParams: Record<string, string> = {};
vi.mock('react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-router')>()),
  useSearchParams: () => [new URLSearchParams(searchParams), vi.fn()],
}));
vi.mock('../../src/services/api.js', () => ({
  getAgents: () => Promise.resolve({ agents: [{ agent_name: 'laptop', display_name: 'Laptop' }] }),
}));
const describeDeviceLogin = vi.fn();
const decideDeviceLogin = vi.fn();
const authorizeHarnessLogin = vi.fn();
vi.mock('../../src/services/api/harness-login.js', () => ({
  describeDeviceLogin: (...a: unknown[]) => describeDeviceLogin(...a),
  decideDeviceLogin: (...a: unknown[]) => decideDeviceLogin(...a),
  authorizeHarnessLogin: (...a: unknown[]) => authorizeHarnessLogin(...a),
}));

import ConnectHarness from '../../src/pages/ConnectHarness';

const PKCE = {
  response_type: 'code',
  client_id: 'codex',
  redirect_uri: 'http://127.0.0.1:1455/callback',
  code_challenge: 'C'.repeat(43),
  code_challenge_method: 'S256',
  state: 'st',
};
const enabled = async (name: string) => {
  const button = await screen.findByRole('button', { name });
  await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false));
  return button;
};

describe('ConnectHarness', () => {
  const original = window.location;
  const assign = vi.fn();
  beforeEach(() => {
    vi.clearAllMocks();
    searchParams = {};
    describeDeviceLogin.mockResolvedValue({ client: 'Claude Code' });
    decideDeviceLogin.mockResolvedValue({ client: 'Claude Code' });
    authorizeHarnessLogin.mockResolvedValue({ code: 'abc' });
    Object.defineProperty(window, 'location', {
      configurable: true,
      writable: true,
      value: { ...original, assign },
    });
  });
  afterEach(() =>
    Object.defineProperty(window, 'location', {
      configurable: true,
      writable: true,
      value: original,
    }),
  );

  it('fills in the code of the link but waits for the person to use it', async () => {
    searchParams = { user_code: 'BCDF-GHJK' };
    render(<ConnectHarness />);
    const next = await enabled('Continue');
    expect(describeDeviceLogin).not.toHaveBeenCalled();
    fireEvent.click(next);
    fireEvent.click(await enabled('Authorize'));
    await screen.findByText('Connected');
    expect(decideDeviceLogin).toHaveBeenCalledWith({
      user_code: 'BCDF-GHJK',
      approve: true,
      agent: 'laptop',
    });
  });

  it('denies a device login', async () => {
    searchParams = { user_code: 'BCDF-GHJK' };
    render(<ConnectHarness />);
    fireEvent.click(await enabled('Continue'));
    fireEvent.click(await enabled('Deny'));
    await screen.findByText('Denied');
    expect(decideDeviceLogin).toHaveBeenCalledWith({ user_code: 'BCDF-GHJK', approve: false });
  });

  it('sends the code of a PKCE login back to the harness', async () => {
    searchParams = PKCE;
    render(<ConnectHarness />);
    fireEvent.click(await enabled('Authorize'));
    await waitFor(() =>
      expect(assign).toHaveBeenCalledWith('http://127.0.0.1:1455/callback?state=st&code=abc'),
    );
  });

  it.each([
    { redirect_uri: 'https://evil.example/callback' },
    { client_id: 'other' },
    { code_challenge_method: 'plain' },
  ])('refuses a malformed request: %o', async (over) => {
    searchParams = { ...PKCE, ...over };
    render(<ConnectHarness />);
    expect(await screen.findByText('Invalid login request')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Authorize' })).toBeNull();
  });
});
