import { scrubSecrets } from '../../common/utils/secret-scrub';
import { redactInlineImageDataUrls } from './inline-image-redaction';
import { stripGatewayMarker } from './proxy-transport';
import type { RecordingResponseBody, StoredAttemptRecording } from './attempt-recording.types';

const SENSITIVE_FIELD_NAMES = new Set([
  'x-api-key',
  'x-goog-api-key',
  'xi-api-key',
  'authorization',
  'api-key',
  'refresh_token',
  'client_secret',
  'access_token',
  'device_code',
]);

/**
 * Recursively scrubs provider credentials and auth tokens out of a recorded
 * JSON response value without mutating the caller's object.
 */
function scrubJsonValue(value: unknown, seen = new WeakSet<object>()): unknown {
  if (typeof value === 'string') return scrubSecrets(value);
  if (value === null || typeof value !== 'object') return value;
  if (seen.has(value)) return value;
  seen.add(value);
  if (Array.isArray(value)) {
    return value.map((item) => scrubJsonValue(item, seen));
  }
  const out: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (typeof entry === 'string' && SENSITIVE_FIELD_NAMES.has(key.toLowerCase())) {
      out[key] = '[REDACTED]';
    } else {
      out[key] = scrubJsonValue(entry, seen);
    }
  }
  return out;
}

export interface AttemptRecordingCapture {
  appendRaw(text: string): void;
  setJson(body: unknown): void;
  setRaw(text: string): void;
  buildResponseBody(): RecordingResponseBody | null;
  buildRecording(): StoredAttemptRecording;
}

export function recordingResponseFromText(rawBody: string): RecordingResponseBody {
  const raw = scrubSecrets(stripGatewayMarker(rawBody));
  try {
    return { type: 'json', body: scrubJsonValue(JSON.parse(raw) as unknown) };
  } catch {
    return { type: 'json', body: raw };
  }
}

/**
 * Build one Provider Attempt recording. The stored request body is the
 * provider-facing body with inline base64 images replaced by a short marker:
 * the recording is a debugging artifact, and a single screenshot pasted by an
 * agent would otherwise be persisted in full for every attempt. The body sent
 * to the provider is untouched — only this stored copy is redacted, and
 * {@link redactInlineImageDataUrls} returns a copy so the caller's object is
 * never mutated.
 */
export function createAttemptRecordingCapture(
  requestBody: Record<string, unknown>,
  wireFormat: string,
): AttemptRecordingCapture {
  let rawSse = '';
  let jsonBody: unknown;

  const buildResponseBody = (): RecordingResponseBody | null => {
    if (jsonBody !== undefined) return { type: 'json', body: scrubJsonValue(jsonBody) };
    if (rawSse) return { type: 'stream', raw_sse: scrubSecrets(rawSse) };
    return null;
  };

  return {
    appendRaw(text: string): void {
      rawSse += text;
    },
    setJson(body: unknown): void {
      jsonBody = body;
      rawSse = '';
    },
    setRaw(text: string): void {
      jsonBody = undefined;
      rawSse = text;
    },
    buildResponseBody,
    buildRecording(): StoredAttemptRecording {
      return {
        version: 1,
        wire_format: wireFormat,
        request_body: redactInlineImageDataUrls(requestBody),
        response_body: buildResponseBody(),
      };
    },
  };
}
