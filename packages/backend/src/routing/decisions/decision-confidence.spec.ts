import {
  argmaxChoice,
  choiceConfidence,
  normalizeProbabilities,
  scoreConfidence,
  validateBoxCoordinates,
  validateDecisionAnswersFailClosed,
  weightedScore,
} from './decision-confidence';

describe('decision-confidence', () => {
  it('computes official TypeSafe choice_confidence formula', () => {
    expect(choiceConfidence([1.0, 0.0, 0.0])).toBeCloseTo(1.0, 6);
    expect(choiceConfidence([0.6, 0.3, 0.1])).toBeCloseTo(0.4, 6);
    expect(choiceConfidence([0.6, 0.2, 0.2])).toBeCloseTo(0.4, 6);
    expect(choiceConfidence([0.6, 0.4])).toBeCloseTo(0.2, 6);
    expect(choiceConfidence([0.5, 0.5])).toBeCloseTo(0.0, 6);
    expect(choiceConfidence([1.0])).toBe(1.0);
    expect(choiceConfidence([])).toBe(1.0);
  });

  it('computes official TypeSafe score_confidence formula', () => {
    expect(scoreConfidence([0, 0.5, 0.5])).toBeCloseTo(0.25, 6);
    expect(scoreConfidence([0.5, 0, 0.5])).toBeCloseTo(0.0, 6);
    expect(scoreConfidence([0.33, 0.67, 0.0])).toBeCloseTo(0.505, 3);
    expect(scoreConfidence([1.0, 0.0, 0.0])).toBeCloseTo(1.0, 6);
    expect(scoreConfidence([1.0])).toBe(1.0);
  });

  it('normalizes probabilities when sum deviates by > 1e-6 and handles zero sum', () => {
    const rescaled = normalizeProbabilities({ a: 0.6, b: 0.6 }, ['a', 'b']);
    expect(rescaled.wasRescaled).toBe(true);
    expect(rescaled.syntheticUniform).toBe(false);
    expect(rescaled.probabilities.a).toBeCloseTo(0.5, 6);
    expect(rescaled.probabilities.b).toBeCloseTo(0.5, 6);

    const zero = normalizeProbabilities({ a: 0, b: 0 }, ['a', 'b']);
    expect(zero.syntheticUniform).toBe(true);
    expect(zero.probabilities).toEqual({ a: 0.5, b: 0.5 });

    expect(() => normalizeProbabilities({ a: NaN, b: 1 }, ['a', 'b'])).toThrow();
    expect(() => normalizeProbabilities({ a: 1 }, ['a', 'b'])).toThrow();
  });

  it('computes argmaxChoice and weightedScore', () => {
    expect(argmaxChoice(['a', 'b', 'c'], [0.1, 0.7, 0.2])).toBe('b');
    expect(weightedScore([0.33, 0.67, 0.0])).toBeCloseTo(0.67, 6);
  });

  it('validates box coordinates strictly', () => {
    expect(validateBoxCoordinates({ top: 0.25, bottom: 0.82, left: 0.44, right: 0.84 })).toEqual({
      top: 0.25,
      bottom: 0.82,
      left: 0.44,
      right: 0.84,
    });
    expect(() =>
      validateBoxCoordinates({ top: 0.8, bottom: 0.2, left: 0.1, right: 0.5 }),
    ).toThrow();
    expect(() =>
      validateBoxCoordinates({ top: -0.1, bottom: 0.5, left: 0.1, right: 0.5 }),
    ).toThrow();
  });

  it('fails closed when answers are missing, mismatched, or non-finite', () => {
    const questions = [
      { internalId: 'q1', originalName: 'q1', type: 'noul' as const, instructions: 'x' },
    ];
    expect(() => validateDecisionAnswersFailClosed(questions, [])).toThrow(/Missing answer/);
    expect(() =>
      validateDecisionAnswersFailClosed(questions, [
        { internalId: 'q1', type: 'noul', probability: Number.NaN },
      ]),
    ).toThrow(/Invalid noul/);
    expect(() =>
      validateDecisionAnswersFailClosed(questions, [{ internalId: 'q1', type: 'refusal' }]),
    ).not.toThrow();
  });
});
