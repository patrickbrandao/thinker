import { createHash, createHmac } from 'crypto';

/** Keys a request is signed with: long-lived, or temporary (with a session token). */
export interface AwsSigningKeys {
  accessKeyId: string;
  secretAccessKey: string;
  sessionToken?: string;
}

export interface AwsSignInput {
  method: string;
  url: string;
  /** Headers covered by the signature besides `host` and the `x-amz-*` ones added here. */
  headers?: Record<string, string>;
  body?: string | Buffer;
  region: string;
  service: string;
  keys: AwsSigningKeys;
  now?: Date;
}

const ALGORITHM = 'AWS4-HMAC-SHA256';

function sha256(data: string | Buffer): string {
  return createHash('sha256').update(data).digest('hex');
}

function hmac(key: string | Buffer, data: string): Buffer {
  return createHmac('sha256', key).update(data).digest();
}

/** RFC 3986 encoding: `encodeURIComponent` plus the characters it leaves alone. */
function awsEncode(value: string): string {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

/**
 * Every service but S3 signs the path as sent, encoded once more. An empty
 * segment (`//`) is collapsed the way the verifier normalizes it.
 */
function canonicalPath(pathname: string): string {
  const path = pathname.replace(/\/{2,}/g, '/') || '/';
  return path.split('/').map(awsEncode).join('/');
}

function canonicalQuery(params: URLSearchParams): string {
  return [...params]
    .map(([k, v]) => [awsEncode(k), awsEncode(v)] as const)
    .sort(([ak, av], [bk, bv]) => (ak === bk ? (av < bv ? -1 : av > bv ? 1 : 0) : ak < bk ? -1 : 1))
    .map(([k, v]) => `${k}=${v}`)
    .join('&');
}

/**
 * AWS Signature Version 4 of a request with a buffered body. Returns the
 * headers to add (`Authorization`, `X-Amz-Date`, `X-Amz-Security-Token`);
 * `Host` is signed but left to the HTTP client, which derives it from the URL.
 */
export function signAwsRequest(input: AwsSignInput): Record<string, string> {
  const url = new URL(input.url);
  const { accessKeyId, secretAccessKey, sessionToken } = input.keys;
  const amzDate = (input.now ?? new Date()).toISOString().replace(/[-:]|\.\d{3}/g, '');
  const day = amzDate.slice(0, 8);

  const added: Record<string, string> = {
    'X-Amz-Date': amzDate,
    ...(sessionToken ? { 'X-Amz-Security-Token': sessionToken } : {}),
  };
  const signed = Object.entries({ ...input.headers, ...added, host: url.host })
    .map(([name, value]) => [name.toLowerCase(), value.trim().replace(/\s+/g, ' ')] as const)
    .sort(([a], [b]) => (a < b ? -1 : 1));
  const signedNames = signed.map(([name]) => name).join(';');

  const canonicalRequest = [
    input.method.toUpperCase(),
    canonicalPath(url.pathname),
    canonicalQuery(url.searchParams),
    ...signed.map(([name, value]) => `${name}:${value}`),
    '',
    signedNames,
    sha256(input.body ?? ''),
  ].join('\n');

  const scope = `${day}/${input.region}/${input.service}/aws4_request`;
  const stringToSign = [ALGORITHM, amzDate, scope, sha256(canonicalRequest)].join('\n');
  const signingKey = hmac(
    hmac(hmac(hmac(`AWS4${secretAccessKey}`, day), input.region), input.service),
    'aws4_request',
  );
  const signature = createHmac('sha256', signingKey).update(stringToSign).digest('hex');

  return {
    ...added,
    Authorization: `${ALGORITHM} Credential=${accessKeyId}/${scope}, SignedHeaders=${signedNames}, Signature=${signature}`,
  };
}
