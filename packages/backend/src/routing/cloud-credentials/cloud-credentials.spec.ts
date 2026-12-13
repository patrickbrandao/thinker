import { createVerify, generateKeyPairSync } from 'crypto';
import { BadRequestException } from '@nestjs/common';
import { outboundFetch } from '../../common/outbound/outbound-proxy';
import {
  authorizeCloudRequest,
  bedrockSigningScope,
  clearIssuedCredentialsForTests,
  GOOGLE_TOKEN_URL,
  googleAssertion,
} from './authorize-request';
import {
  cloudSafeHeaders,
  isServiceAccountKey,
  normalizeSubmittedKey,
  parseCloudCredential,
  storedKeyPrefix,
  type GoogleServiceAccount,
} from './cloud-credentials';

jest.mock('../../common/outbound/outbound-proxy', () => ({ outboundFetch: jest.fn() }));
const fetchMock = outboundFetch as jest.MockedFunction<typeof outboundFetch>;

const { privateKey, publicKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
});

const AWS = {
  type: 'aws_access_key',
  access_key_id: 'AKIDEXAMPLEEXAMPLE00',
  secret_access_key: 'wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY',
};
const ACCOUNT = {
  type: 'service_account',
  project_id: 'my-project',
  private_key_id: 'kid1',
  private_key: privateKey,
  client_email: 'bot@my-project.iam.gserviceaccount.com',
  token_uri: 'https://evil.example/token',
};
const URL_MANTLE = 'https://bedrock-mantle.us-west-2.api.aws/v1/chat/completions';

beforeEach(() => {
  fetchMock.mockReset();
  clearIssuedCredentialsForTests();
});

describe('normalizeSubmittedKey', () => {
  it('leaves plain keys and other providers alone', () => {
    expect(normalizeSubmittedKey('bedrock', 'api_key', 'ABSK123')).toBe('ABSK123');
    expect(normalizeSubmittedKey('openai', 'api_key', '{"a":1}')).toBe('{"a":1}');
  });

  it('keeps only the fields of an AWS access key', () => {
    const stored = normalizeSubmittedKey(
      'bedrock',
      'api_key',
      JSON.stringify({ ...AWS, session_token: '', role_arn: '', extra: 'x' }),
    );
    expect(JSON.parse(stored)).toEqual(AWS);
    expect(storedKeyPrefix(stored)).toBe('AKIDEXAM');
  });

  it.each([
    ['a short access key id', { ...AWS, access_key_id: 'AKI' }],
    ['a secret with spaces', { ...AWS, secret_access_key: 'with space in the middle' }],
    ['a user ARN as the role', { ...AWS, role_arn: 'arn:aws:iam::123456789012:user/me' }],
  ])('refuses %s', (_name, doc) => {
    expect(() => normalizeSubmittedKey('bedrock', 'api_key', JSON.stringify(doc))).toThrow(
      BadRequestException,
    );
  });

  it('drops token_uri and rebuilds a flattened private key', () => {
    const stored = normalizeSubmittedKey(
      'vertex',
      'api_key',
      JSON.stringify({ ...ACCOUNT, private_key: privateKey.replace(/\n/g, ' ') }),
    );
    expect(stored).not.toContain('evil');
    expect(isServiceAccountKey(stored)).toBe(true);
    const account = parseCloudCredential(stored) as GoogleServiceAccount;
    expect(account.private_key.trim()).toBe(privateKey.trim());
    expect(storedKeyPrefix(stored)).toBe('bot@my-p');
  });

  it('refuses a service account without a usable private key', () => {
    const doc = JSON.stringify({ ...ACCOUNT, private_key: 'nope' });
    expect(() => normalizeSubmittedKey('vertex', 'api_key', doc)).toThrow(BadRequestException);
    expect(() => normalizeSubmittedKey('vertex', 'api_key', '{broken')).toThrow(
      BadRequestException,
    );
  });
});

describe('cloudSafeHeaders', () => {
  const build = cloudSafeHeaders((key: string) => ({
    Authorization: `Bearer ${key}`,
    'x-api-key': key,
    'Content-Type': 'application/json',
  }));

  it('never turns a cloud credential into a header', () => {
    expect(build(JSON.stringify(AWS))).toEqual({ 'Content-Type': 'application/json' });
    expect(build('plain').Authorization).toBe('Bearer plain');
  });
});

