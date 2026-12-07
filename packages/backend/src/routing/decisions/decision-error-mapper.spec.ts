import {
  classifyUpstreamDecisionError,
  DecisionHttpError,
  extractDecisionUpstreamErrorMessage,
  formatDecisionErrorResponse,
} from './decision-error-mapper';
import { matchDecisionCapabilities } from './decision-capability-matcher';
import { defaultDecisionCapabilities } from 'thinker-shared';
import { parseSystemOneRequest } from './decision-dialects/systemone.codec';

describe('decision-error-mapper & capability-matcher', () => {
  it('maps 503 overload to 529 on /v1/systemone with retry-after headers', () => {
    const err = new DecisionHttpError({
      status: 503,
      detail: 'Overloaded',
      retryAfterMs: 1500,
    });
    const s1 = formatDecisionErrorResponse('systemone', err);
    expect(s1.status).toBe(529);
    expect(s1.body).toEqual({ detail: 'Overloaded' });
    expect(s1.headers['retry-after-ms']).toBe('1500');
    expect(s1.headers['retry-after']).toBe('2');

    const oa = formatDecisionErrorResponse('openai_decisions', err);
    expect(oa.status).toBe(503);
    expect(oa.body).toHaveProperty('error.message', 'Overloaded');
  });

  it('never triggers fallback on 400/422 validation errors and treats 404 as capacity error without cooldown', () => {
    const c422 = classifyUpstreamDecisionError(
      'typesafe',
      422,
      JSON.stringify({ detail: [{ loc: ['body', 'state'], msg: 'required' }] }),
    );
    expect(c422.triggerFallback).toBe(false);
    expect(c422.triggerCooldown).toBe(false);

    const c404 = classifyUpstreamDecisionError('qwen', 404, '<html>404 Not Found</html>');
    expect(c404.isCapacityError).toBe(true);
    expect(c404.retryable).toBe(false);
    expect(c404.triggerCooldown).toBe(false);

    const cBedrock = classifyUpstreamDecisionError(
      'bedrock',
      200,
      '{"__type":"UnknownOperationException"}',
    );
    expect(cBedrock.isCapacityError).toBe(true);
    expect(cBedrock.httpStatus).toBe(400);

    const c501 = classifyUpstreamDecisionError(
      'llamacpp',
      501,
      '{"error":{"message":"This model is not a decision model"}}',
    );
    expect(c501.httpStatus).toBe(400);
    expect(c501.invalidateCatalog).toBe(true);

    const c425 = classifyUpstreamDecisionError('pioneer', 425, '{"detail":"Model loading"}');
    expect(c425.retryable).toBe(true);
    expect(c425.httpStatus).toBe(529);
  });

  it('extracts heterogeneous error envelopes', () => {
    expect(extractDecisionUpstreamErrorMessage('{"detail":"bad"}').message).toBe('bad');
    expect(extractDecisionUpstreamErrorMessage('{"error":"ollama error"}').message).toBe(
      'ollama error',
    );
    expect(
      extractDecisionUpstreamErrorMessage('{"message":"kilo err","error_type":"rate"}'),
    ).toEqual({
      message: 'kilo err',
      code: 'rate',
    });
  });

  it('filters incompatible backends via matchDecisionCapabilities', () => {
    const ir = parseSystemOneRequest({
      model: 'jev-latest',
      state: 'hello',
      questions: {
        q1: { type: 'choice', criteria: { a: null, b: null, c: null } },
      },
    });
    const textOnly2Opts = defaultDecisionCapabilities({
      limits: { maxChoiceOptions: 2 },
    });
    const res = matchDecisionCapabilities(ir, textOnly2Opts);
    expect(res.compatible).toBe(false);
    expect(res.reasons[0]).toMatch(/has 3 options/);
  });
});
