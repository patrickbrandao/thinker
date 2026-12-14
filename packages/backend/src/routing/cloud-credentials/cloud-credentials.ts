import { createHash, createPrivateKey } from 'crypto';
import { BadRequestException } from '@nestjs/common';
import { PROVIDER_BY_ID_OR_ALIAS } from '../../common/constants/providers';

/**
 * Cloud credentials a connection may hold instead of an API key: an AWS access
 * key (Bedrock) or a Google service account (Vertex AI). Both are stored in
 * the connection's encrypted key slot as a normalized JSON document, so they
 * follow the same encryption, rotation and masking as any API key. They never
 * travel in a request: `authorizeCloudRequest` signs with them instead.
 */
export interface AwsCredential {
  type: 'aws_access_key';
  access_key_id: string;
  secret_access_key: string;
  session_token?: string;
  /** Role assumed through STS with the access key; requests use its keys. */
  role_arn?: string;
}

export interface GoogleServiceAccount {
  type: 'service_account';
  project_id: string;
  client_email: string;
  private_key_id?: string;
  private_key: string;
}

export type CloudCredential = AwsCredential | GoogleServiceAccount;

/** The credential could not be turned into authorization (STS or Google refused). */
export class CloudCredentialError extends Error {
  constructor(
    message: string,
    /** 401 when the credential was refused, 502 when its issuer did not answer. */
    readonly status: number,
  ) {
    super(message);
    this.name = 'CloudCredentialError';
  }
}

const ACCESS_KEY_ID = /^[A-Z0-9]{16,128}$/;
const ROLE_ARN = /^arn:aws(?:-[a-z]+)*:iam::\d{12}:role\/[\w+=,.@/-]{1,512}$/;
const CLIENT_EMAIL = /^[^@\s]+@[^@\s]+$/;
const PROJECT_ID = /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/;

