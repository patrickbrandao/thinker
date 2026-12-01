import type { DecisionCapabilities } from 'thinker-shared';
import {
  argmaxChoice,
  choiceConfidence,
  normalizeProbabilities,
  scoreConfidence,
  validateBoxCoordinates,
  validateDecisionAnswersFailClosed,
  weightedScore,
} from '../decision-confidence';
import { DecisionHttpError, type PydanticValidationErrorItem } from '../decision-error-mapper';
import type {
  DecisionIrAnswer,
  DecisionIrAsset,
  DecisionIrQuestion,
  DecisionIrRequest,
  DecisionIrResponse,
} from '../decision-ir.types';

const MAX_JSON_DEPTH = 64;
const MAX_ASSET_REF_BYTES = 1_024;
const MAX_TOTAL_ASSET_REF_BYTES = 65_536;
const MAX_IMAGE_BYTES = 16 * 1024 * 1024; // 16 MiB per image
const MAX_TOTAL_IMAGE_BYTES = 32 * 1024 * 1024; // 32 MiB total

export interface MultipartImagePart {
  name: string;
  buffer: Buffer;
  contentType?: string;
}

/** Check JSON nesting depth (max 64) and reject non-finite numbers (`NaN`, `Infinity`). */
export function assertJsonDepthAndFiniteNumbers(value: unknown, maxDepth = MAX_JSON_DEPTH): void {
  const stack: Array<{ val: unknown; depth: number }> = [{ val: value, depth: 0 }];
  while (stack.length > 0) {
    const { val, depth } = stack.pop()!;
    if (depth > maxDepth) {
      throw new DecisionHttpError({
        status: 400,
        detail: `JSON nesting depth exceeds maximum of ${maxDepth} levels.`,
        code: 'max_depth_exceeded',
        noFallback: true,
      });
    }
    if (typeof val === 'number') {
      if (!Number.isFinite(val)) {
        throw new DecisionHttpError({
          status: 400,
          detail: 'Non-finite JSON number (NaN or Infinity) is not permitted.',
          code: 'invalid_number',
          noFallback: true,
        });
      }
      continue;
    }
    if (Array.isArray(val)) {
      for (let i = 0; i < val.length; i += 1) {
        stack.push({ val: val[i], depth: depth + 1 });
      }
    } else if (val && typeof val === 'object') {
      for (const child of Object.values(val as Record<string, unknown>)) {
        stack.push({ val: child, depth: depth + 1 });
      }
    }
  }
}

/** Detect PNG (`89 50 4E 47 0D 0A 1A 0A`) or JPEG (`FF D8 FF`) magic bytes. */
export function detectImageSignature(buf: Buffer): 'png' | 'jpeg' | null {
  if (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return 'png';
  }
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'jpeg';
  }
  return null;
}

function collectStrings(value: unknown, out: string[]): void {
  if (typeof value === 'string') {
    out.push(value);
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) collectStrings(item, out);
    return;
  }
  if (value && typeof value === 'object') {
    for (const v of Object.values(value as Record<string, unknown>)) {
      collectStrings(v, out);
    }
  }
}

function isAssetReferenced(ref: string, haystacks: readonly string[]): boolean {
  return haystacks.some((s) => s.includes(ref));
}

function headerFlagTrue(
  headers: Record<string, string | string[] | undefined>,
  name: string,
): boolean {
  const lower = name.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === lower) {
      const val = Array.isArray(v) ? v[0] : v;
      return val === 'true';
    }
  }
  return false;
}

/**
 * Parse and validate an incoming `POST /v1/systemone` payload into `DecisionIrRequest`.
 * Follows TypeSafe OpenAPI 0.2.0: 422 for schema violations, 400 for app rules, 413 for image limits.
 */
