import { isRecord, numberOf, records, text, type Json, type Out } from './protocol';
import type { StreamTranslator } from './protocol';

export type ChatFinish = 'stop' | 'length' | 'tool_calls' | 'content_filter';

export interface ChatUsage {
  /** Everything read, cache included. */
  input: number;
  /** Everything generated, reasoning included. */
  output: number;
  reasoning: number;
  cacheRead: number;
  cacheWrite: number;
}

export interface ChatToolCall {
  id: string;
  name: string;
  arguments: string;
  signature?: string;
}

export interface ChatResult {
  id: string;
  model: string;
  text: string;
  reasoning: string;
  toolCalls: ChatToolCall[];
  finish: ChatFinish;
  usage: ChatUsage;
}

const emptyUsage = (): ChatUsage => ({
  input: 0,
  output: 0,
  reasoning: 0,
  cacheRead: 0,
  cacheWrite: 0,
});

function readUsage(raw: unknown): ChatUsage | null {
  if (!isRecord(raw)) return null;
  const prompt = isRecord(raw.prompt_tokens_details) ? raw.prompt_tokens_details : {};
  const completion = isRecord(raw.completion_tokens_details) ? raw.completion_tokens_details : {};
  return {
    input: numberOf(raw.prompt_tokens) ?? 0,
    output: numberOf(raw.completion_tokens) ?? 0,
    reasoning: numberOf(completion.reasoning_tokens) ?? 0,
    cacheRead: numberOf(raw.cache_read_tokens) ?? numberOf(prompt.cached_tokens) ?? 0,
    cacheWrite: numberOf(raw.cache_creation_tokens) ?? 0,
  };
}

function finishOf(raw: unknown, hasTools: boolean): ChatFinish {
  if (raw === 'length' || raw === 'content_filter') return raw;
  return hasTools ? 'tool_calls' : 'stop';
}

function contentText(content: unknown): string {
  if (typeof content === 'string') return content;
  return records(content)
    .map((part) => text(part.text))
    .join('');
}

const reasoningText = (message: Json): string =>
  text(message.reasoning_content) || text(message.reasoning);

function signatureOf(call: Json): { signature?: string } {
  const signature = text(call.thought_signature);
  return signature ? { signature } : {};
}

/** A chat completion (or a text completion) read into what every protocol needs. */
export function readChatCompletion(body: Json): ChatResult {
  const choice = records(body.choices)[0] ?? {};
  const message = isRecord(choice.message) ? choice.message : {};
  const toolCalls = records(message.tool_calls).map((call, i) => {
    const fn = isRecord(call.function) ? call.function : {};
    return {
      id: text(call.id) || `call_${i}`,
      name: text(fn.name),
      arguments: text(fn.arguments),
      ...signatureOf(call),
    };
  });
  return {
    id: text(body.id),
    model: text(body.model),
    text: contentText(message.content) || text(message.refusal) || text(choice.text),
    reasoning: reasoningText(message),
    toolCalls,
    finish: finishOf(choice.finish_reason, toolCalls.length > 0),
    usage: readUsage(body.usage) ?? emptyUsage(),
  };
}

/**
 * Base of the stream translators: reads chat completion chunks and calls one
 * hook per thing that happened. `onFinish` runs once, when usage is known.
 */
export abstract class ChatStream implements StreamTranslator {
  protected readonly result: ChatResult = {
    id: '',
    model: '',
    text: '',
    reasoning: '',
    toolCalls: [],
    finish: 'stop',
    usage: emptyUsage(),
  };
  private readonly toolSlots = new Map<number, ChatToolCall>();
  private started = false;
  private failed = false;
  private finishReason: unknown;

  protected abstract onText(delta: string): Out[];
  protected abstract onFinish(result: ChatResult): Out[];
  protected abstract onError(message: string, status: number): Out[];
  protected onStart(): Out[] {
    return [];
  }
  protected onReasoning(_delta: string): Out[] {
    return [];
  }
  protected onToolStart(_call: ChatToolCall, _index: number): Out[] {
    return [];
  }
  protected onToolArguments(_delta: string, _index: number): Out[] {
    return [];
  }

