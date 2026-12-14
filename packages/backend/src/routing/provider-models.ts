import { SERVICE_OUTPUTS } from '../model-discovery/service-models';
import type { DiscoveredModel } from '../model-discovery/model-fetcher';
import { modelRetiresAt } from '../model-discovery/model-retirement';
import type { TenantProvider } from '../entities/tenant-provider.entity';
import type { CustomProvider } from '../entities/custom-provider.entity';

/**
 * Workspace model catalog for Providers → Models: every model the
 * workspace's connections offer, one entry per (provider, model id), with the
 * connections ("accounts") that serve it and each account's own price.
 */

export type ModelAccountKind = 'api_key' | 'subscription' | 'local';

export interface ProviderModelAccount {
  connection_id: string;
  label: string;
  auth_type: string;
  kind: ModelAccountKind;
  is_active: boolean;
  input_price_per_token: number | null;
  output_price_per_token: number | null;
  cache_read_price_per_token: number | null;
  cache_write_price_per_token: number | null;
  models_fetched_at: string | null;
}

export interface ProviderModelEntry {
  key: string;
  id: string;
  display_name: string;
  provider: string;
  /** Custom providers: the name the user gave it. */
  provider_name: string | null;
  context_window: number | null;
  capability_reasoning: boolean;
  capability_code: boolean;
  capabilities: string[];
  input_modalities: string[];
  output_modalities: string[];
  supported_endpoints: string[];
  long_context_pricing: DiscoveredModel['longContextPricing'] | null;
  /** When the provider retires the model (ISO instant), if announced. */
  retires_at: string | null;
  accounts: ProviderModelAccount[];
}

const PER_MILLION = 1_000_000;

function kindOf(row: Pick<TenantProvider, 'auth_type'>, custom?: CustomProvider): ModelAccountKind {
  if (row.auth_type === 'local' || custom?.local_type) return 'local';
  return row.auth_type === 'subscription' ? 'subscription' : 'api_key';
}

/**
 * Capabilities the catalog shows and filters by. Deciding, embedding, searching
 * and the like are things a model does, stated only as an output modality.
 */
function catalogCapabilities(
  capabilities: readonly string[] | undefined,
  outputModalities: readonly string[] | undefined,
): string[] {
  const out = new Set((capabilities ?? []).map(String));
  for (const output of ['decisions', ...SERVICE_OUTPUTS]) {
    if (outputModalities?.includes(output)) out.add(output);
  }
  return [...out];
}

export function buildProviderModels(
  rows: TenantProvider[],
  customProviders: CustomProvider[],
  includeInactive: boolean,
): ProviderModelEntry[] {
  const customById = new Map(customProviders.map((cp) => [`custom:${cp.id}`, cp]));
  const byKey = new Map<string, ProviderModelEntry>();

  const entryFor = (
    provider: string,
    id: string,
    seed: () => Omit<ProviderModelEntry, 'accounts' | 'key'>,
  ) => {
    const key = `${provider}::${id}`;
    let entry = byKey.get(key);
    if (!entry) {
      entry = { key, ...seed(), accounts: [] };
      byKey.set(key, entry);
    }
    return entry;
  };

  for (const row of rows) {
    if (!includeInactive && !row.is_active) continue;
    const custom = customById.get(row.provider);
    const kind = kindOf(row, custom);
    const account = (prices: {
      input: number | null;
      output: number | null;
      cacheRead?: number | null;
      cacheWrite?: number | null;
    }): ProviderModelAccount => ({
      connection_id: row.id,
      label: row.label,
      auth_type: row.auth_type,
      kind,
      is_active: row.is_active,
      input_price_per_token: prices.input,
      output_price_per_token: prices.output,
      cache_read_price_per_token: prices.cacheRead ?? null,
      cache_write_price_per_token: prices.cacheWrite ?? null,
      models_fetched_at: row.models_fetched_at ?? null,
    });

    if (custom) {
      for (const m of custom.models ?? []) {
        const entry = entryFor(row.provider, m.model_name, () => ({
          id: m.model_name,
          display_name: m.model_name,
          provider: row.provider,
          provider_name: custom.name,
          context_window: m.context_window ?? null,
          capability_reasoning: m.capabilities?.includes('reasoning') === true,
          capability_code: false,
          // Local servers: `vision` is an input modality and `reasoning` has its own field.
          capabilities: catalogCapabilities(
            (m.capabilities ?? []).filter((c) => c !== 'vision' && c !== 'reasoning'),
            m.output_modalities,
          ),
          input_modalities: custom.local_type
            ? ['text', ...(m.capabilities?.includes('vision') ? ['image'] : [])]
            : [],
          output_modalities: custom.local_type ? [...(m.output_modalities ?? ['text'])] : [],
          supported_endpoints: [],
          long_context_pricing: null,
          retires_at: null,
        }));
        entry.accounts.push(
          account({
            input:
              m.input_price_per_million_tokens != null
                ? m.input_price_per_million_tokens / PER_MILLION
                : null,
            output:
              m.output_price_per_million_tokens != null
                ? m.output_price_per_million_tokens / PER_MILLION
                : null,
          }),
        );
      }
      continue;
    }

    for (const m of row.cached_models ?? []) {
      if (!m?.id) continue;
      const entry = entryFor(row.provider, m.id, () => ({
        id: m.id,
        display_name: m.displayName || m.id,
        provider: row.provider,
        provider_name: null,
        context_window: m.contextWindow ?? null,
        capability_reasoning: !!m.capabilityReasoning,
        capability_code: !!m.capabilityCode,
        capabilities: catalogCapabilities(m.capabilities, m.outputModalities),
        input_modalities: [...(m.inputModalities ?? [])].map(String),
        output_modalities: [...(m.outputModalities ?? [])].map(String),
        supported_endpoints: [...(m.supportedEndpoints ?? [])],
        long_context_pricing: m.longContextPricing ?? null,
        retires_at: null,
      }));
      entry.retires_at ??= modelRetiresAt(m, row.provider, row.auth_type);
      // The widest context any account reports wins.
      if ((m.contextWindow ?? 0) > (entry.context_window ?? 0))
        entry.context_window = m.contextWindow;
      entry.accounts.push(
        account({
          input: m.inputPricePerToken,
          output: m.outputPricePerToken,
          cacheRead: m.cacheReadPricePerToken,
          cacheWrite: m.cacheWritePricePerToken,
        }),
      );
    }
  }

  return [...byKey.values()].sort(
    (a, b) => a.provider.localeCompare(b.provider) || a.display_name.localeCompare(b.display_name),
  );
}
