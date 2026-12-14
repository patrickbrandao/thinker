import { knownModelRetirement } from 'thinker-shared';
import type { DiscoveredModel } from './model-fetcher';

/** A model's retirement date: the provider's own listing first, then the announced table. */
export function modelRetiresAt(
  model: Pick<DiscoveredModel, 'id' | 'retiresAt'>,
  provider: string,
  authType: string | null | undefined,
): string | null {
  return model.retiresAt ?? knownModelRetirement(provider, authType, model.id);
}

/**
 * The model with its retirement date filled in, or null once that date
 * passed: a retired id answers an error, so the catalog (and with it the
 * routes and the proxy) stops offering it even before a rediscovery drops it.
 */
export function withRetirement(
  model: DiscoveredModel,
  provider: string,
  authType: string | null | undefined,
  now: number = Date.now(),
): DiscoveredModel | null {
  const retiresAt = modelRetiresAt(model, provider, authType);
  if (!retiresAt) return model;
  if (Date.parse(retiresAt) <= now) return null;
  return model.retiresAt === retiresAt ? model : { ...model, retiresAt };
}
