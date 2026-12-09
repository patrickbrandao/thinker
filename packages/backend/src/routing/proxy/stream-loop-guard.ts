/**
 * Degenerate stream (loop) guard (#766), opt-in per connection
 * (`tenant_providers.stream_loop_guard`).
 *
 * The stream writer feeds the generated text (answer and reasoning deltas,
 * never tool-call arguments) to a `RepetitionDetector`. Once the tail of the
 * text is the same passage repeated many times in a row, the writer stops
 * reading the provider and closes the stream in the caller's protocol as a
 * length stop (`finish_reason: "length"`, `stop_reason: "max_tokens"`,
 * `response.incomplete` with `max_output_tokens`), always between two events.
 */

export interface RepetitionDetectorOptions {
  /** Shortest repeated passage, in UTF-16 units. Shorter periods never trip. */
  minPeriod: number;
  /** Longest repeated passage tracked (bounds the ring buffer). */
  maxPeriod: number;
  /** Consecutive copies of the passage needed to trip. */
  minRepeats: number;
  /** Total repeated span needed to trip, in UTF-16 units. */
  minChars: number;
  /** Distinct characters the passage must contain (filters table rules, zero fills). */
  minDistinctChars: number;
}

/**
 * Conservative defaults: a passage of at least 32 characters with 12 distinct
 * characters, repeated at least 10 times back to back over at least 4000
 * characters. Markdown table rules, zero-filled arrays and runs of blank
 * lines repeat short or low-variety units and never trip.
 */
export const DEFAULT_REPETITION_OPTIONS: RepetitionDetectorOptions = {
  minPeriod: 32,
  maxPeriod: 2048,
  minRepeats: 10,
  minChars: 4000,
  minDistinctChars: 12,
};

/** Length of the n-gram whose earlier occurrence proposes a candidate period. */
const GRAM = 16;
const RING_BITS = 12; // 4096 >= maxPeriod + GRAM
const TABLE_BITS = 13;
const HASH_BASE = 0x01000193;

function powMod32(base: number, exp: number): number {
  let out = 1;
  for (let i = 0; i < exp; i++) out = Math.imul(out, base);
  return out;
}
const HASH_BASE_POW_GRAM = powMod32(HASH_BASE, GRAM);

export interface RepetitionHit {
  /** Length of the repeated passage. */
  period: number;
  /** Whole copies of it at the end of the text. */
  repeats: number;
}

/**
 * Incremental detector of a passage repeated back to back at the end of a
 * text. Each pushed character costs O(1): a rolling hash of the last 16
 * characters looks up where that 16-gram last occurred, which proposes a
 * candidate period; the candidate is then verified one character at a time
 * against the ring buffer. `push(chunk)` is therefore O(chunk length) and the
 * memory is constant, whatever the length of the whole text.
 */
export class RepetitionDetector {
  private readonly opts: RepetitionDetectorOptions;
  private readonly ringMask: number;
  private readonly ring: Uint16Array;
  private readonly table: Int32Array;
  private readonly tableShift: number;
  private pos = 0;
  private hash = 0;
  private period = 0;
  private run = 0;
  private rejected = false;
  private hit: RepetitionHit | null = null;

  constructor(options: Partial<RepetitionDetectorOptions> = {}) {
    this.opts = { ...DEFAULT_REPETITION_OPTIONS, ...options };
    const ringBits = Math.max(RING_BITS, Math.ceil(Math.log2(this.opts.maxPeriod + GRAM + 1)));
    this.ring = new Uint16Array(1 << ringBits);
    this.ringMask = (1 << ringBits) - 1;
    this.table = new Int32Array(1 << TABLE_BITS);
    this.tableShift = 32 - TABLE_BITS;
  }

  /** The loop found, once tripped (the detector then ignores further input). */
  get detected(): RepetitionHit | null {
    return this.hit;
  }

