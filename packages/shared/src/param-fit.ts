/**
 * How a route that lacks something a request uses is handled (virtual models).
 * - `adapt`: send to the route in chain order and fit the body to it
 *   (effort moved to a supported level, unsupported params removed).
 * - `require`: skip routes that lack a capability the request uses (images,
 *   tools, reasoning, JSON schema); when none has it, adapt on the first one.
 */
export const CAPABILITY_MODES = ['adapt', 'require'] as const;
export type CapabilityMode = (typeof CAPABILITY_MODES)[number];
export const DEFAULT_CAPABILITY_MODE: CapabilityMode = 'adapt';

/**
 * Which supported effort level a request's level becomes when the route lacks
 * it: the `nearest` (ties go down), the highest not above it (`down`), or the
 * lowest not below it (`up`).
 */
export const EFFORT_FITS = ['nearest', 'down', 'up'] as const;
export type EffortFit = (typeof EFFORT_FITS)[number];
export const DEFAULT_EFFORT_FIT: EffortFit = 'nearest';

/** Effort levels across providers, lowest first. */
export const EFFORT_SCALE = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'] as const;

export function isCapabilityMode(value: unknown): value is CapabilityMode {
  return typeof value === 'string' && (CAPABILITY_MODES as readonly string[]).includes(value);
}

export function isEffortFit(value: unknown): value is EffortFit {
  return typeof value === 'string' && (EFFORT_FITS as readonly string[]).includes(value);
}

const rank = (level: string) => (EFFORT_SCALE as readonly string[]).indexOf(level);

/**
 * The supported level a requested effort becomes. Returns the requested level
 * when supported, null when nothing fits (empty list, or a level off the
 * scale that is not supported either). `none` turns reasoning off, so it is
 * never the fit of a request for some reasoning while the model has a level.
 */
export function fitEffortLevel(
  requested: string,
  supported: readonly string[],
  fit: EffortFit = DEFAULT_EFFORT_FIT,
): string | null {
  if (supported.includes(requested)) return requested;
  const want = rank(requested);
  const graded = supported.filter((level) => level !== 'none' && rank(level) >= 0);
  const ranked = (requested !== 'none' && graded.length > 0 ? graded : supported)
    .map((level) => ({ level, r: rank(level) }))
    .filter((e) => e.r >= 0)
    .sort((a, b) => a.r - b.r);
  if (want < 0 || ranked.length === 0) return null;
  const below = [...ranked].reverse().find((e) => e.r < want);
  const above = ranked.find((e) => e.r > want);
  if (fit === 'down') return (below ?? ranked[0]).level;
  if (fit === 'up') return (above ?? ranked[ranked.length - 1]).level;
  if (!below) return above!.level;
  if (!above) return below.level;
  return want - below.r <= above.r - want ? below.level : above.level;
}
