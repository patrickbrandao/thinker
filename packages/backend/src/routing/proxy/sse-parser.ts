import { createParser, type EventSourceMessage, type ParseError } from 'eventsource-parser';

export const DEFAULT_MAX_SSE_BUFFER_SIZE = 1_048_576;
/** Bound for a stream whose single event may hold a generated image in base64. */
export const LARGE_SSE_EVENT_SIZE = 64 * 1_048_576;
export const SSE_BUFFER_OVERFLOW_MESSAGE =
  'SSE buffer overflow: provider sent data without event boundaries';

export interface SseFrame {
  event?: string;
  id?: string;
  data: string;
}

export interface SsePayloadParser {
  feed(chunk: string): string[];
  flush(): string[];
}

export interface SseFrameParser {
  feed(chunk: string): SseFrame[];
  flush(): SseFrame[];
}

export interface SsePayloadParserOptions {
  maxBufferSize?: number;
  onComment?: (comment: string) => void;
  onEvent?: (event: EventSourceMessage) => void;
}

function toFrame(event: EventSourceMessage): SseFrame | null {
  if (!event.data || event.data === '[DONE]') return null;
  return {
    ...(event.event ? { event: event.event } : {}),
    ...(event.id ? { id: event.id } : {}),
    data: event.data,
  };
}

function toTransformerPayload(event: EventSourceMessage): string | null {
  const frame = toFrame(event);
  if (!frame) return null;

  const lines: string[] = [];
  if (frame.event) lines.push(`event: ${frame.event}`);
  if (frame.id) lines.push(`id: ${frame.id}`);
  lines.push(frame.data);
  return lines.join('\n');
}

function createFrameCollector(
  frames: SseFrame[],
  onFatalError: (error: ParseError) => void,
  options: SsePayloadParserOptions,
) {
  return createParser({
    maxBufferSize: options.maxBufferSize,
    onEvent(event) {
      options.onEvent?.(event);
      const frame = toFrame(event);
      if (frame) frames.push(frame);
    },
    onComment: options.onComment,
    onError(error) {
      if (error.type === 'max-buffer-size-exceeded') onFatalError(error);
    },
  });
}

/**
 * Streaming SSE parser returning structured `{ event, id, data }` frames.
 * Handles LF, CRLF, CR, optional space after colons, `id:` fields, multiline
 * `data:` lines, and `[DONE]` markers via `eventsource-parser`.
 */
export function createSseFrameParser(options: SsePayloadParserOptions = {}): SseFrameParser {
  const maxBufferSize = options.maxBufferSize ?? DEFAULT_MAX_SSE_BUFFER_SIZE;
  const frames: SseFrame[] = [];
  let fatalError: ParseError | null = null;
  const parser = createFrameCollector(
    frames,
    (error) => {
      fatalError = error;
    },
    { ...options, maxBufferSize },
  );

  const drain = (): SseFrame[] => {
    if (fatalError) throw new Error(SSE_BUFFER_OVERFLOW_MESSAGE);
    const drained = frames.slice();
    frames.length = 0;
    return drained;
  };

  return {
    feed(chunk: string): SseFrame[] {
      if (!chunk) return [];
      parser.feed(chunk);
      return drain();
    },
    flush(): SseFrame[] {
      parser.feed('\n\n');
      return drain();
    },
  };
}

/** Parses a complete buffered SSE response into structured frames. */
export function parseSseFrames(sseText: string, options: SsePayloadParserOptions = {}): SseFrame[] {
  if (!sseText) return [];
  const parser = createSseFrameParser({ maxBufferSize: LARGE_SSE_EVENT_SIZE, ...options });
  return [...parser.feed(sseText), ...parser.flush()];
}

/**
 * Parses a single transformer payload (either already flattened by
 * `createSsePayloadParser` or raw SSE event text with `data:` prefixes) into
 * a structured `{ event, id, data }` frame, cleanly stripping `event:`/`id:`
 * metadata and handling CRLF and multiline `data:` values.
 */
export function parseTransformerPayload(chunk: string): SseFrame | null {
  if (!chunk || !chunk.trim()) return null;
  const normalized = chunk.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const lines = normalized.split('\n');
  let event: string | undefined;
  let id: string | undefined;
  const dataLines: string[] = [];
  let hasDataPrefix = false;
  let inBody = false;

  for (const line of lines) {
    if (!inBody && line.startsWith(':')) continue;
    if (!inBody && line.startsWith('event:')) {
      const value = line.slice(6).trim();
      if (value) event = value;
      continue;
    }
    if (!inBody && line.startsWith('id:')) {
      const value = line.slice(3).trim();
      if (value) id = value;
      continue;
    }
    if (!inBody && line.startsWith('retry:')) continue;
    if (!inBody && line === '') continue;

    if (line.startsWith('data:')) {
      hasDataPrefix = true;
      inBody = true;
      dataLines.push(line.slice(5).replace(/^ /, ''));
    } else if (!hasDataPrefix) {
      inBody = true;
      dataLines.push(line);
    }
  }

  // Trim trailing empty lines introduced by SSE event termination `\n\n`.
  while (dataLines.length > 0 && dataLines[dataLines.length - 1] === '') {
    dataLines.pop();
  }
  const data = dataLines.join('\n').trim();
  if (!data || data === '[DONE]') return null;
  return {
    ...(event ? { event } : {}),
    ...(id ? { id } : {}),
    data,
  };
}

/**
 * Extracts JSON/text data payloads from either one transformer payload or one
 * or more raw SSE frames (including frames with `id:`, CRLF, and multiline
 * `data:`).
 */
export function extractSseDataPayloads(chunk: string): string[] {
  if (!chunk || !chunk.trim()) return [];
  const normalized = chunk.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  if (normalized.includes('\n\n') && /(?:^|\n)(?:data|event|id):/.test(normalized)) {
    return parseSseFrames(normalized).map((f) => f.data);
  }
  const frame = parseTransformerPayload(normalized);
  return frame ? [frame.data] : [];
}

export function createSsePayloadParser(options: SsePayloadParserOptions = {}): SsePayloadParser {
  const frameParser = createSseFrameParser(options);
  const format = (frames: SseFrame[]): string[] =>
    frames
      .map((frame) =>
        toTransformerPayload({
          data: frame.data,
          event: frame.event,
          id: frame.id,
        }),
      )
      .filter((payload): payload is string => payload !== null);

  return {
    feed(chunk: string): string[] {
      return format(frameParser.feed(chunk));
    },
    flush(): string[] {
      return format(frameParser.flush());
    },
  };
}

export function formatSseComment(comment: string): string {
  return comment ? `: ${comment}\n\n` : ':\n\n';
}
