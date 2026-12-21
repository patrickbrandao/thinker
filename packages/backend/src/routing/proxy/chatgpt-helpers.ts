/**
 * Shared helpers for the ChatGPT Responses API adapter.
 */

import { randomUUID } from 'crypto';

import { fileToInputFile, omittedFileNote, readAudioPart, toDataUrl } from './media-parts';
import { OpenAIMessage } from './proxy-types';

export const DEFAULT_INSTRUCTIONS = 'You are a helpful assistant.';

export function convertAssistantToolCalls(toolCalls: unknown[]): Record<string, unknown>[] {
  return toolCalls.flatMap((toolCall): Record<string, unknown>[] => {
    if (isObjectRecord(toolCall) && isObjectRecord(toolCall.custom)) {
      return [
        {
          type: 'custom_tool_call',
          call_id: typeof toolCall.id === 'string' ? toolCall.id : randomUUID(),
          name: toolCall.custom.name,
          input: typeof toolCall.custom.input === 'string' ? toolCall.custom.input : '',
        },
      ];
    }
    if (!isObjectRecord(toolCall) || !isObjectRecord(toolCall.function)) return [];
    return [
      {
        type: 'function_call',
        call_id: typeof toolCall.id === 'string' ? toolCall.id : randomUUID(),
        name: typeof toolCall.function.name === 'string' ? toolCall.function.name : 'unknown',
        arguments:
          typeof toolCall.function.arguments === 'string' ? toolCall.function.arguments : '{}',
      },
    ];
  });
}

export function convertTools(tools: Record<string, unknown>[]): Record<string, unknown>[] {
  return tools.map((tool) => {
    if (tool.type === 'function' && isObjectRecord(tool.function)) {
      return {
        type: 'function',
        name: tool.function.name,
        ...(tool.function.description !== undefined && { description: tool.function.description }),
        ...(tool.function.parameters !== undefined && { parameters: tool.function.parameters }),
        // Chat Completions tools are non-strict by default, Responses ones strict.
        strict: tool.function.strict ?? false,
      };
    }
    if (tool.type === 'custom' && isObjectRecord(tool.custom)) {
      const { name, description, format } = tool.custom;
      return {
        type: 'custom',
        name,
        ...(description !== undefined && { description }),
        // Chat nests the grammar; Responses keeps it flat.
        ...(isObjectRecord(format) && {
          format: isObjectRecord(format.grammar) ? { type: 'grammar', ...format.grammar } : format,
        }),
      };
    }
    return tool;
  });
}

export function convertContent(content: unknown, role: string): unknown {
  const partType = role === 'assistant' ? 'output_text' : 'input_text';

  if (content === null || content === undefined) {
    return [{ type: partType, text: '' }];
  }

  if (typeof content === 'string') {
    return [{ type: partType, text: content }];
  }

  if (!Array.isArray(content)) return content;

  return content.map((part) => {
    if (!isObjectRecord(part)) return part;
    if (part.type === 'text') return { ...part, type: partType };
    if (part.type === 'image_url' && role !== 'assistant') {
      const imageUrl = extractImageUrl(part.image_url);
      if (imageUrl) {
        return { type: 'input_image', image_url: imageUrl, ...extractImageDetail(part) };
      }
    }
    if (part.type === 'file') {
      return fileToInputFile(part) ?? { type: partType, text: omittedFileNote(null) };
    }
    if (part.type === 'input_audio') {
      // The Responses API takes a data URL, not Chat's `{data, format}`.
      const audio = readAudioPart(part);
      if (audio) return { type: 'input_audio', audio_url: toDataUrl(audio) };
    }
    return part;
  });
}

function extractImageUrl(imageUrl: unknown): string | null {
  if (typeof imageUrl === 'string') return imageUrl;
  if (!isObjectRecord(imageUrl) || typeof imageUrl.url !== 'string') return null;
  return imageUrl.url;
}

