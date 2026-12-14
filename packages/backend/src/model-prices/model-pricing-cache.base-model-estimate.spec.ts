import { ModelPricingCacheService } from './model-pricing-cache.service';
import { PricingSyncService, OpenRouterPricingEntry } from '../database/pricing-sync.service';
import { ModelsDevSyncService, ModelsDevModelEntry } from '../database/models-dev-sync.service';
import { ProviderModelRegistryService } from '../model-discovery/provider-model-registry.service';
import { CustomProvider } from '../entities/custom-provider.entity';
import { Repository } from 'typeorm';

/**
 * #763: a known model served by a host with no price for it is priced at the
 * base model's rate, flagged `estimated`, and only after every other source
 * missed — never over the host's own price or a price the user typed.
 */

const DEEPSEEK_OWN = {
  id: 'deepseek-chat',
  name: 'DeepSeek V3',
  inputPricePerToken: 0.27 / 1_000_000,
  outputPricePerToken: 1.1 / 1_000_000,
};

const DEEPSEEK_RESALE = {
  id: 'deepseek-chat',
  name: 'DeepSeek V3',
  inputPricePerToken: 0.9 / 1_000_000,
  outputPricePerToken: 2.4 / 1_000_000,
};

const ANTHROPIC_SONNET = {
  id: 'claude-sonnet-4-6',
  name: 'Claude Sonnet 4.6',
  inputPricePerToken: 3 / 1_000_000,
  outputPricePerToken: 15 / 1_000_000,
};

/** Only models.dev knows it (a provider outside the registry, such as Azure). */
const AZURE_ONLY = {
  id: 'phi-4',
  name: 'Phi 4',
  inputPricePerToken: 0.125 / 1_000_000,
  outputPricePerToken: 0.5 / 1_000_000,
} as ModelsDevModelEntry;

const CUSTOM_ID = '11111111-2222-3333-4444-555555555555';

const COST = { estimateFromBaseModel: true };

describe('ModelPricingCacheService — base-model price estimate (#763)', () => {
  const build = (customRows: Partial<CustomProvider>[] = []) => {
    const pricingSync = {
      getAll: jest.fn().mockReturnValue(new Map<string, OpenRouterPricingEntry>()),
      whenInitialized: jest.fn().mockResolvedValue(undefined),
    };
    const modelsDevSync = {
      getModelsForProvider: jest.fn().mockImplementation((providerId: string) => {
        if (providerId === 'deepseek') return [DEEPSEEK_OWN];
        // A reseller registered after DeepSeek wins the shared bare key.
        if (providerId === 'opencode-go') return [DEEPSEEK_RESALE];
        if (providerId === 'anthropic') return [ANTHROPIC_SONNET];
        return [];
      }),
      lookupModelAcrossProviders: jest
        .fn()
        .mockImplementation((id: string) => (id === 'phi-4' ? AZURE_ONLY : null)),
      whenInitialized: jest.fn().mockResolvedValue(undefined),
    };
    const registry = { isModelConfirmed: jest.fn().mockReturnValue(null) };
    const customRepo = { find: jest.fn().mockResolvedValue(customRows) };
    return new ModelPricingCacheService(
      pricingSync as unknown as PricingSyncService,
      modelsDevSync as unknown as ModelsDevSyncService,
      registry as unknown as ProviderModelRegistryService,
      customRepo as unknown as Repository<CustomProvider>,
    );
  };

  it("keeps the host's own price and does not flag it", async () => {
    const service = build();
    await service.reload();

    const entry = service.getByModel('deepseek-chat', 'deepseek', 'chat', COST);
    expect(entry!.input_price_per_token).toBe(DEEPSEEK_OWN.inputPricePerToken);
    expect(entry!.estimated).toBeUndefined();
  });

  it('keeps an explicit 0 on a custom provider and does not estimate over it', async () => {
    const service = build([
      {
        id: CUSTOM_ID,
        models: [
          {
            model_name: 'deepseek-chat',
            input_price_per_million_tokens: 0,
            output_price_per_million_tokens: 0,
          },
        ],
      },
    ]);
    await service.reload();

    const entry = service.getByModel(
      `custom:${CUSTOM_ID}/deepseek-chat`,
      `custom:${CUSTOM_ID}`,
      'chat',
      COST,
    );
    expect(entry!.source).toBe('custom');
    expect(entry!.input_price_per_token).toBe(0);
    expect(entry!.output_price_per_token).toBe(0);
    expect(entry!.estimated).toBeUndefined();
  });

  it("estimates a priceless custom model from the owner's price, not a reseller's", async () => {
    const service = build([
      { id: CUSTOM_ID, models: [{ model_name: 'deepseek-ai/DeepSeek-Chat' }] },
    ]);
    await service.reload();

    const entry = service.getByModel(
      `custom:${CUSTOM_ID}/deepseek-ai/DeepSeek-Chat`,
      `custom:${CUSTOM_ID}`,
      'chat',
      COST,
    );
    expect(entry!.estimated).toBe(true);
    expect(entry!.input_price_per_token).toBe(DEEPSEEK_OWN.inputPricePerToken);
    expect(entry!.output_price_per_token).toBe(DEEPSEEK_OWN.outputPricePerToken);
  });

  it('estimates an Azure deployment name from the base model', async () => {
    const service = build();
    await service.reload();

    const entry = service.getByModel('Claude-Sonnet-4-6', 'azure', 'chat', COST);
    expect(entry!.estimated).toBe(true);
    expect(entry!.input_price_per_token).toBe(ANTHROPIC_SONNET.inputPricePerToken);
  });

  it('falls back to models.dev across providers for a model outside the registry', async () => {
    const service = build();
    await service.reload();

    const entry = service.getByModel('azure/phi-4', 'azure', 'chat', COST);
    expect(entry!.estimated).toBe(true);
    expect(entry!.input_price_per_token).toBe(AZURE_ONLY.inputPricePerToken);
  });

  it('flags a custom price that was prefilled from the catalogue', async () => {
    const service = build([
      {
        id: CUSTOM_ID,
        models: [
          {
            model_name: 'deepseek-chat',
            input_price_per_million_tokens: 0.27,
            output_price_per_million_tokens: 1.1,
            price_estimated: true,
          },
        ],
      },
    ]);
    await service.reload();

    expect(service.getByModel(`custom:${CUSTOM_ID}/deepseek-chat`)!.estimated).toBe(true);
  });

  it('returns nothing for an unknown model', async () => {
    const service = build([{ id: CUSTOM_ID, models: [{ model_name: 'my-finetune-v1' }] }]);
    await service.reload();

    expect(
      service.getByModel(`custom:${CUSTOM_ID}/my-finetune-v1`, null, 'chat', COST),
    ).toBeUndefined();
    expect(service.getByModel('totally-unknown-model', 'azure', 'chat', COST)).toBeUndefined();
  });

  it('never estimates decision-endpoint pricing', async () => {
    const service = build();
    await service.reload();

    expect(service.getByModel('Claude-Sonnet-4-6', 'azure', 'decisions', COST)).toBeUndefined();
  });

  it('does not estimate unless the caller asks (routing reads the entry provider)', async () => {
    const service = build();
    await service.reload();

    expect(service.getByModel('Claude-Sonnet-4-6', 'azure')).toBeUndefined();
  });
});
