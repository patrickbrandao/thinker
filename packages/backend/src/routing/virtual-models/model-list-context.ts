import { DEFAULT_TIER_SLOT } from 'thinker-shared';
import type { TierAssignment } from '../../entities/tier-assignment.entity';
import { readOverrideRoute } from '../routing-core/route-helpers';
import {
  chainContextWindow,
  snapshotOverrideAvailable,
  tierChainRoutes,
  type ChainContextWindow,
  type RouteSnapshot,
} from './virtual-model-chain';

export type TierContextSource = Pick<
  TierAssignment,
  'tier' | 'override_route' | 'auto_assigned_route' | 'fallback_routes' | 'response_mode'
>;

/**
 * Context window of one tier slot, from a route snapshot: the chain
 * ResolveService.buildResolvedRouteChain would build for it (override and its
 * fallbacks, or the legacy auto-assigned route when there is no usable
 * override), filtered with the slot's own response mode, as resolveForTier
 * does.
 */
export function tierContextWindow(
  tier: TierContextSource,
  snapshot: RouteSnapshot,
): ChainContextWindow {
  const override = readOverrideRoute(tier);
  const overrideAvailable = override ? snapshotOverrideAvailable(override, snapshot) : false;
  return chainContextWindow(tierChainRoutes(tier, overrideAvailable), tier.response_mode, snapshot);
}

export interface AutoContextInput {
  tiers: readonly TierContextSource[];
  snapshot: RouteSnapshot;
}

/**
 * ADR 0004, section 7: `context_length` of the `auto` entry of `/v1/models`:
 * the window of the Default tier's chain (legacy auto-assigned route
 * included). Null (omitted) when the window is unknown or nothing can serve
 * the request. Context-aware routing (#134) moves a too-large request past
 * routes it overflows, but only when another route fits, so the floor stays
 * the size every route can take. Both read windows through snapshotRouteState.
 */
export function autoContextLength(input: AutoContextInput): number | null {
  const defaultTier = input.tiers.find((t) => t.tier === DEFAULT_TIER_SLOT);
  if (!defaultTier) return null;
  const window = tierContextWindow(defaultTier, input.snapshot);
  return window.kind === 'known' ? window.value : null;
}