  /** Feed the next piece of generated text; returns the hit once tripped. */
  push(text: string): RepetitionHit | null {
    if (this.hit) return this.hit;
    const { minPeriod, maxPeriod } = this.opts;
    const ring = this.ring;
    const mask = this.ringMask;
    for (let k = 0; k < text.length; k++) {
      const c = text.charCodeAt(k);
      const i = this.pos++;
      ring[i & mask] = c;

      if (this.period > 0) {
        if (ring[(i - this.period) & mask] === c) {
          this.run++;
          if (!this.rejected && this.check()) return this.hit;
        } else {
          this.period = 0;
          this.run = 0;
          this.rejected = false;
        }
      }

      this.hash = (Math.imul(this.hash, HASH_BASE) + c) | 0;
      if (i >= GRAM) {
        this.hash = (this.hash - Math.imul(ring[(i - GRAM) & mask], HASH_BASE_POW_GRAM)) | 0;
      }
      if (i < GRAM - 1) continue;
      const slot = Math.imul(this.hash, 0x9e3779b1) >>> this.tableShift;
      if (this.period === 0) {
        const previous = this.table[slot] - 1;
        if (previous >= 0) {
          const distance = i - previous;
          if (distance >= minPeriod && distance <= maxPeriod) {
            this.period = distance;
            this.run = 0;
          }
        }
      }
      this.table[slot] = i + 1;
    }
    return null;
  }

  private check(): boolean {
    const span = this.run + this.period;
    if (span < this.opts.minChars || span < this.period * this.opts.minRepeats) return false;
    if (this.distinctInPeriod() < this.opts.minDistinctChars) {
      // Low-variety unit (table rule, zero fill): never re-check this run.
      this.rejected = true;
      return false;
    }
    this.hit = { period: this.period, repeats: Math.floor(span / this.period) };
    return true;
  }

  private distinctInPeriod(): number {
    const seen = new Set<number>();
    const end = this.pos - 1;
    for (let j = 0; j < this.period; j++) {
      seen.add(this.ring[(end - j) & this.ringMask]);
      if (seen.size >= this.opts.minDistinctChars) break;
    }
    return seen.size;
  }
}

type JsonRecord = Record<string, unknown>;

/** JSON data of a parsed SSE event (`event:`/`id:` header lines dropped). */
export function parseSseEventData(event: string): JsonRecord | null {
  let data = event;
  while (data.startsWith('event:') || data.startsWith('id:')) {
    const nl = data.indexOf('\n');
    if (nl === -1) return null;
    data = data.slice(nl + 1);
  }
  if (!data || data === '[DONE]') return null;
  try {
    const parsed = JSON.parse(data) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as JsonRecord)
      : null;
  } catch {
    return null;
  }
}

/** The client protocol a closer speaks. */
export type LoopGuardProtocol = 'chat' | 'messages' | 'responses';

/** Answer and reasoning text of one chat completion chunk. */
function chatDeltaText(data: JsonRecord): string {
  const choices = data.choices;
  if (!Array.isArray(choices)) return '';
  let out = '';
  for (const choice of choices) {
    const delta = (choice as JsonRecord | null)?.delta as JsonRecord | undefined;
    if (!delta) continue;
    if (typeof delta.content === 'string') out += delta.content;
    if (typeof delta.reasoning_content === 'string') out += delta.reasoning_content;
    else if (typeof delta.reasoning === 'string') out += delta.reasoning;
  }
  return out;
}

function messagesDeltaText(data: JsonRecord): string {
  if (data.type !== 'content_block_delta') return '';
  const delta = data.delta as JsonRecord | undefined;
  if (!delta) return '';
  if (typeof delta.text === 'string') return delta.text;
  if (typeof delta.thinking === 'string') return delta.thinking;
  return '';
}

const RESPONSES_TEXT_DELTAS = new Set([
  'response.output_text.delta',
  'response.reasoning_text.delta',
  'response.reasoning_summary_text.delta',
]);

function responsesDeltaText(data: JsonRecord): string {
  return typeof data.type === 'string' &&
    RESPONSES_TEXT_DELTAS.has(data.type) &&
    typeof data.delta === 'string'
    ? data.delta
    : '';
}

/** Rough output token count of the generated text, for a cut stream's usage. */
function estimateTokens(chars: number): number {
  return Math.ceil(chars / 4);
}

/**
 * Builds the clean close of a stream in one client protocol from the events
 * already sent: tracks only what the close needs (ids, open blocks/items).
 */
interface StreamCloser {
  observe(data: JsonRecord): void;
  close(outputTokens: number): string;
}

function sse(data: JsonRecord, event?: string): string {
  return `${event ? `event: ${event}\n` : ''}data: ${JSON.stringify(data)}\n\n`;
}

