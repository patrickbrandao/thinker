import type { ModelRoute } from 'thinker-shared';
import type { DiscoveredModel } from '../../model-discovery/model-fetcher';
import { catalogModelMatchesRoute } from '../virtual-models/model-list-scope';
import { hasAudioInput } from './media-parts';
import type { ModelFacts } from './model-list-facts';

/** Capabilities a request body uses that a route may lack. */
export interface RequestNeeds {
  image: boolean;
  audio: boolean;
  tools: boolean;
  reasoning: boolean;
  jsonSchema: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

const IMAGE_PART_TYPES = new Set(['image_url', 'image', 'input_image']);

/** Whether any message or input item carries an image part. */
function hasImagePart(items: unknown): boolean {
  if (!Array.isArray(items)) return false;
  for (const item of items) {
    if (!isRecord(item)) continue;
    if (typeof item.type === 'string' && IMAGE_PART_TYPES.has(item.type)) return true;
    if (Array.isArray(item.content) && hasImagePart(item.content)) return true;
  }
  return false;
}

const OFF_EFFORTS = new Set(['none']);

/**
 * What a request uses, on any of the three proxy surfaces (Chat Completions,
 * Responses, Anthropic Messages).
 */
export function requestNeeds(body: Record<string, unknown>): RequestNeeds {
  const reasoning = isRecord(body.reasoning) ? body.reasoning : undefined;
  const outputConfig = isRecord(body.output_config) ? body.output_config : undefined;
  const thinking = isRecord(body.thinking) ? body.thinking : undefined;
  const effort = body.reasoning_effort ?? reasoning?.effort ?? outputConfig?.effort;
  const responseFormat = isRecord(body.response_format) ? body.response_format : undefined;
  const textFormat =
    isRecord(body.text) && isRecord(body.text.format) ? body.text.format : undefined;
  return {
    image: hasImagePart(body.messages) || hasImagePart(body.input),
    audio: hasAudioInput(body),
    tools: Array.isArray(body.tools) && body.tools.length > 0,
    reasoning:
      (typeof effort === 'string' && !OFF_EFFORTS.has(effort)) ||
      thinking?.type === 'enabled' ||
      thinking?.type === 'adaptive',
    jsonSchema:
      responseFormat?.type === 'json_schema' ||
      textFormat?.type === 'json_schema' ||
      isRecord(outputConfig?.format),
  };
}

const anyNeed = (needs: RequestNeeds) =>
  needs.image || needs.audio || needs.tools || needs.reasoning || needs.jsonSchema;

/**
 * Whether a route serves what the request uses. A capability the catalogs
 * cannot judge counts as served: `require` skips only routes known to lack it.
 */
export function routeServes(needs: RequestNeeds, facts: ModelFacts): boolean {
  if (needs.image && facts.imageInput === false) return false;
  if (needs.audio && facts.audioInput === false) return false;
  if (needs.tools && facts.tools === false) return false;
  if (needs.reasoning && facts.reasoning === false) return false;
  if (needs.jsonSchema && facts.structuredOutputs === false) return false;
  return true;
}

export interface CapabilityPlan {
  routes: ModelRoute[];
  skipped: ModelRoute[];
}

/**
 * `require` mode of a virtual model: keep the routes that serve what the
 * request uses, in chain order. When none does, the chain stays as it is
 * and the per-attempt fit adapts the body on the first route.
 */
export function planCapabilityFit(
  chain: readonly ModelRoute[],
  body: Record<string, unknown>,
  catalog: readonly DiscoveredModel[],
  factsOf: (model: DiscoveredModel) => ModelFacts,
): CapabilityPlan {
  const needs = requestNeeds(body);
  if (!anyNeed(needs)) return { routes: [...chain], skipped: [] };
  const routes: ModelRoute[] = [];
  const skipped: ModelRoute[] = [];
  for (const route of chain) {
    const matches = catalog.filter((model) => catalogModelMatchesRoute(model, route));
    const serves = matches.length === 0 || matches.some((m) => routeServes(needs, factsOf(m)));
    (serves ? routes : skipped).push(route);
  }
  if (routes.length === 0) return { routes: [...chain], skipped: [] };
  return { routes, skipped };
}
