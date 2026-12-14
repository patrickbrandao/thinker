import { compact, isRecord, text, UnsupportedRequest, type Json } from './protocol';

/** Builders of the chat completions body every chat protocol is translated to. */

export interface PendingCall {
  id: string;
  name: string;
}

/**
 * Pairs tool results with the calls before them. Some protocols let a client
 * leave the id out, and chat completions require one on both sides.
 */
export class ToolCallLedger {
  private readonly pending: PendingCall[] = [];
  private issued = 0;

  call(id: string, name: string): string {
    const used = id || `call_${this.issued}`;
    this.issued += 1;
    this.pending.push({ id: used, name });
    return used;
  }

  /** The id a result answers: its own, else the oldest open call of that name. */
  result(id: string, name: string): string {
    let at = id ? this.pending.findIndex((call) => call.id === id) : -1;
    if (at < 0 && name) at = this.pending.findIndex((call) => call.name === name);
    if (at < 0 && !id) at = 0;
    const found = this.pending.splice(at < 0 ? this.pending.length : at, 1)[0];
    return found?.id ?? (id || `call_orphan_${this.issued}`);
  }
}

export const textPart = (value: string): Json => ({ type: 'text', text: value });

const dataUrl = (mime: string, base64: string) => `data:${mime};base64,${base64}`;

export const imagePart = (url: string): Json => ({ type: 'image_url', image_url: { url } });

/** An inline file as the chat content part that carries it. */
export function mediaPart(mime: string, base64: string, filename = 'document.pdf'): Json {
  const type = mime.toLowerCase();
  if (type.startsWith('image/')) return imagePart(dataUrl(mime, base64));
  if (type === 'application/pdf') {
    return { type: 'file', file: { filename, file_data: dataUrl(mime, base64) } };
  }
  if (type.startsWith('text/') || type === 'application/json') {
    return textPart(Buffer.from(base64, 'base64').toString('utf8'));
  }
  if (type.startsWith('audio/')) {
    const format = type.slice(6).replace(/^x-/, '');
    return {
      type: 'input_audio',
      input_audio: { data: base64, format: format === 'mpeg' ? 'mp3' : format },
    };
  }
  throw new UnsupportedRequest(`Content of type ${mime || 'unknown'} is not supported here.`);
}

const IMAGE_MAGIC: readonly [string, string][] = [
  ['iVBOR', 'image/png'],
  ['R0lG', 'image/gif'],
  ['UklG', 'image/webp'],
];

/** Bare base64 (Ollama sends no mime type), typed by its first bytes. */
export function bareImagePart(base64: string): Json {
  if (base64.startsWith('data:')) return imagePart(base64);
  const mime = IMAGE_MAGIC.find(([magic]) => base64.startsWith(magic))?.[1] ?? 'image/jpeg';
  return imagePart(dataUrl(mime, base64));
}

/** Text alone stays a string: not every provider takes a list of parts. */
export function contentOf(parts: readonly Json[], separator = '\n'): string | Json[] {
  return parts.every((part) => part.type === 'text')
    ? parts.map((part) => text(part.text)).join(separator)
    : [...parts];
}

export function toolCall(id: string, name: string, args: unknown, signature?: string): Json {
  return compact({
    id,
    type: 'function',
    function: { name, arguments: typeof args === 'string' ? args : JSON.stringify(args ?? {}) },
    thought_signature: signature || undefined,
  });
}

export function functionTool(name: string, description: unknown, parameters: unknown): Json {
  return {
    type: 'function',
    function: compact({
      name,
      description: text(description) || undefined,
      parameters: isRecord(parameters) ? parameters : { type: 'object', properties: {} },
    }),
  };
}

export const jsonSchemaFormat = (schema: Json, name = 'response'): Json => ({
  type: 'json_schema',
  json_schema: { name, schema },
});

/** The chat body; a stream always asks for usage, which every protocol here reports. */
export function chatBody(model: string, messages: Json[], stream: boolean, params: Json): Json {
  return compact({
    model,
    messages,
    ...params,
    stream: stream || undefined,
    stream_options: stream ? { include_usage: true } : undefined,
  });
}
