import { jest } from '@jest/globals';
import { ForbiddenException } from '@nestjs/common';
import { CustomProviderController } from './custom-provider.controller';
import { CustomProviderService } from './custom-provider.service';

describe('CustomProviderController.probe egress scoping (task 188)', () => {
  const ctx = {
    tenantId: 'tenant-1',
    userId: 'user-1',
    role: 'admin',
    tenantRoles: { 'tenant-1': 'admin' },
  } as never;

  function makeController() {
    const customProviderService = {
      loadStoredApiKey: jest.fn(async () => 'sk-stored'),
      primaryConnectionId: jest.fn(async () => 'conn-custom-1'),
      probeModels: jest.fn(async () => [{ model_name: 'm1' }]),
      probeLocal: jest.fn(async () => ({ models: [{ model_name: 'llama3' }], reachable: true })),
    };
    const resolveAgentService = {
      resolve: jest.fn(async () => ({ id: 'agent-1', tenant_id: 'tenant-1' })),
    };
    const providerService = {};
    const egress = {
      runForConnection: jest.fn(
        async (
          _tenantId: string,
          _provider: string,
          _connId: string | null,
          run: () => Promise<unknown>,
        ) => run(),
      ),
    };
    const controller = new CustomProviderController(
      customProviderService as never,
      providerService as never,
      resolveAgentService as never,
      egress as never,
    );
    return { controller, customProviderService, egress };
  }

  it('passes real connectionId and api_key authKind when probing an existing custom provider', async () => {
    const { controller, customProviderService, egress } = makeController();
    await controller.probe(ctx, 'default', {
      provider_id: 'prov-1',
      base_url: 'https://custom.example.com/v1',
      api_kind: 'openai',
    } as never);

    expect(customProviderService.primaryConnectionId).toHaveBeenCalledWith('tenant-1', 'prov-1');
    expect(egress.runForConnection).toHaveBeenCalledWith(
      'tenant-1',
      'custom:prov-1',
      'conn-custom-1',
      expect.any(Function),
      'api_key',
    );
  });

  it('passes real connectionId and local authKind when probing an existing local server', async () => {
    const { controller, egress } = makeController();
    await controller.probe(ctx, 'default', {
      provider_id: 'prov-local-1',
      local_type: 'ollama',
      local_config: { host: '127.0.0.1', port: 11434 },
    } as never);

    expect(egress.runForConnection).toHaveBeenCalledWith(
      'tenant-1',
      'custom:prov-local-1',
      'conn-custom-1',
      expect.any(Function),
      'local',
    );
  });

  it('uses local:<type> default via runForConnection when probing a new local server without provider_id', async () => {
    const { controller, egress } = makeController();
    await controller.probe(ctx, 'default', {
      local_type: 'ollama',
      local_config: { host: '127.0.0.1', port: 11434 },
    } as never);

    expect(egress.runForConnection).toHaveBeenCalledWith(
      'tenant-1',
      'ollama',
      null,
      expect.any(Function),
      'local',
    );
  });

  it('blocks non-owner admin from redirecting custom provider base_url host while keeping a stored key (task 032)', async () => {
    const repo = {
      findOne: jest.fn(async () => ({
        id: 'prov-1',
        tenant_id: 'tenant-1',
        name: 'Corp GW',
        base_url: 'https://orig.example.com/v1',
        local_type: null,
        models: [],
      })),
      save: jest.fn(async (v: unknown) => v),
    };
    const providerService = {
      getProviders: jest.fn(async () => [
        { id: 'tp-1', provider: 'custom:prov-1', api_key_encrypted: 'enc:secret' },
      ]),
    };
    const service = new CustomProviderService(
      repo as never,
      providerService as never,
      { invalidateTenant: jest.fn() } as never,
      { reload: jest.fn(async () => undefined) } as never,
      { getAll: jest.fn(() => []) } as never,
      { emit: jest.fn() } as never,
    );

    await expect(
      service.update(
        'prov-1',
        'tenant-1',
        { base_url: 'https://attacker.example.com/v1' } as never,
        'user-1',
        { allowPrivate: false, canRedirectCredential: false },
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(repo.save).not.toHaveBeenCalled();
  });
});
