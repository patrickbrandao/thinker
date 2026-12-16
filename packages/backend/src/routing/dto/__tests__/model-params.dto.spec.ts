import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { DeleteModelParamsBodyDto, SetModelParamsBodyDto } from '../model-params.dto';

describe('model-params DTOs', () => {
  describe('SetModelParamsBodyDto', () => {
    it('accepts a well-formed body with arbitrary param keys', () => {
      const dto = plainToInstance(SetModelParamsBodyDto, {
        scope: 'tier:default',
        provider: 'anthropic',
        authType: 'api_key',
        model: 'claude-sonnet-4-6',
        params: { thinking: { type: 'enabled', budget_tokens: 4096 } },
      });
      expect(validateSync(dto)).toHaveLength(0);
    });

    it('rejects unknown authType values', () => {
      const dto = plainToInstance(SetModelParamsBodyDto, {
        scope: 'tier:default',
        provider: 'deepseek',
        authType: 'bogus',
        model: 'deepseek-v4',
        params: { thinking: { type: 'disabled' } },
      });
      expect(validateSync(dto).length).toBeGreaterThan(0);
    });

    it('rejects when scope or params are missing', () => {
      const dto = plainToInstance(SetModelParamsBodyDto, {
        provider: 'deepseek',
        authType: 'api_key',
        model: 'deepseek-v4',
      });
      expect(validateSync(dto).length).toBeGreaterThan(0);
    });

    it('rejects params that are not a JSON object', () => {
      const dto = plainToInstance(SetModelParamsBodyDto, {
        scope: 'tier:default',
        provider: 'deepseek',
        authType: 'api_key',
        model: 'deepseek-v4',
        params: { temperature: Number.NaN },
      });
      expect(validateSync(dto).length).toBeGreaterThan(0);
    });

    it('rejects params nested beyond the validator depth limit', () => {
      let params: Record<string, unknown> = { value: 'enabled' };
      for (let index = 0; index < 120; index += 1) {
        params = { nested: params };
      }

      const dto = plainToInstance(SetModelParamsBodyDto, {
        scope: 'tier:default',
        provider: 'deepseek',
        authType: 'api_key',
        model: 'deepseek-v4',
        params,
      });

      expect(validateSync(dto).length).toBeGreaterThan(0);
    });

    it('accepts virtual:<id> scopes and rejects freeform or legacy specificity scopes on write', () => {
      const validVirtual = plainToInstance(SetModelParamsBodyDto, {
        scope: 'virtual:550e8400-e29b-41d4-a716-446655440000',
        provider: 'anthropic',
        authType: 'api_key',
        model: 'claude-sonnet-4-6',
        params: { thinking: { type: 'enabled' } },
      });
      expect(validateSync(validVirtual)).toHaveLength(0);

      for (const badScope of [
        'arbitrary-scope',
        'tier:',
        'virtual:',
        'virtual:foo/bar',
        'specificity:coding',
        `tier:${'a'.repeat(65)}`,
      ]) {
        const dto = plainToInstance(SetModelParamsBodyDto, {
          scope: badScope,
          provider: 'anthropic',
          authType: 'api_key',
          model: 'claude-sonnet-4-6',
          params: { thinking: { type: 'enabled' } },
        });
        expect(validateSync(dto).length).toBeGreaterThan(0);
      }
    });

    it('rejects oversized provider or model fields', () => {
      const longProvider = plainToInstance(SetModelParamsBodyDto, {
        scope: 'tier:default',
        provider: 'p'.repeat(101),
        authType: 'api_key',
        model: 'gpt-5',
        params: { reasoning: { effort: 'high' } },
      });
      expect(validateSync(longProvider).length).toBeGreaterThan(0);

      const longModel = plainToInstance(SetModelParamsBodyDto, {
        scope: 'tier:default',
        provider: 'openai',
        authType: 'api_key',
        model: 'm'.repeat(257),
        params: { reasoning: { effort: 'high' } },
      });
      expect(validateSync(longModel).length).toBeGreaterThan(0);
    });
  });

  describe('DeleteModelParamsBodyDto', () => {
    it('accepts tier, virtual, and legacy specificity scopes for cleanup', () => {
      for (const scope of ['tier:default', 'virtual:vm-1', 'specificity:coding']) {
        const dto = plainToInstance(DeleteModelParamsBodyDto, {
          scope,
          provider: 'deepseek',
          authType: 'api_key',
          model: 'deepseek-v4',
        });
        expect(validateSync(dto)).toHaveLength(0);
      }
    });

    it('rejects malformed scopes and empty or oversized fields', () => {
      for (const payload of [
        { scope: '', provider: '', authType: 'api_key', model: 'deepseek-v4' },
        { scope: 'freeform', provider: 'deepseek', authType: 'api_key', model: 'deepseek-v4' },
        { scope: 'tier:default', provider: 'p'.repeat(101), authType: 'api_key', model: 'm' },
        {
          scope: 'tier:default',
          provider: 'deepseek',
          authType: 'api_key',
          model: 'm'.repeat(257),
        },
      ]) {
        const dto = plainToInstance(DeleteModelParamsBodyDto, payload);
        expect(validateSync(dto).length).toBeGreaterThan(0);
      }
    });
  });
});
