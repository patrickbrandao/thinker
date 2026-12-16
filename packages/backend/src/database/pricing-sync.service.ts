import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { alertCatalogFailure } from '../common/services/alert-sink';
import { Cron, CronExpression } from '@nestjs/schedule';
import {
  catalogSyncBootWarning,
  describeCatalogSyncSetting,
  isCatalogSyncEnabled,
} from '../common/utils/catalog-sync';
import { loadPricingSnapshot } from '../model-prices/pricing-snapshot';
import { outboundFetch } from '../common/outbound/outbound-proxy';

interface OpenRouterModel {
  id: string;
  name?: string;
  context_length?: number;
  architecture?: {
    input_modalities?: string[];
    output_modalities?: string[];
  };
  pricing?: {
    prompt?: string;
    completion?: string;
  };
}

interface OpenRouterResponse {
  data: OpenRouterModel[];
}

export interface OpenRouterPricingEntry {
  input: number;
  output: number;
  contextWindow?: number;
  displayName?: string;
}

const OPENROUTER_API = 'https://openrouter.ai/api/v1/models';
const FETCH_TIMEOUT_MS = 10000;

@Injectable()
export class PricingSyncService implements OnModuleInit {
  private readonly logger = new Logger(PricingSyncService.name);
  private cache = new Map<string, OpenRouterPricingEntry>();
  private lastFetchedAt: Date | null = null;
  private initialLoad: Promise<void> | null = null;
  private inFlightRefresh: Promise<number> | null = null;

  onModuleInit(): void {
    // Once per boot: this service always loads, and it is the first of the
    // catalog syncs.
    const warning = catalogSyncBootWarning();
    if (warning) this.logger.warn(warning);
    if (!isCatalogSyncEnabled()) {
      this.logger.log(
        `${describeCatalogSyncSetting()}: OpenRouter pricing sync disabled, using bundled data only`,
      );
      this.loadSnapshot();
      return;
    }
    // Kick off the startup fetch WITHOUT blocking boot. A slow or unreachable
    // OpenRouter previously stalled app.listen() — and with it Railway's
    // healthcheck — for up to undici's default header timeout (see #1894).
    // The pricing cache still warms up with real data shortly after the server
    // starts listening; ModelPricingCacheService awaits whenInitialized()
    // before its first reload so that warmup sees populated data.
    this.initialLoad = this.refreshCache()
      .then(() => undefined)
      .catch((err) => {
        this.logger.error(`Startup OpenRouter cache refresh failed: ${err}`);
      });
  }

  /** Resolves once the startup refresh has settled (success or handled error). */
  whenInitialized(): Promise<void> {
    return this.initialLoad ?? Promise.resolve();
  }

  @Cron(CronExpression.EVERY_DAY_AT_3AM)
  async refreshCache(): Promise<number> {
    // Gates the boot fetch, the daily cron and POST /routing/pricing/refresh.
    if (!isCatalogSyncEnabled()) return 0;
    if (this.inFlightRefresh) return this.inFlightRefresh;
    this.inFlightRefresh = this.runRefreshCache().finally(() => {
      this.inFlightRefresh = null;
    });
    return this.inFlightRefresh;
  }

  private async runRefreshCache(): Promise<number> {
    this.logger.log('Refreshing OpenRouter pricing cache...');
    const data = await this.fetchOpenRouterModels();
    if (!data) {
      if (this.cache.size === 0) this.loadSnapshot();
      return 0;
    }
    const count = this.applyModels(data, new Date());
    if (count === 0) {
      if (this.cache.size === 0) this.loadSnapshot();
      return 0;
    }
    this.logger.log(`OpenRouter pricing cache loaded: ${count} models`);
    return count;
  }

  /**
   * Fills the cache from the build-time snapshot (#73), if the image has one.
   * `lastFetchedAt` becomes the snapshot date, so the dashboard shows how old
   * the prices are.
   */
  private loadSnapshot(): void {
    const snapshot = loadPricingSnapshot();
    if (!snapshot) return;
    const count = this.applyModels(snapshot.openrouter as OpenRouterModel[], snapshot.generatedAt);
    this.logger.log(
      `OpenRouter pricing loaded from the build snapshot of ${snapshot.generatedAt.toISOString()}: ${count} models`,
    );
  }

  private applyModels(data: OpenRouterModel[], fetchedAt: Date): number {
    const newCache = new Map<string, OpenRouterPricingEntry>();
    let count = 0;

    for (const model of data) {
      if (!this.isChatCompatible(model)) continue;
      if (!model.pricing) continue;

      const prompt = Number(model.pricing.prompt ?? 0);
      const completion = Number(model.pricing.completion ?? 0);
      if (!Number.isFinite(prompt) || !Number.isFinite(completion)) continue;
      if (prompt < 0 || completion < 0) continue;

      const displayName = this.extractDisplayName(model);
      const entry: OpenRouterPricingEntry = {
        input: prompt,
        output: completion,
        contextWindow: model.context_length ?? undefined,
        displayName: displayName || undefined,
      };

      // Store under full OpenRouter ID only (e.g. "anthropic/claude-opus-4-6")
      // All OpenRouter models are stored under provider "OpenRouter".
      newCache.set(model.id, entry);
      count++;
    }

    if (count === 0 && this.cache.size > 0) {
      this.logger.warn(
        `OpenRouter pricing response yielded 0 chat-compatible models; keeping existing ${this.cache.size}-model cache`,
      );
      alertCatalogFailure(
        'openrouter',
        'OpenRouter API returned 0 usable chat models; previous cache preserved',
      );
      return 0;
    }

    this.cache = newCache;
    this.lastFetchedAt = fetchedAt;
    return count;
  }

  lookupPricing(modelId: string): OpenRouterPricingEntry | null {
    return this.cache.get(modelId) ?? null;
  }

  getAll(): ReadonlyMap<string, OpenRouterPricingEntry> {
    return this.cache;
  }

  getLastFetchedAt(): Date | null {
    return this.lastFetchedAt;
  }

  private async fetchOpenRouterModels(): Promise<OpenRouterModel[] | null> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      const res = await outboundFetch(OPENROUTER_API, { signal: controller.signal });
      if (!res.ok) {
        this.logger.error(`OpenRouter API returned ${res.status}`);
        alertCatalogFailure('openrouter', `OpenRouter API returned HTTP ${res.status}`);
        return null;
      }
      const body = (await res.json()) as OpenRouterResponse;
      return body.data ?? [];
    } catch (err) {
      this.logger.error(`Failed to fetch OpenRouter models: ${err}`);
      alertCatalogFailure('openrouter', `Failed to fetch OpenRouter models: ${err}`);
      return null;
    } finally {
      clearTimeout(timeout);
    }
  }

  extractDisplayName(model: OpenRouterModel): string {
    if (!model.name) return '';
    const colonIdx = model.name.indexOf(': ');
    if (colonIdx !== -1) return model.name.substring(colonIdx + 2);
    return model.name;
  }

  /**
   * Filter to models that accept text input and can produce text output.
   * Uses "includes text" (not "text-only") so multimodal models that
   * also produce text (e.g. GPT-4o) pass through.
   */
  isChatCompatible(model: OpenRouterModel): boolean {
    const inputModalities = model.architecture?.input_modalities?.map((m) => m.toLowerCase());
    if (inputModalities && inputModalities.length > 0 && !inputModalities.includes('text')) {
      return false;
    }

    const outputModalities = model.architecture?.output_modalities?.map((m) => m.toLowerCase());
    if (outputModalities && outputModalities.length > 0) {
      return outputModalities.includes('text');
    }

    return true;
  }
}
