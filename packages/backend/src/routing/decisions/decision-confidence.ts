import type {
  DecisionIrAnswer,
  DecisionIrBoxCoordinates,
  DecisionIrQuestion,
} from './decision-ir.types';

const SUM_TOLERANCE = 1e-6;

/**
 * Official TypeSafe `choice_confidence` formula:
 * `(max(p) - 1/n) / (1 - 1/n)`, returning `1.0` for `n < 2`.
 */
export function choiceConfidence(probabilities: readonly number[]): number {
  const n = probabilities.length;
  if (n < 2) return 1.0;
  let maxP = -Infinity;
  for (const p of probabilities) {
    if (p > maxP) maxP = p;
  }
  const raw = (maxP - 1 / n) / (1 - 1 / n);
  return Math.max(0.0, Math.min(1.0, raw));
}

/**
 * Official TypeSafe `score_confidence` formula:
 * `max(0, 1 - sum(p_i * |i - m|) / (mean_i |i - (n-1)/2|))`, where `m = argmax(p)`.
 * Returns `1.0` for `n < 2`.
 */
export function scoreConfidence(probabilities: readonly number[]): number {
  const n = probabilities.length;
  if (n < 2) return 1.0;
  let maxP = -Infinity;
  let modeIndex = 0;
  for (let i = 0; i < n; i += 1) {
    if (probabilities[i]! > maxP) {
      maxP = probabilities[i]!;
      modeIndex = i;
    }
  }
  let spread = 0;
  for (let i = 0; i < n; i += 1) {
    spread += probabilities[i]! * Math.abs(i - modeIndex);
  }
  const center = (n - 1) / 2;
  let evenSpreadSum = 0;
  for (let i = 0; i < n; i += 1) {
    evenSpreadSum += Math.abs(i - center);
  }
  const evenSpread = evenSpreadSum / n;
  if (evenSpread === 0) return 1.0;
  return Math.max(0.0, Math.min(1.0, 1 - spread / evenSpread));
}

export interface NormalizedDistribution {
  probabilities: Record<string, number>;
  orderedValues: number[];
  syntheticUniform: boolean;
  wasRescaled: boolean;
}

/**
 * Validate and renormalize a probability distribution over `expectedKeys`.
 * Fail-closed on missing keys, non-finite values, or negative values.
 * Rescales when `|sum - 1| > 1e-6`, falling back to uniform with `syntheticUniform: true` if sum === 0.
 */
export function normalizeProbabilities(
  raw: Record<string, unknown>,
  expectedKeys: readonly string[],
): NormalizedDistribution {
  if (expectedKeys.length === 0) {
    throw new Error('Cannot normalize probabilities with zero expected keys');
  }
  const values: number[] = [];
  let sum = 0;
  for (const key of expectedKeys) {
    if (!Object.prototype.hasOwnProperty.call(raw, key)) {
      throw new Error(`Missing probability for key "${key}"`);
    }
    const v = raw[key];
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) {
      throw new Error(`Invalid probability value for key "${key}"`);
    }
    values.push(v);
    sum += v;
  }

  if (sum === 0) {
    const uniform = 1 / expectedKeys.length;
    const probabilities: Record<string, number> = {};
    const orderedValues: number[] = [];
    for (const key of expectedKeys) {
      probabilities[key] = uniform;
      orderedValues.push(uniform);
    }
    return { probabilities, orderedValues, syntheticUniform: true, wasRescaled: true };
  }

  const needsRescale = Math.abs(sum - 1) > SUM_TOLERANCE;
  const probabilities: Record<string, number> = {};
  const orderedValues: number[] = [];
  for (let i = 0; i < expectedKeys.length; i += 1) {
    const normalized = needsRescale ? values[i]! / sum : values[i]!;
    if (!Number.isFinite(normalized) || normalized < 0 || normalized > 1 + SUM_TOLERANCE) {
      throw new Error(`Normalized probability out of [0, 1] for key "${expectedKeys[i]}"`);
    }
    const clamped = Math.max(0, Math.min(1, normalized));
    probabilities[expectedKeys[i]!] = clamped;
    orderedValues.push(clamped);
  }
  return { probabilities, orderedValues, syntheticUniform: false, wasRescaled: needsRescale };
}

