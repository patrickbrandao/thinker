import { randomUUID } from 'node:crypto';

export type Json = Record<string, unknown>;

export const isRecord = (value: unknown): value is Json =>
  !!value && typeof value === 'object' && !Array.isArray(value);

export const newId = (prefix: string): string => `${prefix}_${randomUUID().replace(/-/g, '')}`;

/** Marks a compaction item whose `encrypted_content` is a summary Thinker wrote. */
const SUMMARY_PREFIX = 'thinker:summary:';

const ITEM_ID_PREFIX: Record<string, string> = {
  message: 'msg',
  function_call: 'fc',
  function_call_output: 'fco',
  custom_tool_call: 'ctc',
  custom_tool_call_output: 'ctco',
  reasoning: 'rs',
  compaction: 'cmp',
};

/** A request's `input` as a list of typed items, each with an id to refer to. */
export function inputItems(input: unknown): Json[] {
  if (typeof input === 'string') {
    return [
      withId({ type: 'message', role: 'user', content: [{ type: 'input_text', text: input }] }),
    ];
  }
  if (!Array.isArray(input)) return [];
  return input.flatMap((item) => {
    if (typeof item === 'string') return inputItems(item);
    if (!isRecord(item)) return [];
    const typed = item.type === undefined ? { type: 'message', ...item } : item;
    if (typed.type !== 'message' || typeof typed.content !== 'string') return [withId(typed)];
    const part = typed.role === 'assistant' ? 'output_text' : 'input_text';
    return [withId({ ...typed, content: [{ type: part, text: typed.content }] })];
  });
}

export function withId(item: Json): Json {
  if (typeof item.id === 'string' && item.id) return item;
  const prefix = ITEM_ID_PREFIX[String(item.type)] ?? 'item';
  return { id: newId(prefix), ...item };
}

export const itemIds = (items: unknown[]): string[] =>
  items.flatMap((item) => (isRecord(item) && typeof item.id === 'string' ? [item.id] : []));

/**
 * Stored items as the `input` of a later request. Upstreams run with
 * `store: false`, so an item may only carry what is self-contained: a message
 * or tool call loses the id the provider would look up, and reasoning without
 * its sealed content is dropped. Everything before the last compaction is
 * what that compaction replaced.
 */
export function replayItems(items: Json[]): Json[] {
  const last = items.map((item) => item.type).lastIndexOf('compaction');
  return (last > 0 ? items.slice(last) : items).flatMap((item) => {
    if (item.type === 'reasoning') return item.encrypted_content ? [item] : [];
    if (item.type === 'item_reference' || item.type === 'compaction_trigger') return [];
    const { id, status, ...rest } = item;
    void status;
    const selfContained =
      item.type === 'message' ||
      item.type === 'function_call' ||
      item.type === 'custom_tool_call' ||
      String(item.type).endsWith('_output');
    return [selfContained ? rest : { id, ...rest }];
  });
}

/** Summaries Thinker wrote read as a message by whatever model comes next. */
export function expandSummaries(input: unknown): unknown {
  if (!Array.isArray(input)) return input;
  let changed = false;
  const items = input.map((item) => {
    const summary = isRecord(item) && item.type === 'compaction' ? readSummary(item) : null;
    if (summary === null) return item;
    changed = true;
    return {
      type: 'message',
      role: 'user',
      content: [
        {
          type: 'input_text',
          text: `Summary of the conversation so far, written to continue it from here:\n\n${summary}`,
        },
      ],
    };
  });
  return changed ? items : input;
}

function readSummary(item: Json): string | null {
  const content = item.encrypted_content;
  if (typeof content !== 'string' || !content.startsWith(SUMMARY_PREFIX)) return null;
  return Buffer.from(content.slice(SUMMARY_PREFIX.length), 'base64').toString('utf8');
}

export const isCompactionRequest = (body: Json): boolean =>
  Array.isArray(body.input) &&
  body.input.some((item) => isRecord(item) && item.type === 'compaction_trigger');

const SUMMARY_PROMPT = [
  'Write a handoff summary of the conversation above for another model that will continue it without seeing it.',
  'Include: the goal and constraints the user stated, decisions made and why, files, commands, identifiers and values that matter, what is done, what is pending, and the next step.',
  'Be specific and complete, and write only the summary.',
].join(' ');

/**
 * A compaction request as a plain request for a summary, for upstreams that do
 * not know `compaction_trigger`. Tools stay declared only for the history.
 */
export function asSummaryRequest(body: Json): Json {
  if (!isCompactionRequest(body)) return body;
  const request: Json = { ...body, tool_choice: 'none' };
  delete request.text;
  request.input = [
    ...(body.input as unknown[]).filter(
      (item) => !isRecord(item) || item.type !== 'compaction_trigger',
    ),
    { type: 'message', role: 'user', content: [{ type: 'input_text', text: SUMMARY_PROMPT }] },
  ];
  return request;
}

/** The answer to a compaction request: one `compaction` item, native or written here. */
export function asCompactionResponse(response: Json): Json {
  const output = Array.isArray(response.output) ? response.output.filter(isRecord) : [];
  const native = output.find((item) => item.type === 'compaction');
  if (native) return { ...response, output: [native] };
  const text = outputText(output);
  if (!text) return response;
  return {
    ...response,
    output: [
      {
        id: newId('cmp'),
        type: 'compaction',
        encrypted_content: SUMMARY_PREFIX + Buffer.from(text, 'utf8').toString('base64'),
      },
    ],
  };
}

