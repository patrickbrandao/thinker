import type {
  DecisionEscalationCondition,
  DecisionEscalationLeafCondition,
  DecisionEscalationPolicy,
} from 'thinker-shared';
import type { DecisionIrAnswer } from './decision-ir.types';

const MAX_GROUP_CONDITIONS = 20;
const MAX_NESTING_DEPTH = 5;

export interface EscalationEvaluationResult {
  triggered: boolean;
  rule?: string;
  triggeringQuestions: string[];
}

function evaluateLeaf(
  cond: DecisionEscalationLeafCondition,
  answers: readonly DecisionIrAnswer[],
): { matched: boolean; reason: string; questions: string[] } {
  const candidates = cond.question
    ? answers.filter((a) => a.internalId === cond.question || a.originalName === cond.question)
    : answers;

  const triggering: string[] = [];
  let reason = '';

  for (const ans of candidates) {
    if (cond.onRefusal && ans.type === 'refusal') {
      triggering.push(ans.internalId);
      reason = 'refused';
      continue;
    }
    if (cond.confidenceBelow !== undefined) {
      if (ans.type === 'choice' || ans.type === 'score') {
        if (ans.confidence < cond.confidenceBelow) {
          triggering.push(ans.internalId);
          reason = `confidence_below(${cond.confidenceBelow})`;
        }
      } else if (ans.type === 'box') {
        if (ans.confidence === null || ans.confidence < cond.confidenceBelow) {
          triggering.push(ans.internalId);
          reason =
            ans.confidence === null
              ? 'confidence_unavailable'
              : `confidence_below(${cond.confidenceBelow})`;
        }
      }
    }
    if (cond.probabilityBetween !== undefined && ans.type === 'noul') {
      const [low, high] = cond.probabilityBetween;
      if (ans.probability >= low && ans.probability <= high) {
        triggering.push(ans.internalId);
        reason = `probability_between(${low},${high})`;
      }
    }
  }

  return {
    matched: triggering.length > 0,
    reason,
    questions: triggering,
  };
}

function evaluateCondition(
  cond: DecisionEscalationCondition,
  answers: readonly DecisionIrAnswer[],
  depth: number,
): { matched: boolean; reason: string; questions: string[] } {
  if (depth > MAX_NESTING_DEPTH) {
    return { matched: false, reason: 'max_depth_exceeded', questions: [] };
  }

  if ('any' in cond) {
    const items = cond.any.slice(0, MAX_GROUP_CONDITIONS);
    const questions = new Set<string>();
    const reasons: string[] = [];
    for (const sub of items) {
      const res = evaluateCondition(sub, answers, depth + 1);
      if (res.matched) {
        res.questions.forEach((q) => questions.add(q));
        if (res.reason) reasons.push(res.reason);
      }
    }
    return {
      matched: reasons.length > 0,
      reason: reasons[0] ?? '',
      questions: Array.from(questions),
    };
  }

  if ('all' in cond) {
    const items = cond.all.slice(0, MAX_GROUP_CONDITIONS);
    if (items.length === 0) return { matched: false, reason: '', questions: [] };
    const questions = new Set<string>();
    const reasons: string[] = [];
    for (const sub of items) {
      const res = evaluateCondition(sub, answers, depth + 1);
      if (!res.matched) return { matched: false, reason: '', questions: [] };
      res.questions.forEach((q) => questions.add(q));
      if (res.reason) reasons.push(res.reason);
    }
    return {
      matched: true,
      reason: `all(${reasons.join(',')})`,
      questions: Array.from(questions),
    };
  }

  if ('atLeast' in cond) {
    const items = cond.atLeast.conditions.slice(0, MAX_GROUP_CONDITIONS);
    let hits = 0;
    const questions = new Set<string>();
    const reasons: string[] = [];
    for (const sub of items) {
      const res = evaluateCondition(sub, answers, depth + 1);
      if (res.matched) {
        hits += 1;
        res.questions.forEach((q) => questions.add(q));
        if (res.reason) reasons.push(res.reason);
      }
    }
    return {
      matched: hits >= cond.atLeast.count,
      reason: hits >= cond.atLeast.count ? `atLeast(${cond.atLeast.count})` : '',
      questions: hits >= cond.atLeast.count ? Array.from(questions) : [],
    };
  }

  return evaluateLeaf(cond, answers);
}

/**
 * Evaluate a stage-2 uncertainty escalation policy against stage-1 decision answers.
 */
export function evaluateEscalationPolicy(
  policy: DecisionEscalationPolicy | null | undefined,
  answers: readonly DecisionIrAnswer[],
): EscalationEvaluationResult {
  if (!policy || !policy.enabled) {
    return { triggered: false, triggeringQuestions: [] };
  }
  const res = evaluateCondition(policy.when, answers, 0);
  if (!res.matched) {
    return { triggered: false, triggeringQuestions: [] };
  }
  return {
    triggered: true,
    rule: res.reason || 'uncertainty',
    triggeringQuestions: res.questions,
  };
}
