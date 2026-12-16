import { inferProviderFromModel } from 'thinker-shared';
import { PROVIDER_BY_ID_OR_ALIAS } from '../../common/constants/providers';
import { stripVendorPrefix } from '../../common/constants/openai-models';
import type { DiscoveredModel } from '../../model-discovery/model-fetcher';
import { serviceOutputOf } from '../../model-discovery/service-models';
import { openAiModelId } from '../routing-core/public-model-id';
import {
  PROVIDER_ENDPOINTS,
  resolveEndpointKey,
  type ProviderEndpoint,
} from './provider-endpoints';

/**
 * Passthrough routes (ADR-free, maintainer decision 2026-11-05): embeddings,
 * audio transcription and Anthropic token counting go straight to the
 * provider named by the model, with the agent's credential for it. No
 * automatic routing, fallback chain or virtual models: the caller picks the
 * model (harness-chatwoot G1/G2, harness-anthropic-sdk G1).
 */

export type PassthroughKind = 'embeddings' | 'transcriptions' | 'count_tokens' | 'input_tokens';

export interface PassthroughTarget {
  /** Registry id of the provider (`openai`, `mistral`, ...). */
  provider: string;
  /** Model id as the provider expects it. */
  model: string;
  endpoint: ProviderEndpoint;
}

function targetOf(provider: string, model: string): PassthroughTarget | null {
  const endpointKey = resolveEndpointKey(provider);
  const endpoint = endpointKey ? PROVIDER_ENDPOINTS[endpointKey] : undefined;
  return endpoint ? { provider, model, endpoint } : null;
}

/**
 * The provider and bare model a passthrough request names: the id `/v1/models`
 * publishes for an embedding or transcription model of `catalog`, else
 * `provider/model` when the prefix is a known provider, else the one provider
 * that lists that bare id, else the provider inferred from it.
 * Null when none applies.
 */
export function resolvePassthroughTarget(
  rawModel: unknown,
  catalog: readonly DiscoveredModel[] = [],
): PassthroughTarget | null {
  if (typeof rawModel !== 'string' || !rawModel.trim()) return null;
  const model = rawModel.trim();
  const services = catalog.filter((m) => serviceOutputOf(m) !== null);
  // Not by prefix alone: NVIDIA's own ids start with `nvidia/` too.
  const listed = services.find((m) => openAiModelId(m) === model);
  if (listed) return targetOf(listed.provider, listed.id);
  const slash = model.indexOf('/');
  const prefixed =
    slash > 0 ? PROVIDER_BY_ID_OR_ALIAS.get(model.slice(0, slash).toLowerCase()) : undefined;
  if (prefixed) return targetOf(prefixed.id, model.slice(slash + 1));
  const carriers = new Set(services.filter((m) => m.id === model).map((m) => m.provider));
  if (carriers.size === 1) return targetOf([...carriers][0]!, model);
  const provider = inferProviderFromModel(model);
  return provider ? targetOf(provider, stripVendorPrefix(model)) : null;
}

function joinBase(base: string, path: string): string {
  const clean = base.replace(/\/+$/, '');
  if (clean.endsWith('/v1') && path.startsWith('/v1/')) {
    return `${clean}${path.slice('/v1'.length)}`;
  }
  return `${clean}${path}`;
}

/**
 * The upstream URL for a passthrough kind, or null when the provider's wire
 * format has no such route. OpenAI-compatible endpoints serve embeddings and
 * transcriptions next to chat completions; Anthropic serves count_tokens next
 * to messages. Accepts an optional resolved connection base URL (override or
 * region) so passthrough routes honour ADR 0012 account URLs.
 */
export function passthroughUrl(
  target: PassthroughTarget,
  kind: PassthroughKind,
  baseUrlOverride?: string | null,
): string | null {
  const { endpoint, model } = target;
  const base = baseUrlOverride?.trim() || endpoint.baseUrl;
  const path = endpoint.buildPath(model);
  if (kind === 'count_tokens') {
    if (endpoint.format !== 'anthropic' || !path.endsWith('/messages')) return null;
    return joinBase(base, `${path}/count_tokens`);
  }
  if (kind === 'input_tokens') {
    return target.provider === 'openai' ? joinBase(base, '/v1/responses/input_tokens') : null;
  }
  if (endpoint.format !== 'openai' || !path.endsWith('/chat/completions')) return null;
  const suffix = kind === 'embeddings' ? '/embeddings' : '/audio/transcriptions';
  return joinBase(base, `${path.slice(0, -'/chat/completions'.length)}${suffix}`);
}

/** Fields Anthropic's count_tokens accepts (it rejects the rest of a Messages body). */
const COUNT_TOKENS_FIELDS = [
  'model',
  'messages',
  'system',
  'tools',
  'tool_choice',
  'thinking',
  'mcp_servers',
];

/** Fields OpenAI's `responses/input_tokens` accepts. */
const INPUT_TOKENS_FIELDS = [
  'input',
  'instructions',
  'tools',
  'tool_choice',
  'parallel_tool_calls',
  'reasoning',
  'text',
  'truncation',
];

export function countTokensBody(
  body: Record<string, unknown>,
  model: string,
  kind: 'count_tokens' | 'input_tokens' = 'count_tokens',
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const field of kind === 'input_tokens' ? INPUT_TOKENS_FIELDS : COUNT_TOKENS_FIELDS) {
    if (body[field] !== undefined) out[field] = body[field];
  }
  out.model = model;
  return out;
}
