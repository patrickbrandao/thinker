import type { CatalogProvider, ModelsDevModelEntry } from '../../database/models-dev-sync.service';
import type {
  CustomProviderApiKind,
  CustomProviderModel,
} from '../../entities/custom-provider.entity';
import { PROVIDER_BY_ID_OR_ALIAS } from '../../common/constants/providers';
import { PROVIDER_ENDPOINTS } from '../proxy/provider-endpoints';

/** A models.dev provider that becomes a custom provider once the user pastes a key. */
export interface ProviderTemplate {
  id: string;
  name: string;
  base_url: string;
  api_kind: CustomProviderApiKind;
  /** The provider's own documentation, where the key is usually explained. */
  doc_url: string | null;
  model_count: number;
}

/** The API a models.dev provider speaks, read from the AI SDK package it names. */
const KIND_BY_PACKAGE: Readonly<Record<string, CustomProviderApiKind>> = {
  '@ai-sdk/openai-compatible': 'openai',
  '@ai-sdk/anthropic': 'anthropic',
  '@ai-sdk/openai': 'responses',
};

const NAME_MAX_LENGTH = 50;

function httpsUrl(value: string | undefined): URL | null {
  if (!value || value.includes('${')) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url : null;
  } catch {
    return null;
  }
}

let builtInHosts: ReadonlySet<string> | undefined;
function isBuiltInHost(host: string): boolean {
  builtInHosts ??= new Set(
    Object.values(PROVIDER_ENDPOINTS).flatMap((e) => httpsUrl(e.baseUrl)?.host ?? []),
  );
  return builtInHosts.has(host);
}

/** The catalog name within what a custom provider name may hold. */
function templateName(provider: CatalogProvider): string {
  const clean = (value: string) =>
    value
      .normalize('NFKD')
      .replace(/\p{M}+/gu, '')
      .replace(/[^a-zA-Z0-9 ._-]+/g, ' ')
      .replace(/ +/g, ' ')
      .slice(0, NAME_MAX_LENGTH)
      .trim();
  return clean(provider.name) || clean(provider.id);
}

/**
 * The template of one catalog provider, or null when a custom provider can't
 * reach it as published: an API Thinker doesn't speak, a URL with account
 * placeholders, or a path other than `/v1`, the one custom endpoints build.
 * Providers Thinker already has built in are left out too.
 */
export function providerTemplate(provider: CatalogProvider): ProviderTemplate | null {
  const kind = KIND_BY_PACKAGE[provider.npm ?? ''];
  const url = httpsUrl(provider.api);
  if (!kind || !url || url.search || url.hash) return null;
  const path = url.pathname.replace(/\/+$/, '');
  if (!path.endsWith('/v1')) return null;
  if (PROVIDER_BY_ID_OR_ALIAS.has(provider.id.toLowerCase()) || isBuiltInHost(url.host)) {
    return null;
  }
  const name = templateName(provider);
  if (!name) return null;
  return {
    id: provider.id,
    name,
    base_url: `${url.origin}${path}`,
    api_kind: kind,
    doc_url: httpsUrl(provider.doc)?.href ?? null,
    model_count: provider.modelCount,
  };
}

const perMillion = (price: number | null) =>
  price === null ? undefined : Number((price * 1_000_000).toFixed(6));

/** A catalog model as the custom provider form takes it. */
export function templateModel(entry: ModelsDevModelEntry): CustomProviderModel {
  const input = perMillion(entry.inputPricePerToken);
  const output = perMillion(entry.outputPricePerToken);
  return {
    model_name: entry.id,
    ...(input !== undefined ? { input_price_per_million_tokens: input } : {}),
    ...(output !== undefined ? { output_price_per_million_tokens: output } : {}),
    ...(entry.contextWindow ? { context_window: entry.contextWindow } : {}),
  };
}
