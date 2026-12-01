import { defaultDecisionCapabilities } from 'thinker-shared';
import { DecisionHttpError } from '../decision-error-mapper';
import type { DecisionIrRequest, DecisionIrResponse } from '../decision-ir.types';
import { parseSystemOneResponse } from './systemone.codec';

const GEMINI_CAPS = defaultDecisionCapabilities({
  questionTypes: ['noul', 'choice', 'score'],
  multimodal: true,
  imageMode: 'inline_blocks',
  confidenceFormula: 'typesafe',
  limits: {
    maxQuestions: 1_000,
    minChoiceOptions: 2,
    maxChoiceOptions: 255,
    minScoreLevels: 2,
    maxScoreLevels: 10,
    maxRequestTokens: 262_144,
  },
});

/**
 * Serialize `DecisionIrRequest` into Google Gemini `/v1beta/decisions` wire body:
 * hybrid format with `input` (text or multimodal inline blocks) + `questions` map.
 */
export function serializeGeminiDecisionsRequest(
  ir: DecisionIrRequest,
  targetModel: string,
): Record<string, unknown> {
  const questions: Record<string, Record<string, unknown>> = {};
  for (const q of ir.questions) {
    if (q.type === 'box') {
      throw new DecisionHttpError({
        status: 400,
        detail: 'Gemini Decisions does not support `box` questions.',
        code: 'unsupported_question_type',
        noFallback: true,
      });
    }
    if (q.type === 'noul') {
      questions[q.internalId] = {
        type: 'noul',
        ...(q.instructions !== undefined ? { instructions: q.instructions } : {}),
        ...(q.noulCriteria ? { criteria: q.noulCriteria } : {}),
      };
    } else if (q.type === 'choice') {
      const criteria: Record<string, unknown> = {};
      for (const opt of q.choices ?? []) {
        criteria[opt.wireKey] = opt.description ?? null;
      }
      questions[q.internalId] = {
        type: 'choice',
        ...(q.instructions !== undefined ? { instructions: q.instructions } : {}),
        criteria,
      };
    } else if (q.type === 'score') {
      questions[q.internalId] = {
        type: 'score',
        ...(q.instructions !== undefined ? { instructions: q.instructions } : {}),
        criteria: (q.scoreLevels ?? []).map((lvl) => lvl.description ?? lvl.label),
      };
    }
  }

  const assetList = Object.values(ir.assets);
  let input: unknown;
  if (assetList.length > 0) {
    const parts: Array<Record<string, unknown>> = [
      { text: typeof ir.state === 'string' ? ir.state : JSON.stringify(ir.state) },
      ...assetList.map((a) => ({
        inlineData: { mimeType: a.mimeType, data: a.base64 },
      })),
    ];
    input = parts;
  } else {
    input = typeof ir.state === 'string' ? ir.state : JSON.stringify(ir.state);
  }

  return {
    model: targetModel,
    input,
    questions,
  };
}

/**
 * Parse Google Gemini `/v1beta/decisions` response into `DecisionIrResponse`,
 * normalizing Gemini's `usage` / `usageMetadata` field names (`promptTokenCount` / `inputTokens`)
 * and enforcing 0 output tokens billed.
 */
export function parseGeminiDecisionsResponse(
  raw: unknown,
  irReq: DecisionIrRequest,
  fallbackModel: string,
  upstreamRequestId?: string,
): DecisionIrResponse {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new DecisionHttpError({
      status: 500,
      detail: 'Upstream Gemini Decisions response is not a JSON object.',
      code: 'invalid_upstream_response',
    });
  }
  const obj = raw as Record<string, unknown>;
  const rawUsage = (obj.usage ?? obj.usageMetadata ?? {}) as Record<string, unknown>;
  const inputTokens =
    typeof rawUsage.input_tokens === 'number'
      ? rawUsage.input_tokens
      : typeof rawUsage.promptTokenCount === 'number'
        ? rawUsage.promptTokenCount
        : typeof rawUsage.inputTokens === 'number'
          ? rawUsage.inputTokens
          : 0;
  const outputTokens =
    typeof rawUsage.output_tokens === 'number'
      ? rawUsage.output_tokens
      : typeof rawUsage.candidatesTokenCount === 'number'
        ? rawUsage.candidatesTokenCount
        : typeof rawUsage.outputTokens === 'number'
          ? rawUsage.outputTokens
          : 0;

  const normalizedObj = {
    ...obj,
    usage: { input_tokens: inputTokens, output_tokens: outputTokens },
  };
  return parseSystemOneResponse(
    normalizedObj,
    irReq,
    GEMINI_CAPS,
    fallbackModel,
    upstreamRequestId,
  );
}
