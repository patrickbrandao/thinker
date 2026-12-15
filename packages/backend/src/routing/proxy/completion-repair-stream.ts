import {
  indexOfToolCallMarker,
  partialMarkerSuffix,
  repairToolArguments,
  rescueToolCalls,
  rescuedCallId,
  type RepairHints,
} from './completion-repair';
import { DEFAULT_MAX_SSE_BUFFER_SIZE, SSE_BUFFER_OVERFLOW_MESSAGE } from './sse-parser';

/**
 * Streaming counterpart of completion-repair.ts for OpenAI Chat Completions
 * SSE: a leading `<think>` block in `delta.content` goes to
 * `delta.reasoning_content`, and tool calls written as text become real
 * `tool_calls` deltas when the request offered tools.
 *
 * Text is held only while it could still be a marker: at most the 7 chars of
 * a partial `<think>`/`</think>`, or the partial tail of a tool-call marker.
 * Once a marker is seen (or, with tools offered, the answer opens with `{` or
 * a code fence) the rest of that choice is buffered and resolved when the
 * choice finishes: real `tool_calls` and finish_reason `tool_calls` when the
 * text parses, the original text otherwise.
 */

type Json = Record<string, unknown>;

function isRecord(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const THINK_OPEN = '<think>';
const THINK_CLOSE = '</think>';
const MAX_LEAD_BUFFER_CHARS = 256;
const MAX_TRACKED_CHOICES = 16;
export const DEFAULT_MAX_TOOL_BUFFER_CHARS = 64 * 1024;
/** @deprecated Alias kept for callers expecting the previous constant name. */
export const DEFAULT_MAX_TOOL_BUFFER_BYTES = DEFAULT_MAX_TOOL_BUFFER_CHARS;

type ThinkMode = 'lead' | 'think' | 'afterClose' | 'body';
type ToolMode = 'scan' | 'buffer' | 'off';

interface ChoiceState {
  think: ThinkMode;
  lead: string;
  thinkBuf: string;
  tool: ToolMode;
  pending: string;
  emittedContent: boolean;
  finished: boolean;
}

interface Emit {
  reasoning: string;
  content: string;
}

function newState(toolsOffered: boolean): ChoiceState {
  return {
    think: 'lead',
    lead: '',
    thinkBuf: '',
    tool: toolsOffered ? 'scan' : 'off',
    pending: '',
    emittedContent: false,
    finished: false,
  };
}

function closeSuffix(text: string): number {
  const max = Math.min(THINK_CLOSE.length - 1, text.length);
  for (let n = max; n > 0; n--) {
    if (THINK_CLOSE.startsWith(text.slice(text.length - n))) return n;
  }
  return 0;
}

/** Feed content through the `<think>` filter. */
function thinkFeed(state: ChoiceState, text: string, out: Emit): void {
  let rest = text;
  while (rest.length > 0) {
    switch (state.think) {
      case 'body':
        out.content += rest;
        return;
      case 'lead': {
        state.lead += rest;
        rest = '';
        const s = state.lead.trimStart();
        if (s.length === 0) {
          if (state.lead.length > MAX_LEAD_BUFFER_CHARS) {
            state.think = 'body';
            out.content += state.lead;
            state.lead = '';
          }
          return;
        }
        if (s.startsWith(THINK_OPEN)) {
          state.think = 'think';
          rest = s.slice(THINK_OPEN.length);
          state.lead = '';
          continue;
        }
        if (THINK_OPEN.startsWith(s)) {
          if (state.lead.length > MAX_LEAD_BUFFER_CHARS) {
            state.think = 'body';
            out.content += state.lead;
            state.lead = '';
          }
          return;
        }
        state.think = 'body';
        out.content += state.lead;
        state.lead = '';
        return;
      }
      case 'think': {
        state.thinkBuf += rest;
        rest = '';
        const at = state.thinkBuf.indexOf(THINK_CLOSE);
        if (at >= 0) {
          out.reasoning += state.thinkBuf.slice(0, at);
          rest = state.thinkBuf.slice(at + THINK_CLOSE.length);
          state.thinkBuf = '';
          state.think = 'afterClose';
          continue;
        }
        const hold = closeSuffix(state.thinkBuf);
        out.reasoning += state.thinkBuf.slice(0, state.thinkBuf.length - hold);
        state.thinkBuf = state.thinkBuf.slice(state.thinkBuf.length - hold);
        return;
      }
      case 'afterClose': {
        const trimmed = rest.trimStart();
        rest = '';
        if (trimmed.length === 0) return;
        state.think = 'body';
        out.content += trimmed;
        return;
      }
    }
  }
}

function thinkFlush(state: ChoiceState, out: Emit): void {
  if (state.think === 'lead') out.content += state.lead;
  // An unclosed block stays visible as text rather than vanishing.
  if (state.think === 'think') out.content += THINK_OPEN + state.thinkBuf;
  state.lead = '';
  state.thinkBuf = '';
  state.think = 'body';
}

const ALLOWED_TOOL_FENCE_LANGS = new Set(['', 'json', 'tool_call', 'toolcall']);

/**
 * Returns true when a buffered code fence declares a non-JSON language tag
 * (e.g. ` ```python\n `), proving it is prose/code rather than a JSON tool call.
 */
function isNonJsonCodeFence(text: string): boolean {
  const lead = text.trimStart();
  if (!lead.startsWith('```')) return false;
  const nl = lead.indexOf('\n');
  if (nl < 0) return false;
  const firstLine = lead.slice(3, nl);
  const langMatch = /^[a-zA-Z0-9_-]*/.exec(firstLine);
  const lang = (langMatch?.[0] ?? '').toLowerCase();
  return !ALLOWED_TOOL_FENCE_LANGS.has(lang);
}

interface BufferBudget {
  used: number;
  limit: number;
}

function setPending(state: ChoiceState, next: string, budget: BufferBudget): void {
  budget.used += next.length - state.pending.length;
  state.pending = next;
}

/** Feed think-filtered content through the tool-call scanner. */
function toolFeed(state: ChoiceState, text: string, budget: BufferBudget): string {
  if (state.tool === 'off') return text;
  if (state.tool === 'buffer') {
    const combined = state.pending + text;
    const nextUsed = budget.used + text.length;
    if (nextUsed > budget.limit) {
      setPending(state, '', budget);
      state.tool = 'off';
      return combined;
    }
    if (isNonJsonCodeFence(combined)) {
      // Bail out of bare-fence buffering, but stay in 'scan' mode so an
      // explicit `<tool_call>` marker after the code block can still be rescued.
      setPending(state, combined, budget);
      state.tool = 'scan';
      state.emittedContent = true;
    } else {
      setPending(state, combined, budget);
      return '';
    }
  } else {
    setPending(state, state.pending + text, budget);
  }
  const lead = state.pending.trimStart();
  if (!state.emittedContent) {
    if (lead.length === 0) {
      if (state.pending.length > MAX_LEAD_BUFFER_CHARS) {
        const flush = state.pending;
        setPending(state, '', budget);
        return flush;
      }
      return '';
    }
    if (lead.startsWith('{') || lead.startsWith('```')) {
      if (budget.used > budget.limit) {
        const flush = state.pending;
        setPending(state, '', budget);
        state.tool = 'off';
        return flush;
      }
      if (!isNonJsonCodeFence(state.pending)) {
        state.tool = 'buffer';
        return '';
      }
      state.emittedContent = true;
    }
  }
  const at = indexOfToolCallMarker(state.pending);
  if (at >= 0) {
    const before = state.pending.slice(0, at);
    const tail = state.pending.slice(at);
    if (budget.used - before.length > budget.limit) {
      const flush = before + tail;
      setPending(state, '', budget);
      state.tool = 'off';
      return flush;
    }
    setPending(state, tail, budget);
    state.tool = 'buffer';
    return before;
  }
  const hold = partialMarkerSuffix(state.pending);
  const out = state.pending.slice(0, state.pending.length - hold);
  setPending(state, state.pending.slice(state.pending.length - hold), budget);
  return out;
}

interface FinalFlush {
  content: string;
  toolCalls: Json[];
}

function finalize(
  state: ChoiceState,
  hints: RepairHints,
  budget: BufferBudget,
): FinalFlush & { reasoning: string } {
  const out: Emit = { reasoning: '', content: '' };
  thinkFlush(state, out);
  const tail = toolFeed(state, out.content, budget);
  state.finished = true;
  const buffered = state.pending;
  setPending(state, '', budget);
  if (state.tool !== 'buffer' || buffered.length > budget.limit) {
    return { reasoning: out.reasoning, content: tail + buffered, toolCalls: [] };
  }
  const rescued = rescueToolCalls(buffered, hints.tools);
  if (!rescued) return { reasoning: out.reasoning, content: tail + buffered, toolCalls: [] };
  return {
    reasoning: out.reasoning,
    content: tail + rescued.text,
    toolCalls: rescued.calls.map((call, index) => ({
      index,
      id: rescuedCallId(),
      type: 'function',
      function: {
        name: call.name,
        arguments: repairToolArguments(call.arguments, hints.tools.get(call.name)),
      },
    })),
  };
}

function sse(obj: unknown): string {
  return `data: ${JSON.stringify(obj)}\n\n`;
}

function chunkFrom(template: Json, index: number, delta: Json): Json {
  return {
    id: template.id,
    object: template.object ?? 'chat.completion.chunk',
    created: template.created,
    model: template.model,
    choices: [{ index, delta, finish_reason: null }],
  };
}

export function createCompletionRepairStream(
  hints: RepairHints | undefined,
  maxEventSize = DEFAULT_MAX_SSE_BUFFER_SIZE,
  maxToolBufferSize = DEFAULT_MAX_TOOL_BUFFER_BYTES,
): TransformStream<Uint8Array, Uint8Array> {
  const toolsOffered = (hints?.tools.size ?? 0) > 0;
  const effective: RepairHints = hints ?? { tools: new Map(), wantsJson: false };
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  const states = new Map<number, ChoiceState>();
  const budget: BufferBudget = { used: 0, limit: maxToolBufferSize };
  let buffer = '';
  let template: Json = {};

  const stateFor = (index: number): ChoiceState | null => {
    let s = states.get(index);
    if (!s) {
      if (states.size >= MAX_TRACKED_CHOICES) return null;
      s = newState(toolsOffered);
      states.set(index, s);
    }
    return s;
  };

  /** Flush a finishing choice into a chunk placed before its finish chunk. */
  const flushChoice = (index: number, state: ChoiceState): { text: string; rescued: boolean } => {
    const final = finalize(state, effective, budget);
    const delta: Json = {};
    if (final.reasoning) delta.reasoning_content = final.reasoning;
    if (final.content) delta.content = final.content;
    if (final.toolCalls.length > 0) delta.tool_calls = final.toolCalls;
    if (Object.keys(delta).length === 0) return { text: '', rescued: false };
    return { text: sse(chunkFrom(template, index, delta)), rescued: final.toolCalls.length > 0 };
  };

  const flushAll = (): string => {
    let text = '';
    for (const [index, state] of states) {
      if (!state.finished) text += flushChoice(index, state).text;
    }
    return text;
  };

  const processChunk = (obj: Json): string => {
    template = { id: obj.id, object: obj.object, created: obj.created, model: obj.model };
    let before = '';
    for (const raw of obj.choices as unknown[]) {
      if (!isRecord(raw)) continue;
      const index = typeof raw.index === 'number' ? raw.index : 0;
      const state = stateFor(index);
      if (!state || state.finished) continue;
      const delta = isRecord(raw.delta) ? raw.delta : null;
      if (delta) {
        if (
          Array.isArray(delta.tool_calls) &&
          delta.tool_calls.length > 0 &&
          state.tool !== 'off'
        ) {
          // Real tool calls: release anything held and stop scanning.
          const out: Emit = { reasoning: '', content: '' };
          thinkFlush(state, out);
          const held = out.content + state.pending;
          setPending(state, '', budget);
          state.tool = 'off';
          if (held) before += sse(chunkFrom(template, index, { content: held }));
        }
        if (typeof delta.content === 'string' && delta.content.length > 0) {
          const out: Emit = { reasoning: '', content: '' };
          thinkFeed(state, delta.content, out);
          const content = toolFeed(state, out.content, budget);
          if (out.reasoning) {
            delta.reasoning_content =
              (typeof delta.reasoning_content === 'string' ? delta.reasoning_content : '') +
              out.reasoning;
          }
          if (content) {
            delta.content = content;
            state.emittedContent = true;
          } else {
            delete delta.content;
          }
        }
      }
      if (raw.finish_reason != null) {
        const flushed = flushChoice(index, state);
        before += flushed.text;
        if (flushed.rescued) raw.finish_reason = 'tool_calls';
      }
    }
    // A chunk whose only text was held back says nothing: drop it.
    const silent =
      obj.usage == null &&
      (obj.choices as unknown[]).length > 0 &&
      (obj.choices as unknown[]).every(
        (c) =>
          isRecord(c) &&
          c.finish_reason == null &&
          (!isRecord(c.delta) || Object.keys(c.delta).length === 0),
      );
    return silent ? before : before + sse(obj);
  };

  const processEvent = (event: string): string => {
    const lines = event.split(/\r?\n/);
    const dataLines = lines.filter((l) => l.startsWith('data:'));
    if (dataLines.length === 0) return `${event}\n\n`;
    const data = dataLines.map((l) => l.slice(5).replace(/^ /, '')).join('\n');
    if (data.trim() === '[DONE]') return flushAll() + `${event}\n\n`;
    let obj: unknown;
    try {
      obj = JSON.parse(data);
    } catch {
      return `${event}\n\n`;
    }
    if (!isRecord(obj) || !Array.isArray(obj.choices)) return `${event}\n\n`;
    // Other SSE fields (event:, id:) are dropped only for chat chunks, which never carry them.
    return processChunk(obj);
  };

  return new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      const text = decoder.decode(chunk, { stream: true });
      buffer += text;
      // An event boundary ends in a newline: a piece without one completes no
      // event, so the held buffer is not re-split on every chunk.
      if (text.includes('\n')) {
        const events = buffer.split(/\r?\n\r?\n/);
        buffer = events.pop() ?? '';
        let out = '';
        for (const event of events) {
          if (event.length === 0) continue;
          out += processEvent(event);
        }
        if (out) controller.enqueue(encoder.encode(out));
      }
      // Same bound as the relay's SSE parser: never hold an unbounded event.
      if (buffer.length > maxEventSize) {
        throw new Error(SSE_BUFFER_OVERFLOW_MESSAGE);
      }
    },
    flush(controller) {
      buffer += decoder.decode();
      let out = '';
      if (buffer.trim().length > 0) out += processEvent(buffer);
      buffer = '';
      out += flushAll();
      if (out) controller.enqueue(encoder.encode(out));
    },
  });
}