  event(data: Json): Out[] {
    if (this.failed) return [];
    if (data.error !== undefined && data.error !== null) {
      this.failed = true;
      const error = isRecord(data.error) ? data.error : {};
      const status = numberOf(error.status) ?? numberOf(error.code) ?? 502;
      return this.onError(text(error.message) || 'The provider stream failed.', status);
    }
    // A provider that ignored `stream` answers one whole completion.
    if (records(data.choices).some((choice) => isRecord(choice.message))) return this.whole(data);

    const out: Out[] = [];
    this.result.id ||= text(data.id);
    this.result.model ||= text(data.model);
    this.result.usage = readUsage(data.usage) ?? this.result.usage;
    const choice = records(data.choices)[0];
    if (!choice) return out;
    out.push(...this.start());
    const delta = isRecord(choice.delta) ? choice.delta : {};
    out.push(...this.reasoning(reasoningText(delta)));
    out.push(...this.text(contentText(delta.content) || text(delta.refusal) || text(choice.text)));
    for (const call of records(delta.tool_calls)) out.push(...this.toolDelta(call));
    if (choice.finish_reason) this.finishReason = choice.finish_reason;
    return out;
  }

  end(): Out[] {
    if (this.failed) return [];
    this.result.finish = finishOf(this.finishReason, this.result.toolCalls.length > 0);
    return [...this.start(), ...this.onFinish(this.result)];
  }

  private start(): Out[] {
    if (this.started) return [];
    this.started = true;
    return this.onStart();
  }

  private text(delta: string): Out[] {
    if (!delta) return [];
    this.result.text += delta;
    return this.onText(delta);
  }

  private reasoning(delta: string): Out[] {
    if (!delta) return [];
    this.result.reasoning += delta;
    return this.onReasoning(delta);
  }

  private toolDelta(raw: Json): Out[] {
    const slot = numberOf(raw.index) ?? Math.max(0, this.toolSlots.size - (raw.id ? 0 : 1));
    const fn = isRecord(raw.function) ? raw.function : {};
    const out: Out[] = [];
    let call = this.toolSlots.get(slot);
    if (!call) {
      const index = this.result.toolCalls.length;
      call = { id: text(raw.id) || `call_${index}`, name: text(fn.name), arguments: '' };
      this.toolSlots.set(slot, call);
      this.result.toolCalls.push(call);
      out.push(...this.onToolStart(call, index));
    }
    Object.assign(call, signatureOf(raw));
    const delta = text(fn.arguments);
    if (delta) {
      call.arguments += delta;
      out.push(...this.onToolArguments(delta, this.result.toolCalls.indexOf(call)));
    }
    return out;
  }

  private whole(data: Json): Out[] {
    const read = readChatCompletion(data);
    Object.assign(this.result, { id: read.id, model: read.model, usage: read.usage });
    this.finishReason = read.finish;
    const out = [...this.start(), ...this.reasoning(read.reasoning), ...this.text(read.text)];
    read.toolCalls.forEach((call, index) => {
      out.push(
        ...this.toolDelta({
          index,
          id: call.id,
          thought_signature: call.signature,
          function: { name: call.name, arguments: call.arguments },
        }),
      );
    });
    return out;
  }
}

export type BlockKind = 'text' | 'reasoning' | 'tool';

/** A stream whose protocol brackets each piece of content in start and stop events. */
export abstract class BlockStream extends ChatStream {
  private open: { kind: BlockKind; index: number; tool: number } | null = null;
  private blocks = 0;

  protected abstract openBlock(kind: BlockKind, index: number, call?: ChatToolCall): Out[];
  protected abstract blockDelta(kind: BlockKind, index: number, delta: string): Out[];
  protected abstract closeBlock(kind: BlockKind, index: number): Out[];

  protected onText(delta: string): Out[] {
    return [...this.enter('text'), ...this.delta(delta)];
  }
  protected override onReasoning(delta: string): Out[] {
    return [...this.enter('reasoning'), ...this.delta(delta)];
  }
  protected override onToolStart(call: ChatToolCall, index: number): Out[] {
    return this.enter('tool', index, call);
  }
  protected override onToolArguments(delta: string, index: number): Out[] {
    // Providers send one call after the other; a late piece of a closed call has nowhere to go.
    return this.open?.kind === 'tool' && this.open.tool === index ? this.delta(delta) : [];
  }

  protected leave(): Out[] {
    if (!this.open) return [];
    const { kind, index } = this.open;
    this.open = null;
    return this.closeBlock(kind, index);
  }

  private delta(delta: string): Out[] {
    return this.open ? this.blockDelta(this.open.kind, this.open.index, delta) : [];
  }

  private enter(kind: BlockKind, tool = -1, call?: ChatToolCall): Out[] {
    if (this.open?.kind === kind && this.open.tool === tool) return [];
    const out = this.leave();
    this.open = { kind, index: this.blocks, tool };
    this.blocks += 1;
    return [...out, ...this.openBlock(kind, this.open.index, call)];
  }
}

export const sse = (data: unknown, event?: string): string =>
  `${event ? `event: ${event}\n` : ''}data: ${JSON.stringify(data)}\n\n`;
