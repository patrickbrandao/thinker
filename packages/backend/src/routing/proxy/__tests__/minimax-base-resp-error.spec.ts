import { embeddedUpstreamError } from '../upstream-error-classifier';

const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).buffer;

describe('embeddedUpstreamError: MiniMax base_resp in a 200', () => {
  it('maps an empty balance to 402 and a spent window to 429', () => {
    expect(
      embeddedUpstreamError(
        bytes({ base_resp: { status_code: 1008, status_msg: 'insufficient balance' } }),
      ),
    ).toMatchObject({ status: 402 });
    expect(
      embeddedUpstreamError(bytes({ choices: null, base_resp: { status_code: 2056 } })),
    ).toMatchObject({ status: 429 });
    expect(embeddedUpstreamError(bytes({ base_resp: { status_code: 9999 } }))).toMatchObject({
      status: 502,
    });
  });

  it('leaves a successful answer alone', () => {
    expect(
      embeddedUpstreamError(
        bytes({
          choices: [{ message: { role: 'assistant', content: 'hi' } }],
          base_resp: { status_code: 0, status_msg: '' },
        }),
      ),
    ).toBeNull();
    // A non-zero code next to real output is not treated as a failure.
    expect(
      embeddedUpstreamError(
        bytes({ choices: [{ message: { content: 'hi' } }], base_resp: { status_code: 1002 } }),
      ),
    ).toBeNull();
  });
});
