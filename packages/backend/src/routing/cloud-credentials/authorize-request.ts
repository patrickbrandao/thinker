import { createSign } from 'crypto';
import { outboundFetch } from '../../common/outbound/outbound-proxy';
import { signAwsRequest, type AwsSigningKeys } from './aws-sigv4';
import {
  CloudCredentialError,
  credentialFingerprint,
  parseCloudCredential,
  type AwsCredential,
  type GoogleServiceAccount,
} from './cloud-credentials';

export const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GOOGLE_SCOPE = 'https://www.googleapis.com/auth/cloud-platform';
const ISSUER_TIMEOUT_MS = 15_000;
/** Temporary credentials are replaced this long before they expire. */
const REFRESH_MARGIN_MS = 5 * 60_000;
const MAX_CACHED = 500;

interface Issued<T> {
  value: T;
  expiresAt: number;
}

/** Temporary credentials by fingerprint, issued once however many requests wait. */
class IssuedCache<T> {
  private readonly entries = new Map<string, Issued<T>>();
  private readonly pending = new Map<string, Promise<Issued<T>>>();

  async get(key: string, issue: () => Promise<Issued<T>>): Promise<T> {
    const cached = this.entries.get(key);
    if (cached && cached.expiresAt - REFRESH_MARGIN_MS > Date.now()) return cached.value;
    let running = this.pending.get(key);
    if (!running) {
      running = issue().finally(() => this.pending.delete(key));
      this.pending.set(key, running);
    }
    const issued = await running;
    this.entries.delete(key);
    this.entries.set(key, issued);
    if (this.entries.size > MAX_CACHED) {
      this.entries.delete(this.entries.keys().next().value as string);
    }
    return issued.value;
  }

  clear(): void {
    this.entries.clear();
    this.pending.clear();
  }
}

const assumedRoles = new IssuedCache<AwsSigningKeys>();
const googleTokens = new IssuedCache<string>();

export function clearIssuedCredentialsForTests(): void {
  assumedRoles.clear();
  googleTokens.clear();
}

async function callIssuer(name: string, url: string, init: RequestInit): Promise<string> {
  let response: Response;
  let body: string;
  try {
    response = await outboundFetch(url, {
      ...init,
      redirect: 'error',
      signal: AbortSignal.timeout(ISSUER_TIMEOUT_MS),
    });
    body = await response.text();
  } catch {
    throw new CloudCredentialError(`${name} did not answer`, 502);
  }
  if (!response.ok) {
    // Error codes only: an issuer may echo parts of the request back.
    const code =
      /<Code>([\w.]{1,80})<\/Code>/.exec(body)?.[1] ??
      /"error"\s*:\s*"([\w.]{1,80})"/.exec(body)?.[1];
    throw new CloudCredentialError(
      `${name} refused the credential (HTTP ${response.status}${code ? `, ${code}` : ''})`,
      response.status >= 500 ? 502 : 401,
    );
  }
  return body;
}

function xmlValue(xml: string, tag: string): string | undefined {
  return new RegExp(`<${tag}>([^<]+)</${tag}>`).exec(xml)?.[1];
}

function ownKeys(credential: AwsCredential): AwsSigningKeys {
  return {
    accessKeyId: credential.access_key_id,
    secretAccessKey: credential.secret_access_key,
    ...(credential.session_token ? { sessionToken: credential.session_token } : {}),
  };
}

async function assumeRole(
  credential: AwsCredential,
  region: string,
): Promise<Issued<AwsSigningKeys>> {
  const url = `https://sts.${region}.amazonaws.com/`;
  const body = new URLSearchParams({
    Action: 'AssumeRole',
    Version: '2011-06-15',
    RoleArn: credential.role_arn!,
    RoleSessionName: 'thinker',
    DurationSeconds: '3600',
  }).toString();
  const headers = { 'Content-Type': 'application/x-www-form-urlencoded; charset=utf-8' };
  const xml = await callIssuer('AWS STS', url, {
    method: 'POST',
    headers: {
      ...headers,
      ...signAwsRequest({
        method: 'POST',
        url,
        headers,
        body,
        region,
        service: 'sts',
        keys: ownKeys(credential),
      }),
    },
    body,
  });
  const accessKeyId = xmlValue(xml, 'AccessKeyId');
  const secretAccessKey = xmlValue(xml, 'SecretAccessKey');
  const sessionToken = xmlValue(xml, 'SessionToken');
  const expiresAt = Date.parse(xmlValue(xml, 'Expiration') ?? '');
  if (!accessKeyId || !secretAccessKey || !sessionToken || Number.isNaN(expiresAt)) {
    throw new CloudCredentialError('AWS STS sent an unreadable AssumeRole answer', 502);
  }
  return { value: { accessKeyId, secretAccessKey, sessionToken }, expiresAt };
}

