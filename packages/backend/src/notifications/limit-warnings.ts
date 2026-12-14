/**
 * Percent warnings of a limit rule (#765): `warning_thresholds` holds whole
 * percentages of the rule's threshold (for example 50, 80, 100). Each one
 * fires once per period, the first time consumption reaches it.
 */
export const MAX_WARNING_THRESHOLDS = 10;
export const MIN_WARNING_PERCENT = 1;
export const MAX_WARNING_PERCENT = 1000;

/** Share of the limit used, in whole percent (rounded down, so 99.9% is not 100%). */
export function limitPercent(actual: number, threshold: number): number {
  const limit = Number(threshold);
  if (!Number.isFinite(limit) || limit <= 0) return 0;
  return Math.floor((Number(actual) / limit) * 100 + 1e-9);
}

/** Sorted, de-duplicated list; anything that is not a whole number in range is dropped. */
export function normalizeWarningThresholds(values: unknown): number[] {
  if (!Array.isArray(values)) return [];
  const out = new Set<number>();
  for (const value of values) {
    const n = Number(value);
    if (Number.isInteger(n) && n >= MIN_WARNING_PERCENT && n <= MAX_WARNING_PERCENT) out.add(n);
  }
  return [...out].sort((a, b) => a - b);
}

/** The warning percentages consumption has reached, ascending. */
export function crossedWarnings(
  warnings: readonly number[] | null | undefined,
  actual: number,
  threshold: number,
): number[] {
  const used = limitPercent(actual, threshold);
  return normalizeWarningThresholds(warnings ?? []).filter((p) => used >= p);
}

/** `notification_logs.alert_type` of one warning; fits the column's 8 characters. */
export function warningAlertType(percent: number): `warn${number}` {
  return `warn${percent}`;
}
