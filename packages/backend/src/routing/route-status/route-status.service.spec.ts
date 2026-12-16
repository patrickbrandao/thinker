import { BadRequestException, NotFoundException } from '@nestjs/common';
import { RouteStatusService } from './route-status.service';

describe('RouteStatusService', () => {
  function make() {
    const virtualRepo = { findOne: jest.fn(), save: jest.fn().mockResolvedValue(undefined) };
    const tierRepo = { findOne: jest.fn(), save: jest.fn().mockResolvedValue(undefined) };
    const discoveryService = { getModelsForAgent: jest.fn().mockResolvedValue([]) };
    const providerKeyService = { getRouteProviderRecords: jest.fn().mockResolvedValue([]) };
    const routingCache = { invalidateAgent: jest.fn() };
    const service = new RouteStatusService(
      virtualRepo as never,
      tierRepo as never,
      discoveryService as never,
      providerKeyService as never,
      routingCache as never,
    );
    return { service, virtualRepo, tierRepo, discoveryService, providerKeyService, routingCache };
  }

  it('returns empty array on withStatus([]) without querying discovery', async () => {
    const { service, discoveryService } = make();
    await expect(service.withStatus('t1', 'a1', [])).resolves.toEqual([]);
    expect(discoveryService.getModelsForAgent).not.toHaveBeenCalled();
  });

  it('computes route_status for a row using a single snapshot', async () => {
    const { service, discoveryService, providerKeyService } = make();
    discoveryService.getModelsForAgent.mockResolvedValueOnce([
      { id: 'gpt-4o', provider: 'openai', authType: 'api_key' },
    ]);
    providerKeyService.getRouteProviderRecords.mockResolvedValueOnce([
      { provider: 'openai', auth_type: 'api_key', is_active: true, label: 'Default' },
    ]);
    const row = {
      override_route: { provider: 'openai', authType: 'api_key' as const, model: 'gpt-4o' },
      fallback_routes: [],
    };
    const out = await service.withStatusOne('t1', 'a1', row);
    expect(out.route_status.override?.status).toBe('active');
    expect(discoveryService.getModelsForAgent).toHaveBeenCalledTimes(1);
  });

  it('disables and re-enables primary and fallback routes on a tier and invalidates cache', async () => {
    const { service, tierRepo, routingCache } = make();
    const row = {
      agent_id: 'a1',
      tier: 'default',
      override_route: { provider: 'openai', authType: 'api_key', model: 'gpt-4o' },
      fallback_routes: [{ provider: 'anthropic', authType: 'api_key', model: 'claude-sonnet' }],
      updated_at: null as unknown,
    };
    tierRepo.findOne.mockResolvedValue(row);

    await service.setDisabled('a1', {
      chain: 'tier',
      key: 'default',
      position: 'primary',
      disabled: true,
    });
    expect((row.override_route as { disabled?: boolean }).disabled).toBe(true);
    expect(tierRepo.save).toHaveBeenCalledWith(row);
    expect(routingCache.invalidateAgent).toHaveBeenCalledWith('a1');

    await service.setDisabled('a1', {
      chain: 'tier',
      key: 'default',
      position: 0,
      disabled: true,
    });
    expect((row.fallback_routes[0] as { disabled?: boolean }).disabled).toBe(true);
  });

  it('rejects invalid inputs, linked global virtual models, and missing chains/positions', async () => {
    const { service, virtualRepo, tierRepo } = make();
    await expect(
      service.setDisabled('a1', {
        chain: 'invalid' as never,
        key: 'default',
        position: 'primary',
        disabled: true,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.setDisabled('a1', { chain: 'tier', key: '', position: 'primary', disabled: true }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.setDisabled('a1', {
        chain: 'tier',
        key: 'default',
        position: -1,
        disabled: true,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);

    virtualRepo.findOne.mockResolvedValueOnce(null);
    await expect(
      service.setDisabled('a1', {
        chain: 'virtual_model',
        key: 'vm-missing',
        position: 'primary',
        disabled: true,
      }),
    ).rejects.toBeInstanceOf(NotFoundException);

    virtualRepo.findOne.mockResolvedValueOnce({ id: 'vm-1', global_id: 'g-1' });
    await expect(
      service.setDisabled('a1', {
        chain: 'virtual_model',
        key: 'vm-1',
        position: 'primary',
        disabled: true,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);

    tierRepo.findOne.mockResolvedValueOnce({
      override_route: null,
      fallback_routes: [],
    });
    await expect(
      service.setDisabled('a1', {
        chain: 'tier',
        key: 'default',
        position: 'primary',
        disabled: true,
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});