export function parseSystemOneRequest(
  body: unknown,
  headers: Record<string, string | string[] | undefined> = {},
  multipartParts: readonly MultipartImagePart[] = [],
): DecisionIrRequest {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new DecisionHttpError({
      status: 422,
      detail: [{ loc: ['body'], msg: 'Input should be a valid dictionary', type: 'dict_type' }],
      noFallback: true,
    });
  }

  assertJsonDepthAndFiniteNumbers(body, MAX_JSON_DEPTH);

  const raw = body as Record<string, unknown>;
  const errors: PydanticValidationErrorItem[] = [];

  if (typeof raw.model !== 'string' || raw.model.trim().length === 0) {
    errors.push({
      loc: ['body', 'model'],
      msg: raw.model === undefined ? 'Field required' : 'Input should be a valid string',
      type: raw.model === undefined ? 'missing' : 'string_type',
    });
  }

  if (raw.state === undefined || raw.state === null) {
    errors.push({
      loc: ['body', 'state'],
      msg: raw.state === undefined ? 'Field required' : 'State must not be null',
      type: raw.state === undefined ? 'missing' : 'value_error',
    });
  } else if (
    typeof raw.state !== 'string' &&
    !Array.isArray(raw.state) &&
    typeof raw.state !== 'object'
  ) {
    errors.push({
      loc: ['body', 'state'],
      msg: 'State must be a string, object, or array',
      type: 'value_error',
    });
  }

  if (
    !raw.questions ||
    typeof raw.questions !== 'object' ||
    Array.isArray(raw.questions) ||
    Object.keys(raw.questions as Record<string, unknown>).length === 0
  ) {
    errors.push({
      loc: ['body', 'questions'],
      msg:
        raw.questions === undefined
          ? 'Field required'
          : 'Dictionary should have at least 1 item after validation',
      type: raw.questions === undefined ? 'missing' : 'too_short',
    });
  }

  if (errors.length > 0) {
    throw new DecisionHttpError({ status: 422, detail: errors, noFallback: true });
  }

  const questionsMap = raw.questions as Record<string, unknown>;
  const questions: DecisionIrQuestion[] = [];
  let hasBox = false;

  for (const [qId, qRaw] of Object.entries(questionsMap)) {
    if (!qRaw || typeof qRaw !== 'object' || Array.isArray(qRaw)) {
      throw new DecisionHttpError({
        status: 422,
        detail: [
          {
            loc: ['body', 'questions', qId],
            msg: 'Input should be a valid dictionary',
            type: 'dict_type',
          },
        ],
        noFallback: true,
      });
    }
    const q = qRaw as Record<string, unknown>;
    const qType = q.type;
    if (qType !== 'noul' && qType !== 'choice' && qType !== 'score' && qType !== 'box') {
      throw new DecisionHttpError({
        status: 422,
        detail: [
          {
            loc: ['body', 'questions', qId, 'type'],
            msg: `Input should be 'noul', 'choice', 'score' or 'box'`,
            type: 'literal_error',
          },
        ],
        noFallback: true,
      });
    }

    if (qType === 'noul') {
      const hasInstructions = q.instructions !== undefined && q.instructions !== null;
      const criteriaObj =
        q.criteria && typeof q.criteria === 'object' && !Array.isArray(q.criteria)
          ? (q.criteria as { true?: unknown; false?: unknown })
          : null;
      const hasCriteria =
        criteriaObj !== null && (criteriaObj.true !== undefined || criteriaObj.false !== undefined);
      if (!hasInstructions && !hasCriteria) {
        throw new DecisionHttpError({
          status: 400,
          detail: `noul question "${qId}" requires instructions or criteria.`,
          code: 'invalid_question',
          noFallback: true,
        });
      }
      questions.push({
        internalId: qId,
        originalName: qId,
        type: 'noul',
        instructions: q.instructions,
        noulCriteria: criteriaObj,
      });
    } else if (qType === 'choice') {
      if (!q.criteria || typeof q.criteria !== 'object' || Array.isArray(q.criteria)) {
        throw new DecisionHttpError({
          status: 422,
          detail: [
            {
              loc: ['body', 'questions', qId, 'criteria'],
              msg: 'Field required',
              type: q.criteria === undefined ? 'missing' : 'dict_type',
            },
          ],
          noFallback: true,
        });
      }
      const entries = Object.entries(q.criteria as Record<string, unknown>);
      if (entries.length < 1 || entries.length > 255) {
        throw new DecisionHttpError({
          status: 400,
          detail: `choice question "${qId}" must have between 1 and 255 options (got ${entries.length}).`,
          code: 'invalid_question',
          noFallback: true,
        });
      }
      questions.push({
        internalId: qId,
        originalName: qId,
        type: 'choice',
        instructions: q.instructions,
        choices: entries.map(([label, desc]) => ({
          value: label,
          wireKey: label,
          description: desc,
        })),
      });
    } else if (qType === 'score') {
      if (!Array.isArray(q.criteria)) {
        throw new DecisionHttpError({
          status: 422,
          detail: [
            {
              loc: ['body', 'questions', qId, 'criteria'],
              msg: 'Field required',
              type: q.criteria === undefined ? 'missing' : 'list_type',
            },
          ],
          noFallback: true,
        });
      }
      if (q.criteria.length < 1 || q.criteria.length > 10) {
        throw new DecisionHttpError({
          status: 400,
          detail: `score question "${qId}" must have between 1 and 10 criteria levels (got ${q.criteria.length}).`,
          code: 'invalid_question',
          noFallback: true,
        });
      }
      for (let i = 0; i < q.criteria.length; i += 1) {
        if (q.criteria[i] === null || q.criteria[i] === undefined) {
          throw new DecisionHttpError({
            status: 422,
            detail: [
              {
                loc: ['body', 'questions', qId, 'criteria', i],
                msg: 'Score criterion must not be null',
                type: 'value_error',
              },
            ],
            noFallback: true,
          });
        }
      }
      questions.push({
        internalId: qId,
        originalName: qId,
        type: 'score',
        instructions: q.instructions,
        scoreLevels: q.criteria.map((desc, index) => ({
          index,
          label: String(index),
          description: desc,
        })),
      });
    } else {
      hasBox = true;
      questions.push({
        internalId: qId,
        originalName: qId,
        type: 'box',
        instructions: q.instructions,
      });
    }
  }

  const dangerImages = headerFlagTrue(headers, 'typesafe-danger-zone-images');
  const dangerLongContext = headerFlagTrue(headers, 'typesafe-danger-zone-long-context');
  const emulationOptIn = headerFlagTrue(headers, 'x-thinker-decision-emulate');

  // Parse and validate assets
  const assets: Record<string, DecisionIrAsset> = {};
  if (raw.assets !== undefined && raw.assets !== null) {
    if (typeof raw.assets !== 'object' || Array.isArray(raw.assets)) {
      throw new DecisionHttpError({
        status: 422,
        detail: [
          { loc: ['body', 'assets'], msg: 'Input should be a valid dictionary', type: 'dict_type' },
        ],
        noFallback: true,
      });
    }
    const assetEntries = Object.entries(raw.assets as Record<string, unknown>);
    if (assetEntries.length === 0) {
      throw new DecisionHttpError({
        status: 422,
        detail: [
          {
            loc: ['body', 'assets'],
            msg: 'Dictionary should have at least 1 item',
            type: 'too_short',
          },
        ],
        noFallback: true,
      });
    }

    const partsByName = new Map(multipartParts.map((p) => [p.name, p]));
    const haystacks: string[] = [];
    collectStrings(raw.state, haystacks);
    collectStrings(raw.questions, haystacks);

    let totalRefBytes = 0;
    let totalImageBytes = 0;

    for (const [ref, assetRaw] of assetEntries) {
      const refBytes = Buffer.byteLength(ref, 'utf8');
      if (refBytes > MAX_ASSET_REF_BYTES) {
        throw new DecisionHttpError({
          status: 400,
          detail: `Asset reference "${ref.slice(0, 32)}…" exceeds 1024 bytes.`,
          code: 'invalid_asset',
          noFallback: true,
        });
      }
      totalRefBytes += refBytes;
      if (totalRefBytes > MAX_TOTAL_ASSET_REF_BYTES) {
        throw new DecisionHttpError({
          status: 400,
          detail: 'Total size of asset references exceeds 65536 bytes.',
          code: 'invalid_asset',
          noFallback: true,
        });
      }
      if (!isAssetReferenced(ref, haystacks)) {
        throw new DecisionHttpError({
          status: 400,
          detail: `Asset "${ref}" is not referenced in state, instructions, or criteria.`,
          code: 'unreferenced_asset',
          noFallback: true,
        });
      }

      const assetObj = (assetRaw ?? {}) as Record<string, unknown>;
      let buf: Buffer;
      let partName: string | undefined;

      if (typeof assetObj.part === 'string' && assetObj.part.length > 0) {
        partName = assetObj.part;
        const part = partsByName.get(partName);
        if (!part) {
          throw new DecisionHttpError({
            status: 400,
            detail: `Multipart image part "${partName}" referenced by asset "${ref}" is missing.`,
            code: 'missing_multipart_part',
            noFallback: true,
          });
        }
        buf = part.buffer;
      } else if (typeof assetObj.data_base64 === 'string' && assetObj.data_base64.length > 0) {
        if (/\s|^data:/i.test(assetObj.data_base64)) {
          throw new DecisionHttpError({
            status: 400,
            detail: `Asset "${ref}" data_base64 must be raw base64 without whitespace or data: prefix.`,
            code: 'invalid_asset',
            noFallback: true,
          });
        }
        buf = Buffer.from(assetObj.data_base64, 'base64');
      } else {
        throw new DecisionHttpError({
          status: 400,
          detail: `Asset "${ref}" must specify either data_base64 or part.`,
          code: 'invalid_asset',
          noFallback: true,
        });
      }

      if (buf.length > MAX_IMAGE_BYTES) {
        throw new DecisionHttpError({
          status: 413,
          detail: `Image asset "${ref}" exceeds maximum size of 16 MiB.`,
          code: 'payload_too_large',
          noFallback: true,
        });
      }
      totalImageBytes += buf.length;
      if (totalImageBytes > MAX_TOTAL_IMAGE_BYTES) {
        throw new DecisionHttpError({
          status: 413,
          detail: 'Total size of image assets exceeds maximum of 32 MiB.',
          code: 'payload_too_large',
          noFallback: true,
        });
      }

      const detected = detectImageSignature(buf);
      if (!detected) {
        throw new DecisionHttpError({
          status: 400,
          detail: `Asset "${ref}" does not have a valid PNG or JPEG signature.`,
          code: 'invalid_image_format',
          noFallback: true,
        });
      }

      assets[ref] = {
        ref,
        format: detected,
        mimeType: detected === 'png' ? 'image/png' : 'image/jpeg',
        base64: buf.toString('base64'),
        byteLength: buf.length,
        ...(partName ? { partName } : {}),
      };
    }
  }

  if (hasBox && Object.keys(assets).length === 0) {
    throw new DecisionHttpError({
      status: 400,
      detail: 'box questions require at least one image asset.',
      code: 'invalid_question',
      noFallback: true,
    });
  }

  const rawExtras: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (k !== 'model' && k !== 'state' && k !== 'questions' && k !== 'assets') {
      rawExtras[k] = v;
    }
  }

  return {
    requestedModel: (raw.model as string).trim(),
    ingressDialect: 'systemone',
    state: raw.state,
    assets,
    questions,
    dangerZoneHeaders: {
      ...(dangerImages ? { images: true } : {}),
      ...(dangerLongContext ? { longContext: true } : {}),
    },
    ...(emulationOptIn ? { emulationOptIn: true } : {}),
    ...(Object.keys(rawExtras).length > 0 ? { rawExtras } : {}),
  };
}

