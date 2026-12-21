import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

vi.mock('../../src/services/toast-store.js', () => ({
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
}));

const mockListAdminUsers = vi.fn();
const mockListOrganizations = vi.fn();
const mockCreateAdminUser = vi.fn();
const mockResetUserPassword = vi.fn();

vi.mock('../../src/services/api/organizations.js', () => ({
  listAdminUsers: (...a: unknown[]) => mockListAdminUsers(...a),
  listOrganizations: (...a: unknown[]) => mockListOrganizations(...a),
  createAdminUser: (...a: unknown[]) => mockCreateAdminUser(...a),
  resetUserPassword: (...a: unknown[]) => mockResetUserPassword(...a),
  setInstanceAdmin: vi.fn(),
}));

import { setMe } from '../../src/services/session-store';
import AdminUsers from '../../src/pages/AdminUsers';

const baseUsers = [
  {
    id: 'u-1',
    email: 'alice@example.com',
    name: 'Alice',
    isInstanceAdmin: false,
    mustChangePassword: false,
    createdAt: '2026-05-01T00:00:00Z',
    organizations: [],
  },
  {
    id: 'u-2',
    email: 'bob@example.com',
    name: 'Bob',
    isInstanceAdmin: false,
    mustChangePassword: false,
    createdAt: '2026-05-01T00:00:00Z',
    organizations: [],
  },
];

describe('AdminUsers page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setMe({
      userId: 'u-admin',
      isInstanceAdmin: true,
      mustChangePassword: false,
      organization: { id: 'org-1', name: 'Acme', role: 'owner' },
    });
    mockListAdminUsers.mockResolvedValue({ users: baseUsers });
    mockListOrganizations.mockResolvedValue({ organizations: [] });
  });

  it('keeps the one-time password visible in CreateUserWindow when another user is clicked', async () => {
    mockCreateAdminUser.mockResolvedValue({
      user: { id: 'u-3', email: 'new@example.com', name: 'New' },
      temporaryPassword: 'TMP-ONE-TIME-SECRET',
    });

    render(<AdminUsers />);
    await screen.findByText('Alice');

    fireEvent.click(screen.getByRole('button', { name: /Create user/i }));
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'new@example.com' } });
    fireEvent.submit(screen.getByLabelText('Email').closest('form')!);

    await screen.findByText('TMP-ONE-TIME-SECRET');

    // Clicking an existing user opens EditUserWindow without closing CreateUserWindow.
    fireEvent.click(screen.getByText('Alice'));
    await waitFor(() => expect(screen.getAllByRole('dialog').length).toBe(2));
    expect(screen.getByText('TMP-ONE-TIME-SECRET')).toBeDefined();
  });
});
