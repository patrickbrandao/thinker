import { createHash } from 'crypto';
import {
  argmaxChoice,
  choiceConfidence,
  normalizeProbabilities,
  scoreConfidence,
  validateDecisionAnswersFailClosed,
  weightedScore,
} from '../decision-confidence';
import { DecisionHttpError } from '../decision-error-mapper';
import type {
  DecisionIrAnswer,
  DecisionIrAsset,
  DecisionIrChoiceOption,
  DecisionIrQuestion,
  DecisionIrRequest,
  DecisionIrResponse,
} from '../decision-ir.types';
import { assertJsonDepthAndFiniteNumbers, detectImageSignature } from './systemone.codec';

const MAX_OPENAI_QUESTIONS = 400;
const MAX_OPENAI_INPUT_CHARS = 10_485_760;

function extractDataUrlImage(
  url: string,
): {
  mimeType: 'image/png' | 'image/jpeg';
  format: 'png' | 'jpeg';
  base64: string;
  byteLength: number;
} | null {
  const match = url.match(/^data:image\/(png|jpe?g);base64,([A-Za-z0-9+/=]+)$/i);
  if (!match) return null;
  const buf = Buffer.from(match[2]!, 'base64');
  const detected = detectImageSignature(buf);
  if (!detected) return null;
  return {
    mimeType: detected === 'png' ? 'image/png' : 'image/jpeg',
    format: detected,
    base64: buf.toString('base64'),
    byteLength: buf.length,
  };
}

/**
 * Parse an incoming `POST /v1/decisions` (OpenAI Decisions) request into `DecisionIrRequest`.
 * - Rejects duplicate question `name` with `400`.
 * - Generates deterministic `question_<pos>` internal IDs when `name` is omitted.
 * - Resolves boolean `true` vs string `"true"` collisions via synthetic `wireKey`.
 */