function extractImageDetail(part: Record<string, unknown>): { detail?: string } {
  const nested = isObjectRecord(part.image_url) ? part.image_url.detail : undefined;
  const detail = typeof part.detail === 'string' ? part.detail : nested;
  return typeof detail === 'string' ? { detail } : {};
}

export function extractInstructions(messages: OpenAIMessage[]): string {
  const instructions = messages
    .filter((message) => message.role === 'system' || message.role === 'developer')
    .map((message) => extractTextContent(message.content))
    .filter((content): content is string => Boolean(content))
    .map((content) => content.trim())
    .filter(Boolean)
    .join('\n\n');

  return instructions || DEFAULT_INSTRUCTIONS;
}

export function extractTextContent(content: unknown): string | null {
  if (typeof content === 'string') return content || null;
  if (!Array.isArray(content)) return null;

  const text = content
    .filter(isObjectRecord)
    .map((part) => {
      if (!isTextPart(part.type) || typeof part.text !== 'string') return '';
      return part.text;
    })
    .join('');

  return text || null;
}

/**
 * Convert a Chat Completions tool message `content` into a Responses API
 * `function_call_output.output` value.
 * - Strings and null/undefined stay plain strings (never `'""'` for `''`).
 * - Text-only arrays collapse to a plain string.
 * - Multimodal arrays containing images or files become Responses input items
 *   (`input_text`, `input_image`, `input_file`) instead of JSON-stringified base64.
 */
export function convertToolOutput(content: unknown): string | Record<string, unknown>[] {
  if (content === null || content === undefined) return '';
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return JSON.stringify(content);

  const hasMultimodal = content.some(
    (part) =>
      isObjectRecord(part) &&
      (part.type === 'image_url' ||
        part.type === 'input_image' ||
        part.type === 'file' ||
        part.type === 'input_file'),
  );
  if (!hasMultimodal) {
    const text = extractTextContent(content);
    if (text !== null) return text;
    if (
      content.length === 0 ||
      content.every((part) => isObjectRecord(part) && isTextPart(part.type))
    ) {
      return '';
    }
    return JSON.stringify(content);
  }

  const items: Record<string, unknown>[] = [];
  for (const part of content) {
    if (!isObjectRecord(part)) continue;
    if (isTextPart(part.type) && typeof part.text === 'string') {
      items.push({ type: 'input_text', text: part.text });
    } else if (part.type === 'image_url') {
      const imageUrl = extractImageUrl(part.image_url);
      if (imageUrl) {
        items.push({ type: 'input_image', image_url: imageUrl, ...extractImageDetail(part) });
      }
    } else if (part.type === 'input_image') {
      const imageUrl = extractImageUrl(part.image_url);
      if (imageUrl) {
        items.push({ type: 'input_image', image_url: imageUrl, ...extractImageDetail(part) });
      }
    } else if (part.type === 'file') {
      items.push(fileToInputFile(part) ?? { type: 'input_text', text: omittedFileNote(null) });
    } else if (part.type === 'input_file') {
      items.push(part);
    }
  }
  return items.length > 0 ? items : '';
}

export function isObjectRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function isTextPart(type: unknown): boolean {
  return type === 'text' || type === 'input_text' || type === 'output_text';
}

export function safeParse(str: string): Record<string, unknown> | null {
  try {
    return JSON.parse(str) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export function formatSSE(
  choice: Record<string, unknown>,
  model: string,
  usage?: Record<string, unknown>,
): string {
  const payload: Record<string, unknown> = {
    id: `chatcmpl-${randomUUID().replace(/-/g, '').slice(0, 29)}`,
    object: 'chat.completion.chunk',
    created: Math.floor(Date.now() / 1000),
    model,
    choices: [{ index: 0, ...choice }],
  };
  if (usage) payload.usage = usage;
  return `data: ${JSON.stringify(payload)}\n\n`;
}