class ChatCloser implements StreamCloser {
  private id = 'chatcmpl-thinker';
  private model: unknown;
  private created = Math.floor(Date.now() / 1000);

  observe(data: JsonRecord): void {
    if (typeof data.id === 'string') this.id = data.id;
    if (data.model !== undefined) this.model = data.model;
    if (typeof data.created === 'number') this.created = data.created;
  }

  /** The finish chunk alone, without the terminal `[DONE]`. */
  finishChunk(): string {
    return sse({
      id: this.id,
      object: 'chat.completion.chunk',
      created: this.created,
      ...(this.model !== undefined ? { model: this.model } : {}),
      choices: [{ index: 0, delta: {}, finish_reason: 'length' }],
    });
  }

  close(): string {
    return `${this.finishChunk()}data: [DONE]\n\n`;
  }
}

class MessagesCloser implements StreamCloser {
  private readonly open = new Set<number>();

  observe(data: JsonRecord): void {
    if (typeof data.index !== 'number') return;
    if (data.type === 'content_block_start') this.open.add(data.index);
    else if (data.type === 'content_block_stop') this.open.delete(data.index);
  }

  close(outputTokens: number): string {
    let out = '';
    for (const index of [...this.open].sort((a, b) => a - b)) {
      out += sse({ type: 'content_block_stop', index }, 'content_block_stop');
    }
    this.open.clear();
    out += sse(
      {
        type: 'message_delta',
        delta: { stop_reason: 'max_tokens', stop_sequence: null },
        usage: { output_tokens: outputTokens },
      },
      'message_delta',
    );
    out += sse({ type: 'message_stop' }, 'message_stop');
    return out;
  }
}

interface OpenResponsesItem {
  item: JsonRecord;
  /** Text of each open content part, by content index. */
  parts: Map<number, { part: JsonRecord; text: string; closed: boolean }>;
  arguments: string;
}

class ResponsesCloser implements StreamCloser {
  private response: JsonRecord = {};
  private nextSequence = 0;
  private readonly done = new Map<number, JsonRecord>();
  private readonly open = new Map<number, OpenResponsesItem>();

  observe(data: JsonRecord): void {
    if (typeof data.sequence_number === 'number') {
      this.nextSequence = Math.max(this.nextSequence, data.sequence_number + 1);
    } else {
      this.nextSequence += 1;
    }
    const type = data.type;
    if ((type === 'response.created' || type === 'response.in_progress') && data.response) {
      this.response = data.response as JsonRecord;
      return;
    }
    const outputIndex = typeof data.output_index === 'number' ? data.output_index : -1;
    if (type === 'response.output_item.added' && data.item) {
      this.open.set(outputIndex, {
        item: data.item as JsonRecord,
        parts: new Map(),
        arguments: '',
      });
      return;
    }
    if (type === 'response.output_item.done' && data.item) {
      this.open.delete(outputIndex);
      this.done.set(outputIndex, data.item as JsonRecord);
      return;
    }
    const entry = this.open.get(outputIndex);
    if (!entry) return;
    const contentIndex = typeof data.content_index === 'number' ? data.content_index : 0;
    if (type === 'response.content_part.added' && data.part) {
      entry.parts.set(contentIndex, { part: data.part as JsonRecord, text: '', closed: false });
    } else if (type === 'response.content_part.done') {
      const part = entry.parts.get(contentIndex);
      if (part) {
        part.part = (data.part as JsonRecord | undefined) ?? part.part;
        part.closed = true;
      }
    } else if (type === 'response.output_text.delta' && typeof data.delta === 'string') {
      const part = entry.parts.get(contentIndex);
      if (part) part.text += data.delta;
    } else if (
      type === 'response.function_call_arguments.delta' &&
      typeof data.delta === 'string'
    ) {
      entry.arguments += data.delta;
    }
  }

  private event(type: string, body: JsonRecord): string {
    return sse({ type, sequence_number: this.nextSequence++, ...body }, type);
  }

