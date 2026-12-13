/**
 * Files, audio and generated images as the Chat Completions pivot carries
 * them, so each adapter reads one shape:
 *
 * - file:  `{type: 'file', file: {filename?, file_data?, file_id?}}`, where
 *   `file_data` is a data URL (or, for hosts that fetch it, an http URL);
 * - audio: `{type: 'input_audio', input_audio: {data, format}}`;
 * - images a model generated: `message.images[]` / `delta.images[]` with
 *   `{type: 'image_url', image_url: {url}}`, as OpenRouter returns them.
 */

type JsonRecord = Record<string, unknown>;

export interface InlineData {
  mimeType: string;
  data: string;
}

export interface FilePart {
  filename?: string;
  inline?: InlineData;
  url?: string;
  fileId?: string;
}

function isRecord(value: unknown): value is JsonRecord {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

/** Splits a base64 data URL without running a regex over its payload. */
export function parseDataUrl(url: string): InlineData | null {
  if (!/^data:/i.test(url)) return null;
  const comma = url.indexOf(',');
  if (comma < 0) return null;
  const header = url.slice(5, comma);
  if (!/;base64$/i.test(header)) return null;
  return { mimeType: header.split(';')[0] ?? '', data: url.slice(comma + 1) };
}

export function toDataUrl(inline: InlineData): string {
  return `data:${inline.mimeType};base64,${inline.data}`;
}

/** What a Chat `file` part holds. Bare base64 is taken as a PDF. */
export function readFilePart(part: JsonRecord): FilePart | null {
  if (part.type !== 'file' || !isRecord(part.file)) return null;
  const file = part.file;
  const out: FilePart = {};
  if (typeof file.filename === 'string' && file.filename) out.filename = file.filename;
  if (typeof file.file_data === 'string' && file.file_data) {
    const inline = parseDataUrl(file.file_data);
    if (inline) out.inline = { ...inline, mimeType: inline.mimeType || 'application/pdf' };
    else if (/^https?:\/\//i.test(file.file_data)) out.url = file.file_data;
    else if (!/^data:/i.test(file.file_data)) {
      out.inline = { mimeType: 'application/pdf', data: file.file_data };
    }
  } else if (typeof file.file_id === 'string' && file.file_id) {
    out.fileId = file.file_id;
  }
  return out.inline || out.url || out.fileId ? out : null;
}

/** Text left in place of a file the target protocol cannot carry. */
export function omittedFileNote(file: FilePart | null): string {
  const name = file?.filename ? ` "${file.filename}"` : '';
  return `[A file attachment${name} was omitted: this route cannot carry it.]`;
}

/** A Responses `input_file` part as a Chat `file` part; null when it names no file. */
export function inputFileToChatPart(part: JsonRecord): JsonRecord | null {
  const data = [part.file_data, part.file_url].find((v) => typeof v === 'string' && v);
  const id = typeof part.file_id === 'string' && part.file_id ? part.file_id : undefined;
  if (!data && !id) return null;
  return {
    type: 'file',
    file: {
      ...(data ? { file_data: data } : { file_id: id }),
      ...(typeof part.filename === 'string' ? { filename: part.filename } : {}),
    },
  };
}

/** A Chat `file` part as a Responses `input_file` part. */
export function fileToInputFile(part: JsonRecord): JsonRecord | null {
  const file = readFilePart(part);
  if (!file) return null;
  if (file.fileId) return { type: 'input_file', file_id: file.fileId };
  if (file.url) return { type: 'input_file', file_url: file.url };
  return {
    type: 'input_file',
    // The Responses API wants a name next to inline data.
    filename: file.filename ?? 'document.pdf',
    file_data: toDataUrl(file.inline!),
  };
}

const AUDIO_MIME_BY_FORMAT: Record<string, string> = {
  wav: 'audio/wav',
  mp3: 'audio/mp3',
  aiff: 'audio/aiff',
  aac: 'audio/aac',
  ogg: 'audio/ogg',
  flac: 'audio/flac',
  m4a: 'audio/mp4',
  pcm16: 'audio/pcm',
  pcm24: 'audio/pcm',
};

const AUDIO_FORMAT_BY_SUBTYPE: Record<string, string> = {
  mpeg: 'mp3',
  mpga: 'mp3',
  'x-wav': 'wav',
  wave: 'wav',
  mp4: 'm4a',
  'x-m4a': 'm4a',
  'x-aiff': 'aiff',
  'x-flac': 'flac',
};

/**
 * The audio of an `input_audio` part. Chat and OpenRouter nest
 * `{data, format}`; the OpenAI Responses API takes a data URL in `audio_url`.
 */
export function readAudioPart(part: JsonRecord): (InlineData & { format: string }) | null {
  if (part.type !== 'input_audio') return null;
  const nested = isRecord(part.input_audio) ? part.input_audio : part;
  const source = [nested.data, nested.audio_url].find((v) => typeof v === 'string' && v);
  if (typeof source !== 'string') return null;
  const inline = parseDataUrl(source);
  if (!inline && /^(data:|https?:\/\/)/i.test(source)) return null;
  const declared = typeof nested.format === 'string' ? nested.format.toLowerCase() : '';
  const subtype = inline?.mimeType.toLowerCase().split('/')[1] ?? '';
  const format = declared || AUDIO_FORMAT_BY_SUBTYPE[subtype] || subtype || 'wav';
  return {
    data: inline?.data ?? source,
    format,
    mimeType: AUDIO_MIME_BY_FORMAT[format] ?? `audio/${format}`,
  };
}

/** Whether any message or input item carries audio. */
export function hasAudioInput(body: JsonRecord): boolean {
  return [body.messages, body.input].some(
    (items) =>
      Array.isArray(items) &&
      items.some(
        (item) =>
          isRecord(item) &&
          (item.type === 'input_audio' ||
            (Array.isArray(item.content) &&
              item.content.some((part) => isRecord(part) && part.type === 'input_audio'))),
      ),
  );
}

/** Whether the request asks for images in the answer (`modalities: ["text","image"]`). */
export function wantsImageOutput(body: JsonRecord): boolean {
  return Array.isArray(body.modalities) && body.modalities.includes('image');
}

export function chatImagePart(url: string): JsonRecord {
  return { type: 'image_url', image_url: { url } };
}

/** URLs of the images a chat message or stream delta carries. */
export function generatedImageUrls(record: JsonRecord): string[] {
  if (!Array.isArray(record.images)) return [];
  return record.images.flatMap((image) => {
    if (!isRecord(image)) return [];
    const url = isRecord(image.image_url) ? image.image_url.url : image.image_url;
    return typeof url === 'string' && url ? [url] : [];
  });
}

export const GENERATED_IMAGE_PLACEHOLDER = '[image attached below]';
const GENERATED_IMAGES_INTRO = 'Images from your previous reply:';

function isAssistantWithImages(message: unknown): message is JsonRecord {
  return isRecord(message) && message.role === 'assistant' && Array.isArray(message.images);
}

/**
 * Images an earlier turn generated go to the next user message. No protocol
 * but OpenRouter's takes `images` on an assistant message: Anthropic refuses
 * them there, and the Gemini image models ignore a model-turn image that lost
 * its thought signature. Returns the same body when there is nothing to move.
 */
export function hoistGeneratedImages(body: JsonRecord): JsonRecord {
  if (!Array.isArray(body.messages) || !body.messages.some(isAssistantWithImages)) return body;
  const messages: unknown[] = [];
  let pending: JsonRecord[] = [];
  const intro = () => [{ type: 'text', text: GENERATED_IMAGES_INTRO }, ...pending];
  const flush = () => {
    if (pending.length > 0) messages.push({ role: 'user', content: intro() });
    pending = [];
  };
  for (const message of body.messages) {
    const role = isRecord(message) ? message.role : undefined;
    if (pending.length > 0 && role === 'user') {
      const content = (message as JsonRecord).content;
      const parts = Array.isArray(content) ? content : [{ type: 'text', text: content ?? '' }];
      messages.push({ ...(message as JsonRecord), content: [...intro(), ...parts] });
      pending = [];
      continue;
    }
    // Tool results stay next to their calls.
    if (role !== 'tool') flush();
    if (!isAssistantWithImages(message)) {
      messages.push(message);
      continue;
    }
    const rest: JsonRecord = { ...message };
    delete rest.images;
    pending = generatedImageUrls(message).map(chatImagePart);
    const hasContent = Array.isArray(rest.content) ? rest.content.length > 0 : !!rest.content;
    const hasCalls = Array.isArray(rest.tool_calls) && rest.tool_calls.length > 0;
    messages.push(
      hasContent || hasCalls ? rest : { ...rest, content: GENERATED_IMAGE_PLACEHOLDER },
    );
  }
  flush();
  return { ...body, messages };
}
