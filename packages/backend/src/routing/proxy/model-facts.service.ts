import { Injectable } from '@nestjs/common';
import type { DiscoveredModel } from '../../model-discovery/model-fetcher';
import { resolveModelCapabilityMetadata } from '../../model-discovery/model-capabilities';
import { ModelsDevSyncService } from '../../database/models-dev-sync.service';
import { ProviderParamSpecService } from '../routing-core/provider-param-spec.service';
import { modelFacts, type ModelFacts } from './model-list-facts';

/**
 * Facts of catalog models (model-list-facts.ts) for the proxy, cached per
 * catalog entry: getModelsForAgent returns the same objects until it
 * refreshes, so a steady stream of requests reads them from memory.
 */
@Injectable()
export class ModelFactsService {
  private readonly cache = new WeakMap<DiscoveredModel, Promise<ModelFacts>>();

  constructor(
    private readonly paramSpecs: ProviderParamSpecService,
    private readonly modelsDevSync: ModelsDevSyncService,
  ) {}

  factsFor(model: DiscoveredModel): Promise<ModelFacts> {
    let facts = this.cache.get(model);
    if (!facts) {
      facts = (async () => {
        const [meta, specs] = await Promise.all([
          resolveModelCapabilityMetadata(model, this.paramSpecs, this.modelsDevSync),
          this.paramSpecs.getSpecs(model.provider, model.authType ?? 'api_key', model.id),
        ]);
        return modelFacts(model, specs, meta);
      })();
      this.cache.set(model, facts);
    }
    return facts;
  }

  /** Facts of every model, as a synchronous lookup. */
  async lookup(models: readonly DiscoveredModel[]): Promise<(m: DiscoveredModel) => ModelFacts> {
    const entries = await Promise.all(
      models.map(async (m) => [m, await this.factsFor(m)] as const),
    );
    const map = new Map(entries);
    return (m) => map.get(m)!;
  }
}