  close(outputTokens: number): string {
    let out = '';
    for (const [outputIndex, entry] of [...this.open].sort((a, b) => a[0] - b[0])) {
      const itemId = entry.item.id;
      const content: JsonRecord[] = [];
      for (const [contentIndex, { part, text, closed }] of [...entry.parts].sort(
        (a, b) => a[0] - b[0],
      )) {
        if (closed) {
          content.push(part);
          continue;
        }
        const final = part.type === 'output_text' ? { ...part, text } : part;
        if (part.type === 'output_text') {
          out += this.event('response.output_text.done', {
            item_id: itemId,
            output_index: outputIndex,
            content_index: contentIndex,
            text,
          });
        }
        out += this.event('response.content_part.done', {
          item_id: itemId,
          output_index: outputIndex,
          content_index: contentIndex,
          part: final,
        });
        content.push(final);
      }
      const item: JsonRecord = { ...entry.item, status: 'incomplete' };
      if (entry.item.type === 'message') item.content = content;
      if (entry.item.type === 'function_call') item.arguments = entry.arguments;
      out += this.event('response.output_item.done', { output_index: outputIndex, item });
      this.done.set(outputIndex, item);
    }
    this.open.clear();
    const response: JsonRecord = {
      ...this.response,
      status: 'incomplete',
      incomplete_details: { reason: 'max_output_tokens' },
      output: [...this.done].sort((a, b) => a[0] - b[0]).map(([, item]) => item),
    };
    if (!response.usage) {
      response.usage = {
        input_tokens: 0,
        output_tokens: outputTokens,
        total_tokens: outputTokens,
      };
    }
    out += this.event('response.incomplete', { response });
    return out;
  }
}

export interface LoopCut extends RepetitionHit {
  atMs: number;
  /** Rough output tokens generated before the cut (the provider reports none). */
  estimatedOutputTokens: number;
}

/**
 * One stream's guard. `observeClientEvent` reads events in the caller's own
 * protocol (passthrough relays); `observeChatChunk` reads the OpenAI chat
 * chunks a translating relay produces before its client-side converter.
 */
export class StreamLoopGuard {
  private readonly detector: RepetitionDetector;
  private readonly closer: StreamCloser;
  private readonly chatTap = new ChatCloser();
  private chars = 0;
  private cutAt: LoopCut | null = null;

  constructor(
    readonly protocol: LoopGuardProtocol,
    options: Partial<RepetitionDetectorOptions> = {},
    private readonly onCut?: (cut: LoopCut) => void,
  ) {
    this.detector = new RepetitionDetector(options);
    this.closer =
      protocol === 'messages'
        ? new MessagesCloser()
        : protocol === 'responses'
          ? new ResponsesCloser()
          : new ChatCloser();
  }

  get tripped(): LoopCut | null {
    return this.cutAt;
  }

  /** An event the caller receives as is (its own protocol). */
  observeClientEvent(event: string): void {
    if (this.cutAt) return;
    const data = parseSseEventData(event);
    if (!data) return;
    this.closer.observe(data);
    const text =
      this.protocol === 'messages'
        ? messagesDeltaText(data)
        : this.protocol === 'responses'
          ? responsesDeltaText(data)
          : chatDeltaText(data);
    this.feed(text);
  }

  /**
   * An intermediate OpenAI chat chunk: `data: {...}` SSE text (one or more
   * events) or a bare event payload.
   */
  observeChatChunk(chunk: string): void {
    if (this.cutAt) return;
    const payloads = /(?:^|\n)data:/.test(chunk)
      ? chunk
          .split('\n')
          .filter((line) => line.startsWith('data:'))
          .map((line) => line.slice(5).trim())
      : [chunk.trim()];
    for (const payload of payloads) {
      const data = parseSseEventData(payload);
      if (!data) continue;
      this.chatTap.observe(data);
      this.feed(chatDeltaText(data));
      if (this.cutAt) return;
    }
  }

  /** The synthetic chat finish chunk a translating relay converts for the caller. */
  chatFinishChunk(): string {
    return this.chatTap.finishChunk();
  }

  /** The clean close in the caller's protocol, for a passthrough relay. */
  closeClientStream(): string {
    return this.closer.close(this.cutAt?.estimatedOutputTokens ?? estimateTokens(this.chars));
  }

  private feed(text: string): void {
    if (!text) return;
    this.chars += text.length;
    const hit = this.detector.push(text);
    if (!hit) return;
    this.cutAt = { ...hit, atMs: Date.now(), estimatedOutputTokens: estimateTokens(this.chars) };
    this.onCut?.(this.cutAt);
  }
}
