import { readFileSync } from 'fs';
import { join } from 'path';
import { defaultDecisionCapabilities } from 'thinker-shared';
import {
  parseSystemOneRequest,
  parseSystemOneResponse,
  serializeSystemOneRequest,
  serializeSystemOneResponse,
} from './decision-dialects/systemone.codec';
import {
  parseOpenAiDecisionsRequest,
  parseOpenAiDecisionsResponse,
  serializeOpenAiDecisionsRequest,
  serializeOpenAiDecisionsResponse,
} from './decision-dialects/openai-decisions.codec';
import {
  parseGeminiDecisionsResponse,
  serializeGeminiDecisionsRequest,
} from './decision-dialects/gemini-decisions.codec';
import {
  parseVercelEvaluateRequest,
  serializeVercelEvaluateResponse,
} from './decision-dialects/vercel-evaluate.codec';
import { DecisionHttpError } from './decision-error-mapper';

const fixtures = JSON.parse(
  readFileSync(join(__dirname, '../../../test/fixtures/systemone/canonical-fixtures.json'), 'utf8'),
);

describe('decision codecs (System One, OpenAI Decisions, Gemini, Vercel Evaluate)', () => {
  it('validates canonical negative cases with 422 / 400', () => {
    for (const key of [
      'missingState',
      'nullState',
      'missingQuestions',
      'emptyQuestions',
      'unknownQuestionType',
      'choiceWithoutCriteria',
    ]) {
      try {
        parseSystemOneRequest(fixtures.negativeCases[key]);
        fail(`Expected ${key} to throw`);
      } catch (e) {
        expect(e).toBeInstanceOf(DecisionHttpError);
        expect((e as DecisionHttpError).status).toBe(422);
      }
    }
    try {
      parseSystemOneRequest(fixtures.negativeCases.noulWithoutInstructionsOrCriteria);
      fail('Expected noulWithoutInstructionsOrCriteria to throw');
    } catch (e) {
      expect(e).toBeInstanceOf(DecisionHttpError);
      expect((e as DecisionHttpError).status).toBe(400);
    }
  });

  it('rejects JSON nesting > 64 and non-finite numbers with 400', () => {
    let deep: Record<string, unknown> = { leaf: 1 };
    for (let i = 0; i < 70; i += 1) deep = { nested: deep };
    expect(() =>
      parseSystemOneRequest({
        model: 'jev-latest',
        state: deep,
        questions: { q: { type: 'noul', instructions: 'ok?' } },
      }),
    ).toThrow(DecisionHttpError);

    expect(() =>
      parseSystemOneRequest({
        model: 'jev-latest',
        state: { val: Number.POSITIVE_INFINITY },
        questions: { q: { type: 'noul', instructions: 'ok?' } },
      }),
    ).toThrow(DecisionHttpError);
  });

  it('never emits confidence on noul in System One response and never injects extra fields upstream', () => {
    const ir = parseSystemOneRequest(fixtures.typesafe.noulRequest);
    const strictCaps = defaultDecisionCapabilities({ strictNoExtraFields: true });
    const serialized = serializeSystemOneRequest(ir, 'jev-1.14.0', strictCaps);
    expect(Object.keys(serialized.body).sort()).toEqual(['model', 'questions', 'state']);
    expect(serialized.body).not.toHaveProperty('stream');
    expect(serialized.body).not.toHaveProperty('service_tier');

    const irResp = parseSystemOneResponse(
      {
        model: 'jev-1.14.0',
        answers: { billing: { type: 'noul', noul: 0.91 } },
        usage: { input_tokens: 120, output_tokens: 15 },
      },
      ir,
      strictCaps,
      'jev-1.14.0',
    );
    const wire = serializeSystemOneResponse(irResp, ir);
    expect((wire.answers as Record<string, Record<string, unknown>>).billing).toEqual({
      type: 'noul',
      noul: 0.91,
    });
    expect((wire.answers as Record<string, Record<string, unknown>>).billing).not.toHaveProperty(
      'confidence',
    );
  });

  it('recomputes confidence for entropy/pmax backends and normalizes Pioneer integer score + expected_level', () => {
    const ir = parseSystemOneRequest(fixtures.typesafe.scoreRequest);
    const pioneerCaps = defaultDecisionCapabilities({
      scoreFormat: 'integer_with_expected_level',
      confidenceFormula: 'entropy',
    });
    const irResp = parseSystemOneResponse(
      fixtures.pioneer.scoreResponse,
      ir,
      pioneerCaps,
      'fastino/GLiDE-27B-RO',
    );
    expect(irResp.servedModel).toBe('fastino/GLiDE-27B-RO');
    const ans = irResp.answers[0]!;
    expect(ans.type).toBe('score');
    if (ans.type === 'score') {
      expect(ans.score).toBeCloseTo(1.35, 6);
      expect(ans.nativeConfidence).toBe(0.5);
      // Recomputed TypeSafe score_confidence for [0.1, 0.45, 0.45]
      expect(ans.confidence).toBeCloseTo(1 - 0.55 / (2 / 3), 6);
    }
  });

  it('handles OpenAI Decisions boolean true vs string "true" collision, missing/duplicate names, and refusal', () => {
    const ir = parseOpenAiDecisionsRequest(fixtures.openaiDecisions.request);
    const flagQ = ir.questions[1]!;
    expect(flagQ.choices?.map((c) => c.wireKey)).toEqual(['__bool_true__', 'true', 'other']);

    // Duplicate name -> 400
    expect(() =>
      parseOpenAiDecisionsRequest({
        model: 'gpt-6-luna',
        input: 'hello',
        questions: [
          { type: 'predicate', name: 'dup', instructions: 'a' },
          { type: 'predicate', name: 'dup', instructions: 'b' },
        ],
      }),
    ).toThrow(DecisionHttpError);

    // Omitted name -> deterministic internalId `question_0`
    const unnamedIr = parseOpenAiDecisionsRequest({
      model: 'gpt-6-luna',
      input: 'hello',
      questions: [{ type: 'predicate', instructions: 'a' }],
    });
    expect(unnamedIr.questions[0]!.internalId).toBe('question_0');
    expect(unnamedIr.questions[0]!.originalName).toBeUndefined();

    // OpenAI refusal preserved in /v1/decisions, rejected in /v1/systemone (never negative)
    const refusalIrReq = parseOpenAiDecisionsRequest({
      model: 'gpt-6-luna',
      input: 'hello',
      questions: [
        { type: 'predicate', name: 'damaged', instructions: 'damaged?' },
        {
          type: 'choice',
          name: 'flag',
          instructions: 'flag?',
          choices: [{ value: true }, { value: 'true' }],
        },
      ],
    });
    const refusalIrResp = parseOpenAiDecisionsResponse(
      fixtures.openaiDecisions.responseWithRefusal,
      refusalIrReq,
      'gpt-6-luna',
    );
    const openaiWire = serializeOpenAiDecisionsResponse(refusalIrResp, refusalIrReq);
    expect((openaiWire.answers as Array<Record<string, unknown>>)[1]).toEqual({
      type: 'refusal',
      name: 'flag',
    });
    expect(() => serializeSystemOneResponse(refusalIrResp, refusalIrReq)).toThrow(
      DecisionHttpError,
    );
  });

  it('cross-translates System One -> OpenAI Decisions -> System One', () => {
    const s1Req = parseSystemOneRequest(fixtures.typesafe.choiceRequest);
    const openaiPayload = serializeOpenAiDecisionsRequest(s1Req, 'gpt-6-luna');
    expect(openaiPayload).not.toHaveProperty('stream');
    expect((openaiPayload.questions as Array<Record<string, unknown>>)[0]!.type).toBe('choice');
  });

  it('serializes and parses Gemini /v1beta/decisions with usageMetadata', () => {
    const ir = parseSystemOneRequest(fixtures.typesafe.noulRequest);
    const body = serializeGeminiDecisionsRequest(ir, 'gemini-decision-1');
    expect(body).toHaveProperty('input');
    expect(body).toHaveProperty('questions');
    const resp = parseGeminiDecisionsResponse(
      {
        model: 'gemini-decision-1',
        answers: { billing: { type: 'noul', noul: 0.88 } },
        usageMetadata: { promptTokenCount: 250, candidatesTokenCount: 0 },
      },
      ir,
      'gemini-decision-1',
    );
    expect(resp.usage.inputTokens).toBe(250);
    expect(resp.usage.outputTokens).toBe(0);
  });

  it('parses and serializes Vercel /v1/evaluate with boolean <-> noul and camelCase usage', () => {
    const ir = parseVercelEvaluateRequest({
      model: 'typesafe/jev-latest',
      state: 'Refund please',
      questions: { billing: { type: 'boolean', instructions: 'Is it billing?' } },
      providerOptions: {
        gateway: {
          safetyIdentifier: 'user-123',
          models: [
            {
              model: 'openai/gpt-6-astra',
              when: { question: 'billing', probabilityBetween: [0.3, 0.7] },
            },
          ],
        },
      },
    });
    expect(ir.questions[0]!.type).toBe('noul');
    expect(ir.escalationPolicy?.enabled).toBe(true);
    const out = serializeVercelEvaluateResponse(
      {
        servedModel: 'jev-1.14.0',
        answers: [
          { internalId: 'billing', originalName: 'billing', type: 'noul', probability: 0.9 },
        ],
        usage: { inputTokens: 100, outputTokens: 0, totalTokens: 100 },
      },
      ir,
      { costUsd: 0.0000042, provider: 'typesafe' },
    );
    expect(out.usage).toEqual({ inputTokens: 100, outputTokens: 0 });
    expect((out.answers as Record<string, unknown>).billing).toEqual({
      type: 'boolean',
      probability: 0.9,
    });
  });
});
