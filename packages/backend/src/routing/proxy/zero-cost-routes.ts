import type { ModelRoute } from 'thinker-shared';
import type { DiscoveredModel } from '../../model-discovery/model-fetcher';
import { isLocalOnlyProvider } from '../../common/utils/provider-availability';
import { catalogModelMatchesRoute } from '../virtual-models/model-list-scope';

/**
 * Whether a route is known to cost nothing, for cost limits (#761): local
 * inference (auth `local` or a local-only provider), or a catalog model whose
 * input and output prices are both exactly 0 (free models, a custom provider
 * priced at 0). A model with no known price is not free. Subscriptions are not
 * either: discovery lists them at 0 as a display convention, and some (OpenCode
 * Go) record a per-request cost.
 */
export function isZeroCostRoute(route: ModelRoute, catalog: readonly DiscoveredModel[]): boolean {
  if (route.authType === 'local' || isLocalOnlyProvider(route.provider)) return true;
  if (route.authType === 'subscription') return false;
  const model = catalog.find((m) => catalogModelMatchesRoute(m, route));
  if (!model || model.authType === 'subscription') return false;
  return model.inputPricePerToken === 0 && model.outputPricePerToken === 0;
}

/** Splits a chain into its zero-cost routes (order kept) and the rest. */
export function planZeroCostChain(
  chain: readonly ModelRoute[],
  catalog: readonly DiscoveredModel[],
): { routes: ModelRoute[]; skipped: ModelRoute[] } {
  const routes: ModelRoute[] = [];
  const skipped: ModelRoute[] = [];
  for (const route of chain) (isZeroCostRoute(route, catalog) ? routes : skipped).push(route);
  return { routes, skipped };
}
