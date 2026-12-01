import type { DecisionCapabilities } from 'thinker-shared';
import type { DecisionIrRequest } from './decision-ir.types';

export interface CapabilityMatchResult {
  compatible: boolean;
  reasons: string[];
}

/**
 * Check whether a candidate backend's `DecisionCapabilities` satisfy ALL
 * technical requirements of a `DecisionIrRequest`.
 */
export function matchDecisionCapabilities(
  ir: DecisionIrRequest,
  caps: DecisionCapabilities,
): CapabilityMatchResult {
  const reasons: string[] = [];
  const limits = caps.limits ?? {};
  const assetList = Object.values(ir.assets);

  if (limits.maxQuestions !== undefined && ir.questions.length > limits.maxQuestions) {
    reasons.push(
      `Question count ${ir.questions.length} exceeds provider limit of ${limits.maxQuestions}.`,
    );
  }

  if (assetList.length > 0) {
    if (!caps.multimodal || caps.imageMode === 'none') {
      reasons.push('Target decision backend does not support image inputs.');
    } else if (limits.maxImages !== undefined && assetList.length > limits.maxImages) {
      reasons.push(
        `Image count ${assetList.length} exceeds provider limit of ${limits.maxImages}.`,
      );
    }
  }

  if (limits.maxStateBytes !== undefined) {
    const stateBytes = Buffer.byteLength(
      typeof ir.state === 'string' ? ir.state : JSON.stringify(ir.state ?? ''),
      'utf8',
    );
    if (stateBytes > limits.maxStateBytes) {
      reasons.push(
        `State payload (${stateBytes} bytes) exceeds provider limit of ${limits.maxStateBytes} bytes.`,
      );
    }
  }

  for (const q of ir.questions) {
    if (!caps.questionTypes.includes(q.type)) {
      reasons.push(`Question "${q.internalId}" uses unsupported type "${q.type}".`);
      continue;
    }

    if (q.type === 'choice') {
      const count = q.choices?.length ?? 0;
      const min = limits.minChoiceOptions ?? 1;
      const max = limits.maxChoiceOptions ?? 255;
      if (count < min || count > max) {
        reasons.push(
          `Choice question "${q.internalId}" has ${count} options; backend requires ${min}..${max}.`,
        );
      }
    } else if (q.type === 'score') {
      const count = q.scoreLevels?.length ?? 0;
      const min = limits.minScoreLevels ?? 2;
      const max = limits.maxScoreLevels ?? 10;
      if (count < min || count > max) {
        reasons.push(
          `Score question "${q.internalId}" has ${count} levels; backend requires ${min}..${max}.`,
        );
      }
    } else if (q.type === 'box') {
      if (!caps.multimodal) {
        reasons.push(`Box question "${q.internalId}" requires a multimodal backend.`);
      }
    }
  }

  return { compatible: reasons.length === 0, reasons };
}
