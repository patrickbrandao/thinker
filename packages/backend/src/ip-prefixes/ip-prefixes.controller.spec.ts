import 'reflect-metadata';
import { NotFoundException } from '@nestjs/common';
import { MIN_ROLE_KEY } from '../common/decorators/roles.decorator';
import type { TenantContext } from '../common/decorators/tenant-context.decorator';
import { IpPrefixesController } from './ip-prefixes.controller';

describe('IpPrefixesController', () => {
  const ctx = {
    tenantId: 't1',
    userId: 'u1',
    role: 'admin',
    isInstanceAdmin: false,
  } as TenantContext;

  function make() {
    const lists = {
      list: jest.fn().mockResolvedValue([{ id: 'l1' }]),
      get: jest.fn().mockResolvedValue({ id: 'l1' }),
      create: jest.fn().mockResolvedValue({ id: 'l2' }),
      update: jest.fn().mockResolvedValue({ id: 'l1' }),
      remove: jest.fn().mockResolvedValue({ deleted: true }),
      getRestriction: jest.fn().mockResolvedValue({ enabled: true, listIds: ['l1'] }),
      setRestriction: jest.fn().mockResolvedValue({ enabled: true, listIds: ['l1'] }),
    };
    const tenantCache = { ensureForUser: jest.fn().mockResolvedValue('t-new') };
    const controller = new IpPrefixesController(lists as never, tenantCache as never);
    return { controller, lists, tenantCache };
  }

  it('requires admin role including reads at the controller level', () => {
    expect(Reflect.getMetadata(MIN_ROLE_KEY, IpPrefixesController)).toEqual({
      role: 'admin',
      includeReads: true,
    });
  });

  it('delegates list, get, create, update, remove and key restriction endpoints', async () => {
    const { controller, lists } = make();
    await expect(controller.list(ctx)).resolves.toEqual([{ id: 'l1' }]);
    await expect(controller.get(ctx, 'l1')).resolves.toEqual({ id: 'l1' });
    await expect(controller.create(ctx, { name: 'Office' })).resolves.toEqual({ id: 'l2' });
    await expect(controller.update(ctx, 'l1', { name: 'HQ' })).resolves.toEqual({ id: 'l1' });
    await expect(controller.remove(ctx, 'l1', 'true')).resolves.toEqual({ deleted: true });
    expect(lists.remove).toHaveBeenCalledWith('t1', 'l1', true);
    await expect(controller.getRestriction(ctx, 'bot', 'k1')).resolves.toEqual({
      enabled: true,
      listIds: ['l1'],
    });
    await expect(
      controller.setRestriction(ctx, 'bot', 'k1', { enabled: false, listIds: [] }),
    ).resolves.toEqual({ enabled: true, listIds: ['l1'] });
  });

  it('provisions a tenant via ensureForUser on create when ctx.tenantId is null', async () => {
    const { controller, lists, tenantCache } = make();
    await controller.create({ tenantId: null, userId: 'u1' } as TenantContext, { name: 'LAN' });
    expect(tenantCache.ensureForUser).toHaveBeenCalledWith('u1');
    expect(lists.create).toHaveBeenCalledWith('t-new', 'u1', { name: 'LAN' });
  });

  it('propagates service errors (e.g. NotFoundException)', async () => {
    const { controller, lists } = make();
    lists.get.mockRejectedValueOnce(new NotFoundException('not found'));
    await expect(controller.get(ctx, 'missing')).rejects.toBeInstanceOf(NotFoundException);
  });
});
