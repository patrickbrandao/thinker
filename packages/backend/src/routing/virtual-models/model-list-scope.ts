import { DEFAULT_TIER_SLOT, type ModelRoute } from 'thinker-shared';
import type { DiscoveredModel } from '../../model-discovery/model-fetcher';
import { expandProviderNames } from '../../common/constants/providers';
import { readOverrideRoute } from '../routing-core/route-helpers';
import type { TierContextSource } from './model-list-context';
import {
  buildVirtualModelChain,
  snapshotOverrideAvailable,
  tierChainRoutes,
  type RouteSnapshot,
  type VirtualModelChainSource,
} from './virtual-model-chain';

export interface LinkedRoutesInput {
  tiers: readonly TierContextSource[];
  /** The agent's enabled virtual models. */
  virtuals: readonly VirtualModelChainSource[];
  snapshot: RouteSnapshot;
}

/**
 * Every route `auto` and the enabled virtual models can reach, primaries and
 * fallbacks, for the `restricted` model listing. `auto` covers the Default
 * tier.
 */
export async function collectLinkedRoutes(input: LinkedRoutesInput): Promise<ModelRoute[]> {
  const { snapshot } = input;
  const available = (route: ModelRoute) => snapshotOverrideAvailable(route, snapshot);
  const routes: ModelRoute[] = [];
  for (const tier of input.tiers) {
    if (tier.tier !== DEFAULT_TIER_SLOT) continue;
    const override = readOverrideRoute(tier);
    routes.push(...tierChainRoutes(tier, override ? available(override) : false));
  }
  const defaultTier = input.tiers.find((t) => t.tier === DEFAULT_TIER_SLOT) ?? null;
  for (const virtual of input.virtuals) {
    const chain = await buildVirtualModelChain(virtual, defaultTier, {
      isDefaultOverrideAvailable: available,
    });
    routes.push(...chain.map((entry) => entry.route));
  }
  return routes;
}

/** Whether a catalog model is the target of a route (provider, auth type, model id). */
export function catalogModelMatchesRoute(model: DiscoveredModel, route: ModelRoute): boolean {
  if (model.id !== route.model) return false;
  if (!route.provider) return true;
  if (!expandProviderNames([route.provider]).has(model.provider.toLowerCase())) return false;
  return !route.authType || !model.authType || model.authType === route.authType;
}