/** Argmax key over an ordered list of keys and probabilities. */
export function argmaxChoice(
  expectedKeys: readonly string[],
  orderedValues: readonly number[],
): string {
  let bestIndex = 0;
  let bestVal = -Infinity;
  for (let i = 0; i < orderedValues.length; i += 1) {
    if (orderedValues[i]! > bestVal) {
      bestVal = orderedValues[i]!;
      bestIndex = i;
    }
  }
  return expectedKeys[bestIndex]!;
}

/** Weighted expected score `sum(i * p_i)`. */
export function weightedScore(orderedValues: readonly number[]): number {
  let acc = 0;
  for (let i = 0; i < orderedValues.length; i += 1) {
    acc += i * orderedValues[i]!;
  }
  return acc;
}

export function validateBoxCoordinates(box: unknown): DecisionIrBoxCoordinates {
  if (!box || typeof box !== 'object' || Array.isArray(box)) {
    throw new Error('Box answer missing coordinates object');
  }
  const b = box as Record<string, unknown>;
  const top = b.top;
  const bottom = b.bottom;
  const left = b.left;
  const right = b.right;
  for (const [field, val] of [
    ['top', top],
    ['bottom', bottom],
    ['left', left],
    ['right', right],
  ] as const) {
    if (typeof val !== 'number' || !Number.isFinite(val) || val < 0 || val > 1) {
      throw new Error(`Invalid box.${field}: must be a finite number in [0, 1]`);
    }
  }
  if ((left as number) >= (right as number) || (top as number) >= (bottom as number)) {
    throw new Error(
      'Invalid box coordinates: require 0 <= left < right <= 1 and 0 <= top < bottom <= 1',
    );
  }
  return {
    top: top as number,
    bottom: bottom as number,
    left: left as number,
    right: right as number,
  };
}

/**
 * Fail-closed validator verifying that every requested question has a valid,
 * type-matching answer with finite numbers and valid probabilities/boxes.
 */
export function validateDecisionAnswersFailClosed(
  questions: readonly DecisionIrQuestion[],
  answers: readonly DecisionIrAnswer[],
): void {
  const byId = new Map<string, DecisionIrAnswer>();
  for (const ans of answers) {
    if (byId.has(ans.internalId)) {
      throw new Error(`Duplicate answer for question "${ans.internalId}"`);
    }
    byId.set(ans.internalId, ans);
  }

  for (const q of questions) {
    const ans = byId.get(q.internalId);
    if (!ans) {
      throw new Error(`Missing answer for question "${q.internalId}"`);
    }
    if (ans.type === 'refusal') continue;
    if (ans.type !== q.type) {
      throw new Error(
        `Answer type mismatch for question "${q.internalId}": expected "${q.type}", got "${ans.type}"`,
      );
    }
    if (ans.type === 'noul') {
      if (!Number.isFinite(ans.probability) || ans.probability < 0 || ans.probability > 1) {
        throw new Error(`Invalid noul probability for question "${q.internalId}"`);
      }
    } else if (ans.type === 'choice') {
      if (!Number.isFinite(ans.confidence) || ans.confidence < 0 || ans.confidence > 1) {
        throw new Error(`Invalid choice confidence for question "${q.internalId}"`);
      }
      const expectedKeys = (q.choices ?? []).map((c) => c.wireKey);
      for (const k of expectedKeys) {
        const p = ans.probabilities[k];
        if (typeof p !== 'number' || !Number.isFinite(p) || p < 0 || p > 1) {
          throw new Error(`Invalid choice probability for "${q.internalId}.${k}"`);
        }
      }
    } else if (ans.type === 'score') {
      if (
        !Number.isFinite(ans.score) ||
        !Number.isFinite(ans.confidence) ||
        ans.confidence < 0 ||
        ans.confidence > 1
      ) {
        throw new Error(`Invalid score values for question "${q.internalId}"`);
      }
      const n = q.scoreLevels?.length ?? 0;
      for (let i = 0; i < n; i += 1) {
        const p = ans.probabilities[String(i)];
        if (typeof p !== 'number' || !Number.isFinite(p) || p < 0 || p > 1) {
          throw new Error(`Invalid score probability for "${q.internalId}[${i}]"`);
        }
      }
    } else if (ans.type === 'box') {
      validateBoxCoordinates(ans.box);
      if (
        ans.confidence !== null &&
        (!Number.isFinite(ans.confidence) || ans.confidence < 0 || ans.confidence > 1)
      ) {
        throw new Error(`Invalid box confidence for question "${q.internalId}"`);
      }
    }
  }
}