/** RS256 assertion of the service account for Google's token endpoint. */
export function googleAssertion(account: GoogleServiceAccount, nowMs = Date.now()): string {
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const issuedAt = Math.floor(nowMs / 1000);
  const unsigned = `${encode({
    alg: 'RS256',
    typ: 'JWT',
    ...(account.private_key_id ? { kid: account.private_key_id } : {}),
  })}.${encode({
    iss: account.client_email,
    scope: GOOGLE_SCOPE,
    aud: GOOGLE_TOKEN_URL,
    iat: issuedAt,
    exp: issuedAt + 3600,
  })}`;
  const signature = createSign('RSA-SHA256').update(unsigned).sign(account.private_key);
  return `${unsigned}.${signature.toString('base64url')}`;
}

async function googleToken(account: GoogleServiceAccount): Promise<Issued<string>> {
  const body = await callIssuer('Google OAuth', GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: googleAssertion(account),
    }).toString(),
  });
  let answer: { access_token?: unknown; expires_in?: unknown } = {};
  try {
    answer = JSON.parse(body) as typeof answer;
  } catch {
    // Handled below: no token.
  }
  if (typeof answer.access_token !== 'string' || !answer.access_token) {
    throw new CloudCredentialError('Google OAuth sent no access token', 502);
  }
  const lifetime = typeof answer.expires_in === 'number' ? answer.expires_in : 3600;
  return { value: answer.access_token, expiresAt: Date.now() + lifetime * 1000 };
}

const AWS_REGION_IN_HOST = /\.([a-z]{2}(?:-[a-z]+)+-\d+)\./;

/** Signing scope of a Bedrock URL: Mantle has its own service name. */
export function bedrockSigningScope(
  url: string,
  region?: string | null,
): { region: string; service: string } {
  const host = new URL(url).hostname;
  return {
    region: AWS_REGION_IN_HOST.exec(host)?.[1] ?? region ?? 'us-east-1',
    service: /(?:^|[.-])mantle(?:[.-]|$)/.test(host) ? 'bedrock-mantle' : 'bedrock',
  };
}

/**
 * Headers of a request, authorized with the connection's credential. Plain API
 * keys are already in `headers` and come back unchanged; a cloud credential
 * signs the request (AWS SigV4) or adds its access token (Google). Call it
 * last, with the exact body that goes out.
 */
export async function authorizeCloudRequest(
  apiKey: string,
  request: {
    method: string;
    url: string;
    headers: Record<string, string>;
    body?: string | Buffer;
    region?: string | null;
  },
): Promise<Record<string, string>> {
  const credential = parseCloudCredential(apiKey);
  if (!credential) return request.headers;

  if (credential.type === 'service_account') {
    const token = await googleTokens.get(credentialFingerprint(credential), () =>
      googleToken(credential),
    );
    return { ...request.headers, Authorization: `Bearer ${token}` };
  }

  const scope = bedrockSigningScope(request.url, request.region);
  const keys = credential.role_arn
    ? await assumedRoles.get(credentialFingerprint(credential, scope.region), () =>
        assumeRole(credential, scope.region),
      )
    : ownKeys(credential);
  const contentType = Object.entries(request.headers).find(
    ([name]) => name.toLowerCase() === 'content-type',
  )?.[1];
  return {
    ...request.headers,
    ...signAwsRequest({
      method: request.method,
      url: request.url,
      headers: contentType ? { 'content-type': contentType } : {},
      body: request.body,
      region: scope.region,
      service: scope.service,
      keys,
    }),
  };
}
