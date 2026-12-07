import type { DecisionEscalationPolicy } from 'thinker-shared';
import { DecisionHttpError } from '../decision-error-mapper';
import type { DecisionIrRequest, DecisionIrResponse } from '../decision-ir.types';
import { parseSystemOneRequest } from './systemone.codec';

/**
 * Parse an incoming Vercel AI Gateway `POST /v1/evaluate` payload into `DecisionIrRequest`.
 * Maps `boolean` -> `noul` and extracts `providerOptions.gateway` (safetyIdentifier + conditional fallback).
 */
export function parseVercelEvaluateRequest(
  body: unknown,
  headers: Record<string, string | string[] | undefined> = {},
): DecisionIrRequest {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new DecisionHttpError({
      status: 400,
      detail: 'Request body must be a JSON object.',
      code: 'invalid_request_error',
      noFallback: true,
    });
  }
  const raw = body as Record<string, unknown>;
  const rawQuestions =
    raw.questions && typeof raw.questions === 'object' && !Array.isArray(raw.questions)
      ? (raw.questions as Record<string, unknown>)
      : {};

  // Translate Vercel `boolean` question type to System One `noul`
  const translatedQuestions: Record<string, unknown> = {};
  for (const [qId, qVal] of Object.entries(rawQuestions)) {
    if (qVal && typeof qVal === 'object' && !Array.isArray(qVal)) {
      const qObj = qVal as Record<string, unknown>;
      translatedQuestions[qId] = qObj.type === 'boolean' ? { ...qObj, type: 'noul' } : qObj;
    } else {
      translatedQuestions[qId] = qVal;
    }
  }

  const ir = parseSystemOneRequest(
    {
      model: raw.model,
      state: raw.state,
      questions: translatedQuestions,
      ...(raw.assets !== undefined ? { assets: raw.assets } : {}),
    },
    headers,
  );

  // Extract optional Vercel `providerOptions.gateway`
  const gw = (raw.providerOptions as { gateway?: Record<string, unknown> } | undefined)?.gateway;
  let safetyIdentifier: string | undefined;
  let escalationPolicy: DecisionEscalationPolicy | undefined;
  if (gw && typeof gw === 'object') {
    if (typeof gw.safetyIdentifier === 'string' && gw.safetyIdentifier.length <= 128) {
      safetyIdentifier = gw.safetyIdentifier;
    }
    if (Array.isArray(gw.models)) {
      const conditional = gw.models.find(
        (m): m is { model: string; when: DecisionEscalationPolicy['when'] } =>
          !!m &&
          typeof m === 'object' &&
          typeof (m as Record<string, unknown>).model === 'string' &&
          typeof (m as Record<string, unknown>).when === 'object',
      );
      if (conditional) {
        escalationPolicy = {
          enabled: true,
          targetModel: conditional.model,
          allowEmulation: true,
          when: conditional.when,
        };
      }
    }
  }

  return {
    ...ir,
    ingressDialect: 'vercel_evaluate',
    ...(safetyIdentifier ? { safetyIdentifier } : {}),
    ...(escalationPolicy ? { escalationPolicy } : {}),
  };
}

/**
 * Serialize `DecisionIrResponse` into Vercel AI Gateway `POST /v1/evaluate` shape:
 * `boolean` (with `probability`), `choice`, `score`, camelCase `usage`, and `providerMetadata.gateway`.
 */
export function serializeVercelEvaluateResponse(
  irResp: DecisionIrResponse,
  _irReq: DecisionIrRequest,
  meta?: { costUsd?: number | null; generationId?: string; provider?: string },
): Record<string, unknown> {
  const answers: Record<string, Record<string, unknown>> = {};
  for (const ans of irResp.answers) {
    if (ans.type === 'refusal') {
      answers[ans.internalId] = { type: 'refusal' };
    } else if (ans.type === 'noul') {
      answers[ans.internalId] = { type: 'boolean', probability: ans.probability };
    } else if (ans.type === 'choice') {
      answers[ans.internalId] = {
        type: 'choice',
        choice: ans.choiceWireKey,
        confidence: irResp.discreteFallback ? 0 : ans.confidence,
        probabilities: irResp.discreteFallback ? {} : ans.probabilities,
      };
    } else if (ans.type === 'score') {
      answers[ans.internalId] = {
        type: 'score',
        score: ans.score,
        confidence: irResp.discreteFallback ? 0 : ans.confidence,
        probabilities: irResp.discreteFallback ? {} : ans.probabilities,
      };
    } else if (ans.type === 'box') {
      answers[ans.internalId] = {
        type: 'box',
        box: ans.box,
        confidence: ans.confidence,
      };
    }
  }

  return {
    model: irResp.servedModel,
    answers,
    usage: {
      inputTokens: irResp.usage.inputTokens,
      outputTokens: irResp.usage.outputTokens,
    },
    providerMetadata: {
      gateway: {
        ...(meta?.generationId ? { generationId: meta.generationId } : {}),
        ...(meta?.provider ? { provider: meta.provider } : {}),
        ...(meta?.costUsd != null ? { cost: meta.costUsd } : {}),
        ...(irResp.emulated ? { emulated: true } : {}),
      },
    },
  };
}