function parseObject(raw: string): Record<string, unknown> | null {
  if (!raw.trimStart().startsWith('{')) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

/** The stored cloud credential, or null for a plain API key. */
export function parseCloudCredential(apiKey: string | null | undefined): CloudCredential | null {
  const doc = apiKey ? parseObject(apiKey) : null;
  if (doc?.type === 'aws_access_key' && typeof doc.secret_access_key === 'string') {
    return doc as unknown as AwsCredential;
  }
  if (doc?.type === 'service_account' && typeof doc.private_key === 'string') {
    return doc as unknown as GoogleServiceAccount;
  }
  return null;
}

export function isCloudCredential(apiKey: string | null | undefined): boolean {
  return parseCloudCredential(apiKey) !== null;
}

export function isServiceAccountKey(apiKey: string | null | undefined): boolean {
  return parseCloudCredential(apiKey)?.type === 'service_account';
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function normalizeAws(doc: Record<string, unknown>): AwsCredential {
  const accessKeyId = text(doc.access_key_id);
  const secret = text(doc.secret_access_key);
  const sessionToken = text(doc.session_token).replace(/\s/g, '');
  const roleArn = text(doc.role_arn);
  if (!ACCESS_KEY_ID.test(accessKeyId)) {
    throw new BadRequestException('The AWS access key ID is not valid (for example AKIA...)');
  }
  if (secret.length < 16 || /\s/.test(secret)) {
    throw new BadRequestException('The AWS secret access key is not valid');
  }
  if (roleArn && !ROLE_ARN.test(roleArn)) {
    throw new BadRequestException(
      'The role must be an IAM role ARN (arn:aws:iam::123456789012:role/name)',
    );
  }
  return {
    type: 'aws_access_key',
    access_key_id: accessKeyId,
    secret_access_key: secret,
    ...(sessionToken ? { session_token: sessionToken } : {}),
    ...(roleArn ? { role_arn: roleArn } : {}),
  };
}

/**
 * Rebuilds the PEM from its base64 body, so a key whose line breaks or spaces
 * were lost on the way (a pasted single line) still loads.
 */
function normalizePem(value: string): string | null {
  const match = /-----BEGIN ?(RSA ?)?PRIVATE ?KEY-----([\s\S]+?)-----END/.exec(
    value.replace(/\\n/g, '\n'),
  );
  if (!match) return null;
  const label = match[1] ? 'RSA PRIVATE KEY' : 'PRIVATE KEY';
  const body = match[2]
    .replace(/\s/g, '')
    .match(/.{1,64}/g)
    ?.join('\n');
  const pem = `-----BEGIN ${label}-----\n${body}\n-----END ${label}-----\n`;
  try {
    return createPrivateKey(pem).asymmetricKeyType === 'rsa' ? pem : null;
  } catch {
    return null;
  }
}

function normalizeServiceAccount(doc: Record<string, unknown>): GoogleServiceAccount {
  const projectId = text(doc.project_id);
  const email = text(doc.client_email);
  const privateKey = normalizePem(text(doc.private_key));
  if (!PROJECT_ID.test(projectId) || !CLIENT_EMAIL.test(email) || !privateKey) {
    throw new BadRequestException(
      'The service account JSON needs a valid project_id, client_email and RSA private_key',
    );
  }
  // `token_uri` of the file is dropped on purpose: the assertion only ever
  // goes to Google's own token endpoint.
  return {
    type: 'service_account',
    project_id: projectId,
    client_email: email,
    ...(text(doc.private_key_id) ? { private_key_id: text(doc.private_key_id) } : {}),
    private_key: privateKey,
  };
}

/**
 * What goes to the encrypted slot for a submitted key: a plain key as sent, a
 * cloud credential validated and reduced to the fields Thinker uses. A JSON
 * document is refused where the provider takes none.
 */
export function normalizeSubmittedKey(provider: string, authType: string, apiKey: string): string {
  if (authType !== 'api_key') return apiKey;
  const id = PROVIDER_BY_ID_OR_ALIAS.get(provider.toLowerCase().trim())?.id;
  if (id !== 'bedrock' && id !== 'vertex') return apiKey;
  if (!apiKey.trimStart().startsWith('{')) return apiKey;
  const doc = parseObject(apiKey);
  if (!doc) throw new BadRequestException('The credential is not valid JSON');
  if (id === 'bedrock') return JSON.stringify(normalizeAws(doc));
  if (doc.type !== 'service_account') {
    throw new BadRequestException('Vertex AI takes a service account key file (JSON)');
  }
  return JSON.stringify(normalizeServiceAccount(doc));
}

/** The stored, displayable prefix of a key: never a part of a secret document. */
export function storedKeyPrefix(apiKey: string): string {
  const credential = parseCloudCredential(apiKey);
  if (credential?.type === 'aws_access_key') return credential.access_key_id.slice(0, 8);
  if (credential?.type === 'service_account') return credential.client_email.slice(0, 8);
  return apiKey.substring(0, 8);
}

/** Cache key of a credential: changes with any of its fields, reveals none. */
export function credentialFingerprint(credential: CloudCredential, scope = ''): string {
  return createHash('sha256')
    .update(`${scope}\0${JSON.stringify(credential)}`)
    .digest('hex');
}

const AUTH_HEADERS = new Set(['authorization', 'x-api-key', 'x-goog-api-key', 'api-key']);

/**
 * Wraps a provider's header builder so a cloud credential never becomes a
 * header value: the request leaves here without authentication and is signed
 * right before it is sent.
 */
export function cloudSafeHeaders<A extends unknown[]>(
  build: (apiKey: string, ...rest: A) => Record<string, string>,
): (apiKey: string, ...rest: A) => Record<string, string> {
  return (apiKey, ...rest) => {
    if (!isCloudCredential(apiKey)) return build(apiKey, ...rest);
    return Object.fromEntries(
      Object.entries(build('', ...rest)).filter(([name]) => !AUTH_HEADERS.has(name.toLowerCase())),
    );
  };
}
