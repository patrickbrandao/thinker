import type { Response as ExpressResponse } from 'express';
import { isRecord, type Json, SseEventReader } from './responses-items';

interface StreamedCall {
  id?: unknown;
  type: string;
  function: { name: string; arguments: string };
}

interface StreamedChoice {
  index: number;
  finish_reason: unknown;
  message: Json & { role: string; content: string | null; tool_calls?: StreamedCall[] };
}

/** Rebuilds the whole chat completion out of its stream chunks. */
export class ChatStreamCollector {
  private head: Json | null = null;
  private usage: unknown = null;
  private readonly choices = new Map<number, StreamedChoice>();

  add(chunk: Json): void {
    if (!Array.isArray(chunk.choices)) return;
    this.head ??= { id: chunk.id, created: chunk.created, model: chunk.model };
    if (chunk.usage) this.usage = chunk.usage;
    for (const entry of chunk.choices) {
      if (!isRecord(entry)) continue;
      const index = typeof entry.index === 'number' ? entry.index : 0;
      let choice = this.choices.get(index);
      if (!choice) {
        choice = { index, finish_reason: null, message: { role: 'assistant', content: null } };
        this.choices.set(index, choice);
      }
      if (entry.finish_reason) choice.finish_reason = entry.finish_reason;
      if (isRecord(entry.delta)) this.addDelta(choice.message, entry.delta);
    }
  }

  private addDelta(message: StreamedChoice['message'], delta: Json): void {
    for (const key of ['content', 'reasoning_content', 'reasoning', 'refusal']) {
      const piece = delta[key];
      if (typeof piece !== 'string') continue;
      message[key] = (typeof message[key] === 'string' ? message[key] : '') + piece;
    }
    if (!Array.isArray(delta.tool_calls)) return;
    const calls = (message.tool_calls ??= []);
    for (const part of delta.tool_calls) {
      if (!isRecord(part)) continue;
      const at = typeof part.index === 'number' ? part.index : calls.length;
      const call = (calls[at] ??= { type: 'function', function: { name: '', arguments: '' } });
      if (part.id) call.id = part.id;
      const fn = isRecord(part.function) ? part.function : {};
      if (typeof fn.name === 'string' && fn.name) call.function.name = fn.name;
      if (typeof fn.arguments === 'string') call.function.arguments += fn.arguments;
    }
  }

  build(): Json | null {
    if (!this.head || this.choices.size === 0) return null;
    return {
      ...this.head,
      object: 'chat.completion',
      choices: [...this.choices.values()].sort((a, b) => a.index - b.index),
      usage: this.usage,
    };
  }
}

/**
 * Calls `onCompletion` with the chat completion written to `res`, whole or
 * streamed. What the client receives is untouched.
 */
export function tapChatCompletion(
  res: ExpressResponse,
  onCompletion: (completion: Json) => void,
): void {
  const json = res.json.bind(res);
  const write = res.write.bind(res) as (chunk: unknown) => boolean;
  const end = res.end.bind(res) as (chunk?: unknown) => ExpressResponse;
  const collector = new ChatStreamCollector();
  const reader = new SseEventReader((event) => collector.add(event));
  let streamed = false;
  const read = (chunk: unknown) => {
    streamed = true;
    reader.feed(
      typeof chunk === 'string' ? chunk : Buffer.from(chunk as Uint8Array).toString('utf8'),
    );
  };
  res.json = ((body: unknown) => {
    if (isRecord(body) && Array.isArray(body.choices)) onCompletion(body);
    return json(body);
  }) as typeof res.json;
  res.write = ((chunk: unknown) => {
    read(chunk);
    return write(chunk);
  }) as typeof res.write;
  res.end = ((chunk?: unknown) => {
    if (streamed) {
      if (typeof chunk === 'string') read(chunk);
      const completion = collector.build();
      if (completion) onCompletion(completion);
    }
    return chunk === undefined ? end() : end(chunk);
  }) as typeof res.end;
}