/**
 * Read the stream up to its first JSON `data:` event and hand back a stream
 * that replays every byte. Bounded by bytes and time; `first` is undefined
 * when neither found an event.
 */
export async function peekFirstSseJson(
  source: ReadableStream<Uint8Array>,
  opts: { timeoutMs: number; maxBytes?: number; signal?: AbortSignal },
): Promise<{ stream: ReadableStream<Uint8Array>; first?: Json }> {
  const reader = source.getReader();
  const decoder = new TextDecoder();
  const chunks: Uint8Array[] = [];
  const maxBytes = opts.maxBytes ?? 64 * 1024;
  const deadline = Date.now() + opts.timeoutMs;
  let text = '';
  let bytes = 0;
  let done = false;
  let first: Json | undefined;
  let pending: Promise<ReadableStreamReadResult<Uint8Array>> | null = null;

  scan: while (!first && bytes < maxBytes) {
    const remaining = deadline - Date.now();
    if (remaining <= 0 || opts.signal?.aborted) break;
    pending ??= reader.read();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const outcome = await Promise.race([
      pending,
      new Promise<'timeout'>((resolve) => {
        timer = setTimeout(() => resolve('timeout'), remaining);
      }),
    ]).finally(() => clearTimeout(timer));
    if (outcome === 'timeout') break;
    pending = null;
    if (outcome.done) {
      done = true;
      break;
    }
    if (!outcome.value || outcome.value.length === 0) continue;
    chunks.push(outcome.value);
    bytes += outcome.value.length;
    text += decoder.decode(outcome.value, { stream: true });
    const events = text.split(/\r?\n\r?\n/);
    events.pop();
    for (const event of events) {
      const data = event
        .split(/\r?\n/)
        .filter((l) => l.startsWith('data:'))
        .map((l) => l.slice(5).replace(/^ /, ''))
        .join('\n');
      if (!data || data.trim() === '[DONE]') continue;
      try {
        const parsed: unknown = JSON.parse(data);
        if (isRecord(parsed)) {
          first = parsed;
          break scan;
        }
      } catch {
        // keep scanning
      }
    }
  }

  let inflight = pending;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const c of chunks) controller.enqueue(c);
      if (done) controller.close();
    },
    async pull(controller) {
      if (done) return;
      try {
        const next = await (inflight ?? reader.read());
        inflight = null;
        if (next.done) {
          done = true;
          controller.close();
        } else if (next.value) {
          controller.enqueue(next.value);
        }
      } catch (err) {
        controller.error(err);
      }
    },
    cancel(reason) {
      return reader.cancel(reason);
    },
  });
  return { stream, first };
}
