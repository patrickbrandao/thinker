/**
 * The one routing tier. `auto` always resolves to it; virtual models may
 * continue on it (ADR 0004). The complexity tiers and specificity categories
 * were removed (ADR 0018).
 */
export const DEFAULT_TIER_SLOT = 'default' as const;
export type DefaultTierSlot = typeof DEFAULT_TIER_SLOT;

export const TIER_SLOTS = [DEFAULT_TIER_SLOT] as const;
export type TierSlot = (typeof TIER_SLOTS)[number];

export const TIER_LABELS: Readonly<Record<TierSlot, string>> = {
  default: 'Default',
};

export const TIER_DESCRIPTIONS: Readonly<Record<TierSlot, string>> = {
  default: 'Handles every "auto" request.',
};

/**
 * Tier values that can appear in `agent_messages.routing_tier`: the Default
 * tier, `'direct'` for explicit model overrides and `'playground'` for
 * `/api/v1/playground/run`. Rows written before ADR 0018 may still carry
 * `simple`, `standard`, `complex` or `reasoning`; readers show them as-is.
 */
export const ALL_TIERS = [DEFAULT_TIER_SLOT, 'direct', 'playground'] as const;
export type MessageTier = (typeof ALL_TIERS)[number];

export const TIER_LABELS_ALL: Readonly<Record<MessageTier, string>> = {
  ...TIER_LABELS,
  direct: 'Direct',
  playground: 'Playground',
};