export function parseOpenAiDecisionsRequest(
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

  assertJsonDepthAndFiniteNumbers(body, 64);

  const raw = body as Record<string, unknown>;
  if (typeof raw.model !== 'string' || raw.model.trim().length === 0) {
    throw new DecisionHttpError({
      status: 400,
      detail: '`model` is required and must be a non-empty string.',
      param: 'model',
      code: 'missing_required_parameter',
      noFallback: true,
    });
  }

  if (raw.input === undefined || raw.input === null) {
    throw new DecisionHttpError({
      status: 400,
      detail: '`input` is required.',
      param: 'input',
      code: 'missing_required_parameter',
      noFallback: true,
    });
  }
  if (typeof raw.input === 'string' && raw.input.length > MAX_OPENAI_INPUT_CHARS) {
    throw new DecisionHttpError({
      status: 400,
      detail: '`input` exceeds maximum length of 10,485,760 characters.',
      param: 'input',
      code: 'max_tokens_exceeded',
      noFallback: true,
    });
  }
  if (typeof raw.input !== 'string' && !Array.isArray(raw.input)) {
    throw new DecisionHttpError({
      status: 400,
      detail: '`input` must be a string or an array of message items.',
      param: 'input',
      code: 'invalid_type',
      noFallback: true,
    });
  }

  if (
    !Array.isArray(raw.questions) ||
    raw.questions.length < 1 ||
    raw.questions.length > MAX_OPENAI_QUESTIONS
  ) {
    throw new DecisionHttpError({
      status: 400,
      detail: `\`questions\` must be an array of 1 to ${MAX_OPENAI_QUESTIONS} items.`,
      param: 'questions',
      code: 'invalid_value',
      noFallback: true,
    });
  }

  // Extract inline data-URL images from OpenAI message arrays into IR assets
  const assets: Record<string, DecisionIrAsset> = {};
  let state: unknown = raw.input;
  const stateIsMessages = Array.isArray(raw.input);
  if (Array.isArray(raw.input)) {
    state = raw.input.map((msg) => {
      if (!msg || typeof msg !== 'object') return msg;
      const m = msg as Record<string, unknown>;
      if (!Array.isArray(m.content)) return m;
      const nextContent = m.content.map((part) => {
        if (!part || typeof part !== 'object') return part;
        const p = part as Record<string, unknown>;
        if (p.type === 'input_image' && typeof p.image_url === 'string') {
          const parsed = extractDataUrlImage(p.image_url);
          if (parsed) {
            const hash = createHash('sha256').update(parsed.base64).digest('hex').slice(0, 32);
            const ref = `image-${hash}`;
            assets[ref] = { ref, ...parsed };
            return { ...p, _asset_ref: ref };
          }
        }
        return p;
      });
      return { ...m, content: nextContent };
    });
  }

  const seenNames = new Set<string>();
  const questions: DecisionIrQuestion[] = [];

  for (let idx = 0; idx < raw.questions.length; idx += 1) {
    const qRaw = raw.questions[idx];
    if (!qRaw || typeof qRaw !== 'object' || Array.isArray(qRaw)) {
      throw new DecisionHttpError({
        status: 400,
        detail: `questions[${idx}] must be an object.`,
        param: `questions[${idx}]`,
        noFallback: true,
      });
    }
    const q = qRaw as Record<string, unknown>;
    const originalName = typeof q.name === 'string' && q.name.length > 0 ? q.name : undefined;
    if (originalName !== undefined) {
      if (seenNames.has(originalName)) {
        throw new DecisionHttpError({
          status: 400,
          detail: `Duplicate question name "${originalName}".`,
          param: `questions[${idx}].name`,
          code: 'duplicate_question_name',
          noFallback: true,
        });
      }
      seenNames.add(originalName);
    }
    const internalId = originalName ?? `question_${idx}`;

    if (q.type === 'predicate') {
      if (typeof q.instructions !== 'string' || q.instructions.length === 0) {
        throw new DecisionHttpError({
          status: 400,
          detail: `questions[${idx}].instructions is required for predicate questions.`,
          param: `questions[${idx}].instructions`,
          noFallback: true,
        });
      }
      questions.push({
        internalId,
        originalName,
        type: 'noul',
        instructions: q.instructions,
      });
    } else if (q.type === 'choice') {
      if (!Array.isArray(q.choices) || q.choices.length < 2 || q.choices.length > 255) {
        throw new DecisionHttpError({
          status: 400,
          detail: `questions[${idx}].choices must have between 2 and 255 items.`,
          param: `questions[${idx}].choices`,
          noFallback: true,
        });
      }
      const choices: DecisionIrChoiceOption[] = [];
      const stringValues = new Set<string>();
      const boolValues = new Set<boolean>();
      for (let cIdx = 0; cIdx < q.choices.length; cIdx += 1) {
        const cRaw = q.choices[cIdx] as Record<string, unknown>;
        const val = cRaw?.value;
        if (typeof val !== 'string' && typeof val !== 'boolean') {
          throw new DecisionHttpError({
            status: 400,
            detail: `questions[${idx}].choices[${cIdx}].value must be a string or boolean.`,
            param: `questions[${idx}].choices[${cIdx}].value`,
            noFallback: true,
          });
        }
        if (typeof val === 'string') {
          if (stringValues.has(val)) {
            throw new DecisionHttpError({
              status: 400,
              detail: `Duplicate choice value "${val}" in questions[${idx}].`,
              param: `questions[${idx}].choices[${cIdx}].value`,
              noFallback: true,
            });
          }
          stringValues.add(val);
        } else {
          if (boolValues.has(val)) {
            throw new DecisionHttpError({
              status: 400,
              detail: `Duplicate boolean choice value ${String(val)} in questions[${idx}].`,
              param: `questions[${idx}].choices[${cIdx}].value`,
              noFallback: true,
            });
          }
          boolValues.add(val);
        }
        choices.push({
          value: val,
          wireKey: String(val),
          description: cRaw.description,
        });
      }

      // Resolve collision between boolean `true`/`false` and string `"true"`/`"false"`
      for (const opt of choices) {
        if (typeof opt.value === 'boolean' && stringValues.has(String(opt.value))) {
          opt.wireKey = `__bool_${String(opt.value)}__`;
        }
      }

      questions.push({
        internalId,
        originalName,
        type: 'choice',
        instructions: q.instructions,
        choices,
      });
    } else if (q.type === 'score') {
      if (!Array.isArray(q.levels) || q.levels.length < 2 || q.levels.length > 10) {
        throw new DecisionHttpError({
          status: 400,
          detail: `questions[${idx}].levels must have between 2 and 10 items.`,
          param: `questions[${idx}].levels`,
          noFallback: true,
        });
      }
      const scoreLevels = q.levels.map((lvlRaw, lvlIdx) => {
        const lvl = (lvlRaw ?? {}) as Record<string, unknown>;
        const label =
          typeof lvl.label === 'string' && lvl.label.length > 0 ? lvl.label : String(lvlIdx);
        return {
          index: lvlIdx,
          label,
          description: lvl.description,
        };
      });
      questions.push({
        internalId,
        originalName,
        type: 'score',
        instructions: q.instructions,
        scoreLevels,
      });
    } else {
      throw new DecisionHttpError({
        status: 400,
        detail: `questions[${idx}].type must be 'predicate', 'choice', or 'score'.`,
        param: `questions[${idx}].type`,
        noFallback: true,
      });
    }
  }

  let safetyIdentifier: string | undefined;
  if (raw.safety_identifier !== undefined) {
    if (typeof raw.safety_identifier !== 'string' || raw.safety_identifier.length > 128) {
      throw new DecisionHttpError({
        status: 400,
        detail: '`safety_identifier` must be a string of at most 128 characters.',
        param: 'safety_identifier',
        noFallback: true,
      });
    }
    safetyIdentifier = raw.safety_identifier;
  }

  const promptCacheOptions =
    raw.prompt_cache_options &&
    typeof raw.prompt_cache_options === 'object' &&
    !Array.isArray(raw.prompt_cache_options)
      ? (raw.prompt_cache_options as Record<string, unknown>)
      : undefined;

  const emulateHeader =
    headers['x-thinker-decision-emulate'] ?? headers['X-Thinker-Decision-Emulate'];
  const emulationOptIn =
    (Array.isArray(emulateHeader) ? emulateHeader[0] : emulateHeader) === 'true';

  return {
    requestedModel: raw.model.trim(),
    ingressDialect: 'openai_decisions',
    state,
    stateIsMessages,
    assets,
    questions,
    dangerZoneHeaders: {},
    ...(safetyIdentifier ? { safetyIdentifier } : {}),
    ...(promptCacheOptions ? { promptCacheOptions } : {}),
    ...(emulationOptIn ? { emulationOptIn: true } : {}),
  };
}

