import 'reflect-metadata';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { MIN_ROLE_KEY } from '../common/decorators/roles.decorator';
import type { TenantContext } from '../common/decorators/tenant-context.decorator';
import { ADMIN_KEY_PREFIX } from '../common/services/api-key-auth.service';
import { CLI_KEY_NAME } from './cli-auth.service';
import { ApiKeysController } from './api-keys.controller';

describe('ApiKeysController', () => {
  const ctx = {
    tenantId: 't1',
    userId: 'u1',
    role: 'admin',
    isInstanceAdmin: false,
  } as TenantContext;
  const req = { headers: {}, socket: { remoteAddress: '127.0.0.1' } } as never;

  function make() {
    const repo = {
      insert: jest.fn().mockResolvedValue(undefined),
      findOne: jest.fn(),
      delete: jest.fn().mockResolvedValue(undefined),
    };
    const ds = {
      query: jest.fn().mockResolvedValue([]),
    };
    const controller = new ApiKeysController(repo as never, ds as never);
    return { controller, repo, ds };
  }

  it('requires admin role including reads', () => {
    expect(Reflect.getMetadata(MIN_ROLE_KEY, ApiKeysController)).toEqual({
      role: 'admin',
      includeReads: true,
    });
  });

  it('lists keys with admin/cli kind classification and returns empty without tenant', async () => {
    const { controller, ds } = make();
    await expect(controller.list({ tenantId: null } as TenantContext)).resolves.toEqual({
      keys: [],
    });

    ds.query.mockResolvedValueOnce([
      { id: '1', name: 'CI', key_prefix: 'thk_adm_1', created_at: '2026-01-01' },
      { id: '2', name: CLI_KEY_NAME, key_prefix: 'thk_pat_1', created_at: '2026-01-02' },
    ]);
    const out = await controller.list(ctx);
    expect(out.keys.map((k) => k.kind)).toEqual(['admin', 'cli']);
  });

  it('creates a hashed management key with prefix and optional expiry', async () => {
    const { controller, repo } = make();
    const created = await controller.create({ name: '  Deploy  ', expires_in_days: 30 }, ctx, req);
    expect(created.name).toBe('Deploy');
    expect(created.key.startsWith(ADMIN_KEY_PREFIX)).toBe(true);
    expect(created.expires_at).not.toBeNull();
    expect(repo.insert).toHaveBeenCalledWith(
      expect.objectContaining({
        tenant_id: 't1',
        created_by_user_id: 'u1',
        key: null,
        name: 'Deploy',
      }),
    );
  });

  it('rejects create without tenant/user or with reserved/blank name', async () => {
    const { controller } = make();
    await expect(
      controller.create({ name: 'CI' }, { tenantId: null, userId: 'u1' } as TenantContext, req),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(controller.create({ name: '   ' }, ctx, req)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await expect(controller.create({ name: CLI_KEY_NAME }, ctx, req)).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('revokes an existing key and throws NotFoundException when absent', async () => {
    const { controller, repo } = make();
    repo.findOne.mockResolvedValueOnce(null);
    await expect(controller.revoke('missing', ctx, req)).rejects.toBeInstanceOf(NotFoundException);

    repo.findOne.mockResolvedValueOnce({ id: 'k1', name: 'CI', tenant_id: 't1' });
    await expect(controller.revoke('k1', ctx, req)).resolves.toEqual({ revoked: true, id: 'k1' });
    expect(repo.delete).toHaveBeenCalledWith({ id: 'k1' });
  });
});
