export function modelParamsScopeForTier(tier: string): string {
  return `tier:${tier}`;
}

/**
 * Scope of the routes of a virtual model's own chain (ADR 0004). Routes the
 * chain borrows from the Default tier keep `tier:default`.
 */
export function modelParamsScopeForVirtualModel(virtualModelId: string): string {
  return `virtual:${virtualModelId}`;
}

export interface ModelParamsRoutingScopeInput {
  tier: string;
}

export function modelParamsScopeForRouting(input: ModelParamsRoutingScopeInput): string {
  return modelParamsScopeForTier(input.tier);
}