function formatEntryAsText(entry: unknown): string {
  if (typeof entry === 'string') return entry;
  return JSON.stringify(entry);
}

/**
 * Serialize `DecisionIrRequest` into the strict OpenAI Decisions wire body (`POST /v1/decisions`).
 * NEVER injects `stream`, `service_tier`, or unknown keys (OpenAI rejects extra fields with 400).
 */
export function serializeOpenAiDecisionsRequest(
  ir: DecisionIrRequest,
  targetModel: string,
): Record<string, unknown> {
  let input: unknown;
  const assetList = Object.values(ir.assets);

  if (ir.stateIsMessages && Array.isArray(ir.state)) {
    // Strip internal `_asset_ref` markers before sending to OpenAI
    input = ir.state.map((msg) => {
      if (!msg || typeof msg !== 'object') return msg;
      const m = msg as Record<string, unknown>;
      if (!Array.isArray(m.content)) return m;
      return {
        ...m,
        content: m.content.map((part) => {
          if (!part || typeof part !== 'object') return part;
          const copy = { ...(part as Record<string, unknown>) };
          delete copy._asset_ref;
          return copy;
        }),
      };
    });
  } else if (assetList.length > 0) {
    const contentParts: Array<Record<string, unknown>> = [
      {
        type: 'input_text',
        text: typeof ir.state === 'string' ? ir.state : JSON.stringify(ir.state),
      },
      ...assetList.map((a) => ({
        type: 'input_image',
        image_url: `data:${a.mimeType};base64,${a.base64}`,
        detail: 'auto',
      })),
    ];
    input = [{ role: 'user', content: contentParts }];
  } else if (typeof ir.state === 'string') {
    input = ir.state;
  } else {
    input = JSON.stringify(ir.state);
  }

  const questions: Array<Record<string, unknown>> = [];
  for (const q of ir.questions) {
    if (q.type === 'box') {
      throw new DecisionHttpError({
        status: 400,
        detail: 'OpenAI Decisions does not support `box` questions.',
        code: 'unsupported_question_type',
        noFallback: true,
      });
    }

    if (q.type === 'noul') {
      const parts: string[] = [];
      if (q.instructions !== undefined && q.instructions !== null) {
        parts.push(formatEntryAsText(q.instructions));
      }
      if (q.noulCriteria?.true !== undefined) {
        parts.push(`Answer true when: ${formatEntryAsText(q.noulCriteria.true)}`);
      }
      if (q.noulCriteria?.false !== undefined) {
        parts.push(`Answer false when: ${formatEntryAsText(q.noulCriteria.false)}`);
      }
      const instructions = parts.length > 0 ? parts.join('\n') : 'Is this true of the input?';
      questions.push({
        type: 'predicate',
        name: q.originalName ?? q.internalId,
        instructions,
      });
    } else if (q.type === 'choice') {
      const opts = q.choices ?? [];
      if (opts.length < 2) {
        throw new DecisionHttpError({
          status: 400,
          detail: `OpenAI Decisions requires at least 2 choices for "${q.internalId}".`,
          code: 'invalid_question',
          noFallback: true,
        });
      }
      const instructions =
        q.instructions !== undefined && q.instructions !== null
          ? formatEntryAsText(q.instructions)
          : 'Which choice best fits the input?';
      questions.push({
        type: 'choice',
        name: q.originalName ?? q.internalId,
        instructions,
        choices: opts.map((o) => ({
          value: o.value,
          ...(o.description !== undefined && o.description !== null
            ? { description: formatEntryAsText(o.description) }
            : {}),
        })),
      });
    } else if (q.type === 'score') {
      const levels = q.scoreLevels ?? [];
      if (levels.length < 2) {
        throw new DecisionHttpError({
          status: 400,
          detail: `OpenAI Decisions requires at least 2 levels for "${q.internalId}".`,
          code: 'invalid_question',
          noFallback: true,
        });
      }
      const instructions =
        q.instructions !== undefined && q.instructions !== null
          ? formatEntryAsText(q.instructions)
          : 'Which level best fits the input?';
      questions.push({
        type: 'score',
        name: q.originalName ?? q.internalId,
        instructions,
        levels: levels.map((lvl) => ({
          label: lvl.label,
          ...(lvl.description !== undefined && lvl.description !== null
            ? { description: formatEntryAsText(lvl.description) }
            : {}),
        })),
      });
    }
  }

  const payload: Record<string, unknown> = {
    model: targetModel,
    input,
    questions,
  };
  if (ir.safetyIdentifier) payload.safety_identifier = ir.safetyIdentifier;
  if (ir.promptCacheOptions) payload.prompt_cache_options = ir.promptCacheOptions;
  return payload;
}

