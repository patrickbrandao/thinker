const INLINE_MEDIA_DATA_URL_RE =
  /^data:(image\/[a-z0-9.+-]+|application\/pdf|audio\/[a-z0-9.+-]+)(?:;[^,]*)?;base64,/i;

const REDACTED_MIME_RE = /^(?:image\/|audio\/|application\/pdf$)/i;

export function redactInlineImageDataUrls<T>(value: T): T {
  return redactValue(value).value as T;
}

interface RedactResult {
  value: unknown;
  changed: boolean;
}

function redactValue(value: unknown): RedactResult {
  if (typeof value === 'string') return redactString(value);
  if (Array.isArray(value)) return redactArray(value);
  if (!isPlainRecord(value)) return { value, changed: false };

  const inlineData = inlineMediaDataMarker(value);
  const out: Record<string, unknown> = {};
  let changed = false;
  for (const [key, nested] of Object.entries(value)) {
    // Provider-native media blocks keep the bytes in `data`; the sibling
    // fields are still walked so nothing nested beside them survives.
    if (inlineData !== null && key === 'data') {
      out[key] = inlineData;
      changed = true;
      continue;
    }
    if (key === 'b64_json' && typeof nested === 'string' && nested.length > 0) {
      out[key] = describeInlineMedia('image', 'b64_json', nested);
      changed = true;
      continue;
    }
    if (key === 'file_data' && typeof nested === 'string' && nested.length > 0) {
      const dataUrl = redactString(nested);
      out[key] = dataUrl.changed ? dataUrl.value : describeInlineMedia('file', 'file_data', nested);
      changed = true;
      continue;
    }
    if (key === 'input_audio' && isPlainRecord(nested)) {
      const audioResult = redactInputAudio(nested);
      out[key] = audioResult.value;
      changed ||= audioResult.changed;
      continue;
    }
    const result = redactValue(nested);
    out[key] = result.value;
    changed ||= result.changed;
  }
  return changed ? { value: out, changed } : { value, changed: false };
}

function redactInputAudio(value: Record<string, unknown>): RedactResult {
  const data = value['data'];
  if (typeof data !== 'string' || data.length === 0) {
    return redactValue(value);
  }
  const format =
    typeof value['format'] === 'string' && value['format'].trim()
      ? `audio/${value['format'].trim().toLowerCase()}`
      : 'audio/unknown';
  const out: Record<string, unknown> = {};
  for (const [key, nested] of Object.entries(value)) {
    if (key === 'data') {
      out[key] = describeInlineMedia('audio', format, data);
    } else {
      out[key] = redactValue(nested).value;
    }
  }
  return { value: out, changed: true };
}

function redactArray(values: unknown[]): RedactResult {
  let changed = false;
  const out = values.map((item) => {
    const result = redactValue(item);
    changed ||= result.changed;
    return result.value;
  });
  return changed ? { value: out, changed } : { value: values, changed: false };
}

function redactString(value: string): RedactResult {
  const match = INLINE_MEDIA_DATA_URL_RE.exec(value);
  if (!match) return { value, changed: false };
  const mimeType = match[1];
  return {
    value: describeInlineMedia(mediaKindForMime(mimeType), mimeType, value.slice(match[0].length)),
    changed: true,
  };
}

// Provider-native media blocks carry the bytes in a `data` field next to the
// mime type instead of inside a data URL: Anthropic `source: { type: 'base64',
// media_type, data }` (images and PDFs) and Google `inline_data: { mime_type,
// data }` (also camel-cased as `inlineData` / `mimeType`). Match on the shape,
// not the parent key, so both wire formats and their casing variants are covered.
const INLINE_MIME_KEYS = ['media_type', 'mime_type', 'mimeType'] as const;

function inlineMediaDataMarker(value: Record<string, unknown>): string | null {
  const data = value['data'];
  if (typeof data !== 'string' || data.length === 0) return null;
  const mimeKey = INLINE_MIME_KEYS.find((key) => typeof value[key] === 'string');
  if (!mimeKey) return null;
  const mimeType = value[mimeKey] as string;
  if (!REDACTED_MIME_RE.test(mimeType)) return null;
  return describeInlineMedia(mediaKindForMime(mimeType), mimeType, data);
}

function mediaKindForMime(mimeType: string): 'image' | 'audio' | 'document' {
  const lower = mimeType.toLowerCase();
  if (lower.startsWith('image/')) return 'image';
  if (lower.startsWith('audio/')) return 'audio';
  return 'document';
}

function describeInlineMedia(
  kind: 'image' | 'audio' | 'document' | 'file',
  mimeType: string,
  base64: string,
): string {
  const decodedBytes = estimateDecodedBase64Bytes(base64);
  return `[inline ${kind}: ${mimeType.toLowerCase()}, ${decodedBytes} bytes, ${base64.length} base64 chars]`;
}

function estimateDecodedBase64Bytes(data: string): number {
  const padding = data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((data.length * 3) / 4) - padding);
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === 'object' && value !== null && Object.getPrototypeOf(value) === Object.prototype
  );
}
