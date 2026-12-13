import { signAwsRequest } from './aws-sigv4';

// AWS's published Signature Version 4 test suite (awslabs/aws-c-auth).
const KEYS = {
  accessKeyId: 'AKIDEXAMPLE',
  secretAccessKey: 'wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY',
};
const BASE = {
  method: 'GET',
  region: 'us-east-1',
  service: 'service',
  keys: KEYS,
  now: new Date('2015-08-30T12:36:00Z'),
};
const signature = (authorization: string) => /Signature=([0-9a-f]{64})$/.exec(authorization)?.[1];

describe('signAwsRequest', () => {
  it.each([
    [
      'get-vanilla',
      'https://example.amazonaws.com/',
      '5fa00fa31553b73ebf1942676e86291e8372ff2a2260956d9b8aae1d763fbf31',
    ],
    [
      'get-vanilla-query-order-key-case',
      'https://example.amazonaws.com/?Param2=value2&Param1=value1',
      'b97d918cfa904a5beff61c982a1b6f458b799221646efd99d3219ec94cdf2500',
    ],
    [
      'get-vanilla-utf8-query',
      'https://example.amazonaws.com/?ሴ=bar',
      '2cdec8eed098649ff3a119c94853b13c643bcf08f8b0a1d91e12c9027818dd04',
    ],
  ])('matches the %s vector', (_name, url, expected) => {
    expect(signature(signAwsRequest({ ...BASE, url }).Authorization)).toBe(expected);
  });

  it('signs the content type and the body (post-x-www-form-urlencoded, without Content-Length)', () => {
    const headers = signAwsRequest({
      ...BASE,
      method: 'POST',
      url: 'https://example.amazonaws.com/',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'Param1=value1',
    });
    expect(headers.Authorization).toContain('SignedHeaders=content-type;host;x-amz-date');
    const other = signAwsRequest({
      ...BASE,
      method: 'POST',
      url: 'https://example.amazonaws.com/',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'Param1=value2',
    });
    expect(other.Authorization).not.toBe(headers.Authorization);
  });

  it('signs a temporary session token', () => {
    const headers = signAwsRequest({
      ...BASE,
      url: 'https://example.amazonaws.com/',
      keys: { ...KEYS, sessionToken: 'session' },
    });
    expect(headers['X-Amz-Security-Token']).toBe('session');
    expect(headers.Authorization).toContain('SignedHeaders=host;x-amz-date;x-amz-security-token');
  });

  it('encodes a path with a colon once more than it is sent (Bedrock model ids)', () => {
    const sent = signAwsRequest({ ...BASE, url: 'https://example.amazonaws.com/model/a%3A0/x' });
    const raw = signAwsRequest({ ...BASE, url: 'https://example.amazonaws.com/model/a:0/x' });
    expect(sent.Authorization).not.toBe(raw.Authorization);
  });
});