/**
 * Parse an OpenAI Decisions wire response into `DecisionIrResponse`.
 * Preserves per-question `refusal` answers without turning them into negative responses.
 */
export function parseOpenAiDecisionsResponse(
  raw: unknown,
  irReq: DecisionIrRequest,
  fallbackModel: string,
  upstreamRequestId?: string,
): DecisionIrResponse {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new DecisionHttpError({
      status: 500,
      detail: 'Upstream OpenAI Decisions response is not a JSON object.',
      code: 'invalid_upstream_response',
    });
  }
  const obj = raw as Record<string, unknown>;
  if (!Array.isArray(obj.answers)) {
    throw new DecisionHttpError({
      status: 500,
      detail: 'Upstream OpenAI Decisions response is missing `answers` array.',
      code: 'invalid_upstream_response',
    });
  }

  const servedModel =
    typeof obj.model === 'string' && obj.model.trim().length > 0 ? obj.model.trim() : fallbackModel;
  const answers: DecisionIrAnswer[] = [];

  for (let i = 0; i < irReq.questions.length; i += 1) {
    const q = irReq.questions[i]!;
    const rawAns = obj.answers[i] as Record<string, unknown> | undefined;
    if (!rawAns || typeof rawAns !== 'object') {
      throw new DecisionHttpError({
        status: 500,
        detail: `Upstream OpenAI Decisions response missing answer at index ${i}.`,
        code: 'incomplete_upstream_response',
      });
    }

    if (rawAns.type === 'refusal') {
      answers.push({
        internalId: q.internalId,
        originalName: q.originalName,
        type: 'refusal',
      });
      continue;
    }

    if (q.type === 'noul') {
      if (rawAns.type !== 'predicate') {
        throw new DecisionHttpError({
          status: 500,
          detail: `Expected predicate answer for "${q.internalId}", got "${String(rawAns.type)}".`,
          code: 'invalid_upstream_response',
        });
      }
      const p = rawAns.probability;
      if (typeof p !== 'number' || !Number.isFinite(p) || p < 0 || p > 1) {
        throw new DecisionHttpError({
          status: 500,
          detail: `Invalid predicate probability for "${q.internalId}".`,
          code: 'invalid_upstream_response',
        });
      }
      answers.push({
        internalId: q.internalId,
        originalName: q.originalName,
        type: 'noul',
        probability: p,
      });
    } else if (q.type === 'choice') {
      if (rawAns.type !== 'choice' || !Array.isArray(rawAns.probabilities)) {
        throw new DecisionHttpError({
          status: 500,
          detail: `Invalid choice answer for "${q.internalId}".`,
          code: 'invalid_upstream_response',
        });
      }
      const opts = q.choices ?? [];
      const rawProbsMap: Record<string, unknown> = {};
      for (const item of rawAns.probabilities) {
        const entry = item as { value?: unknown; probability?: unknown };
        const matched = opts.find((o) => o.value === entry.value);
        if (matched) rawProbsMap[matched.wireKey] = entry.probability;
      }
      const expectedKeys = opts.map((o) => o.wireKey);
      let norm;
      try {
        norm = normalizeProbabilities(rawProbsMap, expectedKeys);
      } catch (e) {
        throw new DecisionHttpError({
          status: 500,
          detail: (e as Error).message,
          code: 'invalid_upstream_response',
        });
      }
      const winnerKey = argmaxChoice(expectedKeys, norm.orderedValues);
      const winnerOpt = opts.find((o) => o.wireKey === winnerKey)!;
      const conf =
        typeof rawAns.confidence === 'number' &&
        Number.isFinite(rawAns.confidence) &&
        !norm.wasRescaled
          ? rawAns.confidence
          : choiceConfidence(norm.orderedValues);
      answers.push({
        internalId: q.internalId,
        originalName: q.originalName,
        type: 'choice',
        choice: winnerOpt.value,
        choiceWireKey: winnerKey,
        confidence: conf,
        probabilities: norm.probabilities,
        ...(norm.syntheticUniform ? { syntheticUniform: true } : {}),
      });
    } else if (q.type === 'score') {
      if (rawAns.type !== 'score' || !Array.isArray(rawAns.probabilities)) {
        throw new DecisionHttpError({
          status: 500,
          detail: `Invalid score answer for "${q.internalId}".`,
          code: 'invalid_upstream_response',
        });
      }
      const levels = q.scoreLevels ?? [];
      const expectedKeys = levels.map((_, idx) => String(idx));
      const rawProbsMap: Record<string, unknown> = {};
      for (let pIdx = 0; pIdx < rawAns.probabilities.length; pIdx += 1) {
        const entry = rawAns.probabilities[pIdx] as {
          label?: unknown;
          value?: unknown;
          probability?: unknown;
        };
        const lvlIdx =
          typeof entry.value === 'number'
            ? entry.value
            : levels.findIndex((l) => l.label === entry.label);
        const resolvedIdx = lvlIdx >= 0 ? lvlIdx : pIdx;
        rawProbsMap[String(resolvedIdx)] = entry.probability;
      }
      let norm;
      try {
        norm = normalizeProbabilities(rawProbsMap, expectedKeys);
      } catch (e) {
        throw new DecisionHttpError({
          status: 500,
          detail: (e as Error).message,
          code: 'invalid_upstream_response',
        });
      }
      const legend: Record<string, unknown> = {};
      for (const lvl of levels) {
        legend[String(lvl.index)] = lvl.description ?? lvl.label;
      }
      const scoreVal =
        typeof rawAns.score === 'number' && Number.isFinite(rawAns.score) && !norm.wasRescaled
          ? rawAns.score
          : weightedScore(norm.orderedValues);
      const conf =
        typeof rawAns.confidence === 'number' &&
        Number.isFinite(rawAns.confidence) &&
        !norm.wasRescaled
          ? rawAns.confidence
          : scoreConfidence(norm.orderedValues);
      answers.push({
        internalId: q.internalId,
        originalName: q.originalName,
        type: 'score',
        score: scoreVal,
        confidence: conf,
        legend,
        probabilities: norm.probabilities,
        ...(norm.syntheticUniform ? { syntheticUniform: true } : {}),
      });
    }
  }

  try {
    validateDecisionAnswersFailClosed(irReq.questions, answers);
  } catch (e) {
    throw new DecisionHttpError({
      status: 500,
      detail: (e as Error).message,
      code: 'invalid_upstream_response',
    });
  }

  const rawUsage = (obj.usage ?? {}) as Record<string, unknown>;
  const inDetails = (rawUsage.input_tokens_details ?? {}) as Record<string, unknown>;
  const outDetails = (rawUsage.output_tokens_details ?? {}) as Record<string, unknown>;
  const inputTokens =
    typeof rawUsage.input_tokens === 'number' && Number.isFinite(rawUsage.input_tokens)
      ? Math.max(0, Math.round(rawUsage.input_tokens))
      : 0;
  const outputTokens =
    typeof rawUsage.output_tokens === 'number' && Number.isFinite(rawUsage.output_tokens)
      ? Math.max(0, Math.round(rawUsage.output_tokens))
      : 0;
  const cachedTokens =
    typeof inDetails.cached_tokens === 'number' && Number.isFinite(inDetails.cached_tokens)
      ? Math.max(0, Math.round(inDetails.cached_tokens))
      : 0;
  const cacheWriteTokens =
    typeof inDetails.cache_write_tokens === 'number' &&
    Number.isFinite(inDetails.cache_write_tokens)
      ? Math.max(0, Math.round(inDetails.cache_write_tokens))
      : 0;
  const reasoningTokens =
    typeof outDetails.reasoning_tokens === 'number' && Number.isFinite(outDetails.reasoning_tokens)
      ? Math.max(0, Math.round(outDetails.reasoning_tokens))
      : 0;

  return {
    servedModel,
    answers,
    usage: {
      inputTokens,
      outputTokens,
      cachedTokens,
      cacheWriteTokens,
      reasoningTokens,
      totalTokens: inputTokens + outputTokens,
    },
    ...(upstreamRequestId ? { upstreamRequestId } : {}),
    nativeConfidenceFormula: 'typesafe',
  };
}

