import type { Repository } from 'typeorm';
import type { CustomProvider } from '../../entities/custom-provider.entity';
import { localRuntimeParams } from './local-runtime-params';
import { ProviderParamSpecService } from './provider-param-spec.service';
import { RoutingCacheService } from './routing-cache.service';

const paths = (...args: Parameters<typeof localRuntimeParams>) =>
  localRuntimeParams(...args).map((p) => p.path);

describe('localRuntimeParams', () => {
  it('offers everything but a guessed effort while the reasoning support is unknown', () => {
    const model = { model_name: 'm', capabilities: ['tools' as const] };
    for (const type of ['lmstudio', 'ollama'] as const) {
      expect(paths(type, model)).toContain('temperature');
      expect(paths(type, model)).not.toContain('reasoning_effort');
    }
    // llama-server takes a level it does not know the model for: it passes as it is.
    expect(
      localRuntimeParams('llamacpp', model).find((p) => p.path === 'reasoning_effort')?.values,
    ).toContain('max');
  });

  it('lists effort only for a model that takes levels', () => {
    expect(paths('ollama', { model_name: 'm', unsupported: ['reasoning'] })).not.toContain(
      'reasoning_effort',
    );
    expect(
      paths('ollama', {
        model_name: 'm',
        capabilities: ['reasoning'],
        reasoning: { efforts: [] },
      }),
    ).not.toContain('reasoning_effort');
  });

  it('shows the values the server applies as defaults', () => {
    const params = localRuntimeParams('llamacpp', {
      model_name: 'm',
      unsupported: ['reasoning'],
      params: { temperature: 0.6 },
    });
    expect(params.find((p) => p.path === 'temperature')?.default).toBe(0.6);
    expect(params.find((p) => p.path === 'top_p')).not.toHaveProperty('default');
  });
});

describe('ProviderParamSpecService for a local server', () => {
  const row = {
    id: 'u1',
    tenant_id: 't1',
    local_type: 'lmstudio',
    models: [
      {
        model_name: 'google/gemma',
        capabilities: ['reasoning'],
        reasoning: { efforts: ['none', 'medium'], default: 'medium' },
      },
    ],
  } as unknown as CustomProvider;

  it('answers by full or raw model id, only to its organization, and drops its cache', async () => {
    const findOne = jest.fn().mockResolvedValue(row);
    const cache = new RoutingCacheService();
    const service = new ProviderParamSpecService(
      { findOne } as unknown as Repository<CustomProvider>,
      cache,
    );
    const specs = await service.getSpecs('custom:u1', 'local', 'custom:u1/google/gemma', 't1');
    expect(specs.find((s) => s.path === 'reasoning_effort')).toMatchObject({
      provider: 'custom:u1',
      authType: 'local',
      values: ['none', 'medium'],
      default: 'medium',
    });
    expect(await service.getSpecs('custom:u1', 'local', 'google/gemma')).toHaveLength(specs.length);
    expect(await service.getSpecs('custom:u1', 'local', 'google/gemma', 'other')).toEqual([]);
    expect(findOne).toHaveBeenCalledTimes(1);
    cache.invalidateTenant('t1');
    await service.getSpecs('custom:u1', 'local', 'google/gemma');
    expect(findOne).toHaveBeenCalledTimes(2);
  });
});