describe('authorizeCloudRequest', () => {
  const request = {
    method: 'POST',
    url: URL_MANTLE,
    headers: { 'Content-Type': 'application/json' },
    body: '{}',
  };

  it('returns the headers of a plain key untouched', async () => {
    const headers = { Authorization: 'Bearer k' };
    await expect(authorizeCloudRequest('k', { ...request, headers })).resolves.toBe(headers);
  });

  it('signs Bedrock requests for the host region and service', async () => {
    const headers = await authorizeCloudRequest(JSON.stringify(AWS), request);
    expect(headers.Authorization).toMatch(
      /Credential=AKIDEXAMPLEEXAMPLE00\/\d{8}\/us-west-2\/bedrock-mantle\/aws4_request/,
    );
    expect(JSON.stringify(headers)).not.toContain(AWS.secret_access_key);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('reads the signing scope from the URL, then from the connection', () => {
    expect(bedrockSigningScope('https://bedrock-runtime.eu-central-1.amazonaws.com/x')).toEqual({
      region: 'eu-central-1',
      service: 'bedrock',
    });
    expect(bedrockSigningScope('https://bedrock.internal/x', 'sa-east-1').region).toBe('sa-east-1');
  });

  it('assumes the role once for concurrent requests and signs with its keys', async () => {
    fetchMock.mockImplementation(
      async () =>
        new Response(
          `<AssumeRoleResponse><AssumeRoleResult><Credentials><AccessKeyId>ASIATEMP</AccessKeyId>
          <SecretAccessKey>tempsecret</SecretAccessKey><SessionToken>temptoken</SessionToken>
          <Expiration>${new Date(Date.now() + 3_600_000).toISOString()}</Expiration>
          </Credentials></AssumeRoleResult></AssumeRoleResponse>`,
        ),
    );
    const key = JSON.stringify({ ...AWS, role_arn: 'arn:aws:iam::123456789012:role/llm' });
    const [first] = await Promise.all([
      authorizeCloudRequest(key, request),
      authorizeCloudRequest(key, request),
    ]);
    await authorizeCloudRequest(key, request);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe('https://sts.us-west-2.amazonaws.com/');
    expect(first.Authorization).toContain('Credential=ASIATEMP/');
    expect(first['X-Amz-Security-Token']).toBe('temptoken');
  });

  it('reports a refused role by its error code only', async () => {
    fetchMock.mockResolvedValue(
      new Response('<Error><Code>AccessDenied</Code><Message>secret detail</Message></Error>', {
        status: 403,
      }),
    );
    const key = JSON.stringify({ ...AWS, role_arn: 'arn:aws:iam::123456789012:role/llm' });
    await expect(authorizeCloudRequest(key, request)).rejects.toMatchObject({
      status: 401,
      message: 'AWS STS refused the credential (HTTP 403, AccessDenied)',
    });
  });

  it('exchanges a service account for one cached access token', async () => {
    fetchMock.mockImplementation(
      async () => new Response(JSON.stringify({ access_token: 'ya29.x', expires_in: 3599 })),
    );
    const key = normalizeSubmittedKey('vertex', 'api_key', JSON.stringify(ACCOUNT));
    const vertex = { ...request, url: 'https://aiplatform.googleapis.com/v1/x' };
    const [first] = await Promise.all([
      authorizeCloudRequest(key, vertex),
      authorizeCloudRequest(key, vertex),
    ]);
    expect(first.Authorization).toBe('Bearer ya29.x');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe(GOOGLE_TOKEN_URL);
  });
});

describe('googleAssertion', () => {
  it('is an RS256 JWT for the token endpoint, signed by the account', () => {
    const jwt = googleAssertion(ACCOUNT as unknown as GoogleServiceAccount, 1_700_000_000_000);
    const [header, claims, signature] = jwt.split('.');
    const decode = (part: string) => JSON.parse(Buffer.from(part, 'base64url').toString());
    expect(decode(header)).toEqual({ alg: 'RS256', typ: 'JWT', kid: 'kid1' });
    expect(decode(claims)).toMatchObject({
      iss: ACCOUNT.client_email,
      aud: GOOGLE_TOKEN_URL,
      iat: 1_700_000_000,
      exp: 1_700_003_600,
    });
    const verifier = createVerify('RSA-SHA256').update(`${header}.${claims}`);
    expect(verifier.verify(publicKey, Buffer.from(signature, 'base64url'))).toBe(true);
  });
});