/**
 * Serialize `DecisionIrResponse` into the OpenAI Decisions response shape (`Decision`).
 */
export function serializeOpenAiDecisionsResponse(
  irResp: DecisionIrResponse,
  irReq: DecisionIrRequest,
): Record<string, unknown> {
  const byId = new Map(irResp.answers.map((a) => [a.internalId, a]));
  const answers: Array<Record<string, unknown>> = [];

  for (const q of irReq.questions) {
    const ans = byId.get(q.internalId);
    if (!ans) {
      throw new DecisionHttpError({
        status: 500,
        detail: `Missing answer for "${q.internalId}".`,
        code: 'incomplete_upstream_response',
      });
    }
    const nameField = q.originalName !== undefined ? { name: q.originalName } : {};

    if (ans.type === 'refusal') {
      answers.push({ type: 'refusal', ...nameField });
    } else if (ans.type === 'noul') {
      answers.push({ type: 'predicate', ...nameField, probability: ans.probability });
    } else if (ans.type === 'choice') {
      const opts = q.choices ?? [];
      answers.push({
        type: 'choice',
        ...nameField,
        choice: ans.choice,
        confidence: irResp.discreteFallback ? 0 : ans.confidence,
        probabilities: irResp.discreteFallback
          ? []
          : opts.map((o) => ({
              value: o.value,
              probability: ans.probabilities[o.wireKey] ?? 0,
            })),
      });
    } else if (ans.type === 'score') {
      const levels = q.scoreLevels ?? [];
      answers.push({
        type: 'score',
        ...nameField,
        score: ans.score,
        confidence: irResp.discreteFallback ? 0 : ans.confidence,
        probabilities: irResp.discreteFallback
          ? []
          : levels.map((lvl) => ({
              label: lvl.label,
              value: lvl.index,
              probability: ans.probabilities[String(lvl.index)] ?? 0,
            })),
      });
    }
  }

  return {
    model: irResp.servedModel,
    answers,
    usage: {
      input_tokens: irResp.usage.inputTokens,
      input_tokens_details: {
        cached_tokens: irResp.usage.cachedTokens ?? 0,
        cache_write_tokens: irResp.usage.cacheWriteTokens ?? 0,
      },
      output_tokens: irResp.usage.outputTokens,
      output_tokens_details: {
        reasoning_tokens: irResp.usage.reasoningTokens ?? 0,
      },
      total_tokens: irResp.usage.totalTokens,
    },
  };
}
