import { isRequestRefusal } from '../request-refusal';

describe('isRequestRefusal (#760)', () => {
  it('recognizes a policy refusal of the request', () => {
    expect(
      isRequestRefusal(
        403,
        '{"error":{"type":"permission_error","message":"This request violates our usage policy"}}',
      ),
    ).toBe(true);
    expect(isRequestRefusal(403, '{"error":{"code":"content_filter","message":"flagged"}}')).toBe(
      true,
    );
  });

  it('keeps credential and account 403s rotating the pool', () => {
    expect(isRequestRefusal(403, '{"error":{"message":"Invalid API key provided"}}')).toBe(false);
    expect(isRequestRefusal(403, '{"error":{"message":"Your subscription is suspended"}}')).toBe(
      false,
    );
    expect(isRequestRefusal(403, 'Forbidden')).toBe(false);
    expect(isRequestRefusal(403, '')).toBe(false);
  });

  it('only applies to 403', () => {
    expect(isRequestRefusal(400, 'content policy violation')).toBe(false);
  });
});