/**
 * Serialize a `DecisionIrRequest` into a System One wire payload for a specific
 * target backend, respecting strictNoExtraFields, imageMode, and danger-zone headers.
 * NEVER injects `stream`, `service_tier`, `stream_options`, or extra metadata.
 */
export function serializeSystemOneRequest(
  ir: DecisionIrRequest,
  targetModel: string,
  targetCaps: DecisionCapabilities,
): { body: Record<string, unknown>; extraHeaders: Record<string, string> } {
  const questionsObj: Record<string, Record<string, unknown>> = {};

  for (const q of ir.questions) {
    if (q.type === 'noul') {
      const entry: Record<string, unknown> = { type: 'noul' };
      const instr =
        q.instructions !== undefined
          ? q.instructions
          : targetCaps.requiresInstructionsForNoul
            ? 'Is this true of the input?'
            : undefined;
      if (instr !== undefined) entry.instructions = instr;
      if (q.noulCriteria) entry.criteria = q.noulCriteria;
      questionsObj[q.internalId] = entry;
    } else if (q.type === 'choice') {
      const criteria: Record<string, unknown> = {};
      for (const opt of q.choices ?? []) {
        criteria[opt.wireKey] = opt.description !== undefined ? opt.description : null;
      }
      const entry: Record<string, unknown> = { type: 'choice', criteria };
      if (q.instructions !== undefined) entry.instructions = q.instructions;
      questionsObj[q.internalId] = entry;
    } else if (q.type === 'score') {
      const criteria = (q.scoreLevels ?? []).map((lvl) => {
        if (lvl.description !== undefined && lvl.description !== null) {
          const isNumericLabel = lvl.label === String(lvl.index);
          if (!isNumericLabel && typeof lvl.description === 'string') {
            return `${lvl.label}: ${lvl.description}`;
          }
          return lvl.description;
        }
        return lvl.label;
      });
      const entry: Record<string, unknown> = { type: 'score', criteria };
      if (q.instructions !== undefined) entry.instructions = q.instructions;
      questionsObj[q.internalId] = entry;
    } else if (q.type === 'box') {
      const entry: Record<string, unknown> = { type: 'box' };
      if (q.instructions !== undefined) entry.instructions = q.instructions;
      questionsObj[q.internalId] = entry;
    }
  }

  let statePayload: unknown = ir.state;
  const assetList = Object.values(ir.assets);
  const body: Record<string, unknown> = {
    model: targetModel,
    state: statePayload,
    questions: questionsObj,
  };

  if (assetList.length > 0) {
    if (targetCaps.imageMode === 'assets') {
      const assetsObj: Record<string, unknown> = {};
      for (const asset of assetList) {
        assetsObj[asset.ref] = {
          type: 'image',
          format: asset.format,
          data_base64: asset.base64,
        };
      }
      body.assets = assetsObj;
    } else if (targetCaps.imageMode === 'base64_array') {
      // Ollama: pure base64 strings in `images[]` (no data: prefix)
      body.images = assetList.map((a) => a.base64);
    } else if (targetCaps.imageMode === 'image_url') {
      // Pioneer/Fastino, Requesty /v1/decisions, LM Studio / llama.cpp data-URLs
      const imageBlocks = assetList.map((a) => ({
        type: 'image_url',
        image_url: { url: `data:${a.mimeType};base64,${a.base64}` },
      }));
      if (Array.isArray(statePayload)) {
        statePayload = [...statePayload, ...imageBlocks];
      } else {
        statePayload = [
          {
            type: 'text',
            text: typeof statePayload === 'string' ? statePayload : JSON.stringify(statePayload),
          },
          ...imageBlocks,
        ];
      }
      body.state = statePayload;
    }
  }

  const extraHeaders: Record<string, string> = {};
  if (
    targetCaps.supportsDangerZoneImagesHeader &&
    (ir.dangerZoneHeaders.images || assetList.length > 0)
  ) {
    extraHeaders['TypeSafe-Danger-Zone-Images'] = 'true';
  }
  if (targetCaps.supportsLongContextHeader && ir.dangerZoneHeaders.longContext) {
    extraHeaders['TypeSafe-Danger-Zone-Long-Context'] = 'true';
  }

  return { body, extraHeaders };
}