export function outputText(output: Json[]): string {
  return output
    .filter((item) => item.type === 'message' && Array.isArray(item.content))
    .flatMap((item) => item.content as unknown[])
    .flatMap((part) => (isRecord(part) && typeof part.text === 'string' ? [part.text] : []))
    .join('');
}

/** A Responses object for a request that has no answer yet (or never will). */
export function pendingResponse(id: string, body: Json, status: string): Json {
  return {
    id,
    object: 'response',
    created_at: Math.floor(Date.now() / 1000),
    status,
    background: body.background === true,
    completed_at: null,
    error: null,
    incomplete_details: null,
    instructions: body.instructions ?? null,
    max_output_tokens: body.max_output_tokens ?? null,
    metadata: isRecord(body.metadata) ? body.metadata : {},
    model: typeof body.model === 'string' ? body.model : 'auto',
    output: [],
    parallel_tool_calls: body.parallel_tool_calls ?? true,
    previous_response_id: body.previous_response_id ?? null,
    reasoning: isRecord(body.reasoning) ? body.reasoning : { effort: null, summary: null },
    store: true,
    temperature: body.temperature ?? null,
    text: isRecord(body.text) ? body.text : { format: { type: 'text' } },
    tool_choice: body.tool_choice ?? 'auto',
    tools: Array.isArray(body.tools) ? body.tools : [],
    top_p: body.top_p ?? null,
    truncation: body.truncation ?? 'disabled',
    usage: null,
    user: body.user ?? null,
  };
}

/** The events of a finished response, for clients that stream one produced whole. */
export function responseEvents(response: Json): Json[] {
  const started = {
    ...response,
    status: 'in_progress',
    output: [],
    completed_at: null,
    usage: null,
  };
  const events: Json[] = [
    { type: 'response.created', response: started },
    { type: 'response.in_progress', response: started },
  ];
  const output = Array.isArray(response.output) ? response.output : [];
  output.forEach((item, output_index) => {
    events.push({ type: 'response.output_item.added', output_index, item });
    events.push({ type: 'response.output_item.done', output_index, item });
  });
  const status = String(response.status ?? 'completed');
  events.push({
    type: `response.${status === 'incomplete' || status === 'failed' ? status : 'completed'}`,
    response,
  });
  return events.map((event, sequence_number) => ({ ...event, sequence_number }));
}

export const sseEvent = (event: Json): string =>
  `event: ${String(event.type)}\ndata: ${JSON.stringify(event)}\n\n`;

export const TERMINAL_EVENTS = new Set([
  'response.completed',
  'response.incomplete',
  'response.failed',
]);

const LIFECYCLE =
  /"type"\s*:\s*"response\.(created|queued|in_progress|completed|incomplete|failed)"/;
const LIFECYCLE_EVENT =
  /^event:\s*response\.(created|queued|in_progress|completed|incomplete|failed)\s*$/m;

/** Cuts relayed SSE text into blocks, each with its trailing blank line. */
class SseBlocks {
  private buffer = '';
  private scanned = 0;

  feed(text: string): string[] {
    this.buffer += text;
    const blocks: string[] = [];
    const separator = /\r?\n\r?\n/g;
    let start = 0;
    separator.lastIndex = this.scanned;
    for (let end = separator.exec(this.buffer); end; end = separator.exec(this.buffer)) {
      blocks.push(this.buffer.slice(start, separator.lastIndex));
      start = separator.lastIndex;
    }
    this.buffer = this.buffer.slice(start);
    this.scanned = Math.max(0, this.buffer.length - 3);
    return blocks;
  }

  flush(): string {
    const rest = this.buffer;
    this.buffer = '';
    this.scanned = 0;
    return rest;
  }
}

/**
 * Reads a Responses SSE stream as it is relayed and lets the caller rewrite
 * the `response` object of its lifecycle events. Every other event goes
 * through byte for byte.
 */
export class ResponsesStreamTap {
  private readonly blocks = new SseBlocks();

  constructor(private readonly onResponse: (response: Json, eventType: string) => Json) {}

  feed(text: string): string {
    return this.blocks
      .feed(text)
      .map((block) => this.rewrite(block))
      .join('');
  }

  flush(): string {
    const rest = this.blocks.flush();
    return rest ? this.rewrite(rest) : '';
  }

  private rewrite(block: string): string {
    const named = /^event:/m.test(block.slice(0, 200));
    if (!(named ? LIFECYCLE_EVENT : LIFECYCLE).test(block)) return block;
    const event = parseSseBlock(block);
    if (!event || !isRecord(event.response)) return block;
    return sseEvent({ ...event, response: this.onResponse(event.response, String(event.type)) });
  }
}

/** The JSON payload of one SSE block, or null for comments and `[DONE]`. */
export function parseSseBlock(block: string): Json | null {
  const data = block
    .split(/\r?\n/)
    .filter((line) => line.startsWith('data:'))
    .map((line) => line.slice(5).trimStart())
    .join('\n');
  if (!data || data === '[DONE]') return null;
  try {
    const parsed: unknown = JSON.parse(data);
    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/** Parses relayed SSE text into its JSON events. */
export class SseEventReader {
  private readonly blocks = new SseBlocks();

  constructor(private readonly onEvent: (event: Json) => void) {}

  feed(text: string): void {
    for (const block of this.blocks.feed(text)) {
      const event = parseSseBlock(block);
      if (event) this.onEvent(event);
    }
  }
}
