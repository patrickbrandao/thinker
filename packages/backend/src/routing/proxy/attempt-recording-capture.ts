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

export const DEFAULT_RECORDING_MAX_BYTES = 2 * 1024 * 1024;
const MIN_RECORDING_MAX_BYTES = 1024;

/**
 * Resolves the per-recording response byte cap from `THINKER_RECORDING_MAX_BYTES`.
 * Defaults to 2 MiB; invalid or non-positive values fall back to the default.
 */
export function resolveRecordingMaxBytes(env: NodeJS.ProcessEnv = process.env): number {
  const raw = env['THINKER_RECORDING_MAX_BYTES']?.trim();
  if (!raw || !/^\d+$/.test(raw)) return DEFAULT_RECORDING_MAX_BYTES;
  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) return DEFAULT_RECORDING_MAX_BYTES;
  return Math.max(MIN_RECORDING_MAX_BYTES, parsed);
}

function truncateUtf8(text: string, maxBytes: number): string {
  if (maxBytes <= 0) return '';
  if (Buffer.byteLength(text, 'utf8') <= maxBytes) return text;
  const buf = Buffer.from(text, 'utf8');
  let end = maxBytes;
  // Walk back past UTF-8 continuation bytes (10xxxxxx) so we never split a multi-byte char.
  while (end > 0 && (buf[end] & 0xc0) === 0x80) {
    end -= 1;
  }
  return buf.subarray(0, end).toString('utf8');
}

function capJsonBody(body: unknown, maxBytes: number): unknown {
  const sanitized = redactInlineImageDataUrls(scrubJsonValue(body));
  if (typeof sanitized === 'string') {
    const byteLen = Buffer.byteLength(sanitized, 'utf8');
    if (byteLen <= maxBytes) return sanitized;
    const kept = truncateUtf8(sanitized, maxBytes);
    const omitted = byteLen - Buffer.byteLength(kept, 'utf8');
    return `${kept}\n\n[recording truncated after ${maxBytes} bytes (${omitted} bytes omitted)]`;
  }
  let serialized: string;
  try {
    serialized = JSON.stringify(sanitized);
  } catch {
    return sanitized;
  }
  if (!serialized) return sanitized;
  const byteLen = Buffer.byteLength(serialized, 'utf8');
  if (byteLen <= maxBytes) return sanitized;
  return {
    _truncated: true,
    max_bytes: maxBytes,
    original_bytes: byteLen,
    preview: truncateUtf8(serialized, Math.max(256, maxBytes - 128)),
  };
}

export interface AttemptRecordingCapture {
  appendRaw(text: string): void;
  setJson(body: unknown): void;
  setRaw(text: string): void;
  buildResponseBody(): RecordingResponseBody | null;
  buildRecording(): StoredAttemptRecording;
}

export function recordingResponseFromText(
  rawBody: string,
  maxBytes = resolveRecordingMaxBytes(),
): RecordingResponseBody {
  const raw = scrubSecrets(stripGatewayMarker(rawBody));
  try {
    return { type: 'json', body: capJsonBody(JSON.parse(raw) as unknown, maxBytes) };
  } catch {
    return { type: 'json', body: capJsonBody(raw, maxBytes) };
  }
}

/**
 * Build one Provider Attempt recording. The stored request and response bodies
 * have inline base64 media (images, PDFs, audio, file_data, b64_json) replaced
 * by short markers and response payloads capped at `THINKER_RECORDING_MAX_BYTES`
 * (default 2 MiB): the recording is a debugging artifact, and large inline
 * payloads or runaway streams would otherwise bloat storage. The bodies sent
 * to/from the provider are untouched — only this stored copy is redacted.
 */
export function createAttemptRecordingCapture(
  requestBody: Record<string, unknown>,
  wireFormat: string,
  maxBytes = resolveRecordingMaxBytes(),
): AttemptRecordingCapture {
  const limit = Math.max(MIN_RECORDING_MAX_BYTES, maxBytes);
  let rawSse = '';
  let rawSseBytes = 0;
  let omittedSseBytes = 0;
  let jsonBody: unknown;

  const appendCappedRaw = (text: string): void => {
    if (!text) return;
    const chunkBytes = Buffer.byteLength(text, 'utf8');
    if (rawSseBytes >= limit) {
      omittedSseBytes += chunkBytes;
      return;
    }
    const remaining = limit - rawSseBytes;
    if (chunkBytes <= remaining) {
      rawSse += text;
      rawSseBytes += chunkBytes;
      return;
    }
    const slice = truncateUtf8(text, remaining);
    const sliceBytes = Buffer.byteLength(slice, 'utf8');
    rawSse += slice;
    rawSseBytes += sliceBytes;
    omittedSseBytes += chunkBytes - sliceBytes;
  };

  const buildResponseBody = (): RecordingResponseBody | null => {
    if (jsonBody !== undefined) return { type: 'json', body: capJsonBody(jsonBody, limit) };
    if (rawSse || omittedSseBytes > 0) {
      const scrubbed = scrubSecrets(rawSse);
      const finalSse =
        omittedSseBytes > 0
          ? `${scrubbed}\n\n[recording truncated after ${limit} bytes (${omittedSseBytes} bytes omitted)]`
          : scrubbed;
      return { type: 'stream', raw_sse: finalSse };
    }
    return null;
  };

  return {
    appendRaw(text: string): void {
      appendCappedRaw(text);
    },
    setJson(body: unknown): void {
      jsonBody = body;
      rawSse = '';
      rawSseBytes = 0;
      omittedSseBytes = 0;
    },
    setRaw(text: string): void {
      jsonBody = undefined;
      rawSse = '';
      rawSseBytes = 0;
      omittedSseBytes = 0;
      appendCappedRaw(text);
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