/**
 * Parse a System One upstream response into `DecisionIrResponse`, applying:
 * - Fail-closed validation (missing answer, wrong type, non-finite number -> 500)
 * - Confidence recomputation when `targetCaps.confidenceFormula !== 'typesafe'`
 * - Pioneer/Fastino integer `score` + float `expected_level` normalization
 * - Requesty array-form score `probabilities` normalization
 * - HTTP 200 `refusal` preservation (never turned into negative answer)
 */
export function parseSystemOneResponse(
  raw: unknown,
  irReq: DecisionIrRequest,
  targetCaps: DecisionCapabilities,
  fallbackModel: string,
  upstreamRequestId?: string,
): DecisionIrResponse {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new DecisionHttpError({
      status: 500,
      detail: 'Upstream decision response is not a JSON object.',
      code: 'invalid_upstream_response',
    });
  }

  const obj = raw as Record<string, unknown>;
  const answersMap = obj.answers;
  if (!answersMap || typeof answersMap !== 'object' || Array.isArray(answersMap)) {
    throw new DecisionHttpError({
      status: 500,
      detail: 'Upstream decision response is missing answers map.',
      code: 'invalid_upstream_response',
    });
  }

  const servedModel =
    typeof obj.model === 'string' && obj.model.trim().length > 0 && !targetCaps.echoesRequestedModel
      ? obj.model.trim()
      : fallbackModel;
  const servedProvider = typeof obj.provider === 'string' ? obj.provider : undefined;

  const mustRecomputeConfidence = targetCaps.confidenceFormula !== 'typesafe';
  const parsedAnswers: DecisionIrAnswer[] = [];

  for (const q of irReq.questions) {
    const rawAns = (answersMap as Record<string, unknown>)[q.internalId];
    if (!rawAns || typeof rawAns !== 'object' || Array.isArray(rawAns)) {
      throw new DecisionHttpError({
        status: 500,
        detail: `Upstream response missing answer for question "${q.internalId}".`,
        code: 'incomplete_upstream_response',
      });
    }
    const ans = rawAns as Record<string, unknown>;

    if (ans.type === 'refusal') {
      parsedAnswers.push({
        internalId: q.internalId,
        originalName: q.originalName,
        type: 'refusal',
      });
      continue;
    }

    if (ans.type !== q.type) {
      throw new DecisionHttpError({
        status: 500,
        detail: `Upstream answer type mismatch for "${q.internalId}": expected "${q.type}", got "${String(ans.type)}".`,
        code: 'invalid_upstream_response',
      });
    }

    if (q.type === 'noul') {
      const p = ans.noul;
      if (typeof p !== 'number' || !Number.isFinite(p) || p < 0 || p > 1) {
        throw new DecisionHttpError({
          status: 500,
          detail: `Upstream returned invalid noul probability for "${q.internalId}".`,
          code: 'invalid_upstream_response',
        });
      }
      parsedAnswers.push({
        internalId: q.internalId,
        originalName: q.originalName,
        type: 'noul',
        probability: p,
      });
    } else if (q.type === 'choice') {
      const expectedKeys = (q.choices ?? []).map((c) => c.wireKey);
      const rawProbs = ans.probabilities;
      if (!rawProbs || typeof rawProbs !== 'object' || Array.isArray(rawProbs)) {
        throw new DecisionHttpError({
          status: 500,
          detail: `Upstream choice answer "${q.internalId}" missing probabilities map.`,
          code: 'invalid_upstream_response',
        });
      }
      let norm;
      try {
        norm = normalizeProbabilities(rawProbs as Record<string, unknown>, expectedKeys);
      } catch (e) {
        throw new DecisionHttpError({
          status: 500,
          detail: (e as Error).message,
          code: 'invalid_upstream_response',
        });
      }
      const nativeConf =
        typeof ans.confidence === 'number' && Number.isFinite(ans.confidence)
          ? ans.confidence
          : undefined;
      const computedConf = choiceConfidence(norm.orderedValues);
      const winnerKey =
        mustRecomputeConfidence || norm.wasRescaled || typeof ans.choice !== 'string'
          ? argmaxChoice(expectedKeys, norm.orderedValues)
          : ans.choice;
      const matchedOpt = (q.choices ?? []).find((c) => c.wireKey === winnerKey);
      if (!matchedOpt) {
        throw new DecisionHttpError({
          status: 500,
          detail: `Upstream choice "${winnerKey}" is not in allowed options for "${q.internalId}".`,
          code: 'invalid_upstream_response',
        });
      }
      parsedAnswers.push({
        internalId: q.internalId,
        originalName: q.originalName,
        type: 'choice',
        choice: matchedOpt.value,
        choiceWireKey: winnerKey,
        confidence:
          mustRecomputeConfidence || norm.wasRescaled || nativeConf === undefined
            ? computedConf
            : nativeConf,
        probabilities: norm.probabilities,
        ...(mustRecomputeConfidence && nativeConf !== undefined
          ? { nativeConfidence: nativeConf }
          : {}),
        ...(norm.syntheticUniform ? { syntheticUniform: true } : {}),
      });
    } else if (q.type === 'score') {
      const levels = q.scoreLevels ?? [];
      const expectedKeys = levels.map((_, i) => String(i));
      const rawProbsObj: Record<string, unknown> = {};
      if (Array.isArray(ans.probabilities)) {
        // Requesty / OpenAI-like list [{value, probability}]
        for (const item of ans.probabilities) {
          const entry = item as { value?: unknown; probability?: unknown };
          if (entry.value !== undefined) {
            rawProbsObj[String(entry.value)] = entry.probability;
          }
        }
        // Fill missing zero levels if sparse list was returned
        for (const k of expectedKeys) {
          if (!(k in rawProbsObj)) rawProbsObj[k] = 0;
        }
      } else if (ans.probabilities && typeof ans.probabilities === 'object') {
        Object.assign(rawProbsObj, ans.probabilities as Record<string, unknown>);
      } else {
        throw new DecisionHttpError({
          status: 500,
          detail: `Upstream score answer "${q.internalId}" missing probabilities.`,
          code: 'invalid_upstream_response',
        });
      }

      let norm;
      try {
        norm = normalizeProbabilities(rawProbsObj, expectedKeys);
      } catch (e) {
        throw new DecisionHttpError({
          status: 500,
          detail: (e as Error).message,
          code: 'invalid_upstream_response',
        });
      }

      const nativeConf =
        typeof ans.confidence === 'number' && Number.isFinite(ans.confidence)
          ? ans.confidence
          : undefined;
      const computedScore = weightedScore(norm.orderedValues);
      const computedConf = scoreConfidence(norm.orderedValues);

      // Pioneer/Fastino returns integer index in `score` and float in `expected_level`
      let finalScore: number;
      if (
        targetCaps.scoreFormat === 'integer_with_expected_level' &&
        typeof ans.expected_level === 'number' &&
        Number.isFinite(ans.expected_level)
      ) {
        finalScore = ans.expected_level;
      } else if (
        mustRecomputeConfidence ||
        norm.wasRescaled ||
        typeof ans.score !== 'number' ||
        !Number.isFinite(ans.score)
      ) {
        finalScore = computedScore;
      } else {
        finalScore = ans.score;
      }

      const legend: Record<string, unknown> = {};
      if (Array.isArray(ans.legend)) {
        ans.legend.forEach((v, i) => {
          legend[String(i)] = v;
        });
      } else if (ans.legend && typeof ans.legend === 'object') {
        Object.assign(legend, ans.legend as Record<string, unknown>);
      } else {
        for (const lvl of levels) {
          legend[String(lvl.index)] = lvl.description ?? lvl.label;
        }
      }

      parsedAnswers.push({
        internalId: q.internalId,
        originalName: q.originalName,
        type: 'score',
        score: finalScore,
        confidence:
          mustRecomputeConfidence || norm.wasRescaled || nativeConf === undefined
            ? computedConf
            : nativeConf,
        legend,
        probabilities: norm.probabilities,
        ...(mustRecomputeConfidence && nativeConf !== undefined
          ? { nativeConfidence: nativeConf }
          : {}),
        ...(norm.syntheticUniform ? { syntheticUniform: true } : {}),
      });
    } else if (q.type === 'box') {
      let box;
      try {
        box = validateBoxCoordinates(ans.box);
      } catch (e) {
        throw new DecisionHttpError({
          status: 500,
          detail: (e as Error).message,
          code: 'invalid_upstream_response',
        });
      }
      const conf =
        ans.confidence === null || ans.confidence === undefined
          ? null
          : typeof ans.confidence === 'number' && Number.isFinite(ans.confidence)
            ? ans.confidence
            : null;
      parsedAnswers.push({
        internalId: q.internalId,
        originalName: q.originalName,
        type: 'box',
        box,
        confidence: conf,
      });
    }
  }

  try {
    validateDecisionAnswersFailClosed(irReq.questions, parsedAnswers);
  } catch (e) {
    throw new DecisionHttpError({
      status: 500,
      detail: (e as Error).message,
      code: 'invalid_upstream_response',
    });
  }

  const rawUsage = (obj.usage ?? {}) as Record<string, unknown>;
  const inputTokens =
    typeof rawUsage.input_tokens === 'number' && Number.isFinite(rawUsage.input_tokens)
      ? Math.max(0, Math.round(rawUsage.input_tokens))
      : 0;
  // Qwen omits output_tokens — tolerate gracefully and default to 0.
  const outputTokens =
    typeof rawUsage.output_tokens === 'number' && Number.isFinite(rawUsage.output_tokens)
      ? Math.max(0, Math.round(rawUsage.output_tokens))
      : 0;
  const reportedCostUsd =
    typeof rawUsage.cost === 'number' && Number.isFinite(rawUsage.cost) && rawUsage.cost >= 0
      ? rawUsage.cost
      : undefined;

  return {
    servedModel,
    ...(servedProvider ? { servedProvider } : {}),
    answers: parsedAnswers,
    usage: {
      inputTokens,
      outputTokens,
      totalTokens: inputTokens + outputTokens,
      ...(reportedCostUsd !== undefined ? { reportedCostUsd } : {}),
    },
    ...(upstreamRequestId ? { upstreamRequestId } : {}),
    nativeConfidenceFormula: targetCaps.confidenceFormula,
  };
}

/**
 * Serialize `DecisionIrResponse` into the TypeSafe System One response envelope.
 * - Never emits `confidence` on `noul`.
 * - Never converts `refusal` into a negative answer (throws 400 if refusal present).
 */
export function serializeSystemOneResponse(
  irResp: DecisionIrResponse,
  _irReq: DecisionIrRequest,
): Record<string, unknown> {
  const answers: Record<string, Record<string, unknown>> = {};
  for (const ans of irResp.answers) {
    if (ans.type === 'refusal') {
      throw new DecisionHttpError({
        status: 400,
        detail: `Upstream model refused question "${ans.internalId}"; System One cannot represent refusals.`,
        code: 'model_refusal',
        noFallback: true,
      });
    }
    if (ans.type === 'noul') {
      // TypeSafe spec: NoulAnswer NEVER includes `confidence`
      answers[ans.internalId] = {
        type: 'noul',
        noul: ans.probability,
      };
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
        legend: ans.legend,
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
      input_tokens: irResp.usage.inputTokens,
      output_tokens: irResp.usage.outputTokens,
    },
  };
}
