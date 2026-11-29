/**
 * Repairs for OpenAI Chat Completions bodies from upstreams that speak the
 * format loosely: local runtimes, small gateways and open-weight models.
 *
 * - A leading `<think>...</think>` block in `content` moves to
 *   `reasoning_content`, the field the rest of the proxy already uses.
 * - Tool calls written as text (Qwen/Hermes `<tool_call>`, Llama
 *   `<function=...>`, Kimi and DeepSeek section markers, Claude-style
 *   `<function_calls><invoke>`, or a bare JSON call naming a requested tool)
 *   become real `tool_calls` when the request offered tools.
 * - Tool-call arguments encoded twice (a JSON string of JSON, or an
 *   object/array parameter sent as a string) are decoded, guided by the
 *   tool's schema; a `string` parameter is never touched.
 * - A request that asked for JSON (`response_format` json_object/json_schema)
 *   gets the JSON out of a code fence or surrounding prose.
 *
 * It also decides when a 200 is not a real answer:
 * - the served `model` belongs to another family than the requested one, on
 *   gateways known to swap models silently (`servedModelMismatch`);
 * - the whole answer is a gateway banner ("Proxy error", "insufficient
 *   credits", "top up") instead of model output (`inBandFailure`);
 * - JSON was requested and none could be found.
 *
 * Pure functions; the wiring is in proxy-fallback.service.ts and the
 * streaming counterpart in completion-repair-stream.ts.
 *
 * THINKER_COMPLETION_REPAIR=false turns every repair and check off.
 */

type Json = Record<string, unknown>;

function isRecord(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function envOff(value: string | undefined): boolean {
  return /^(0|false|off|no)$/i.test((value ?? '').trim());
}

export function isCompletionRepairEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return !envOff(env.THINKER_COMPLETION_REPAIR);
}

/** JSON requested but none found: fail over (default) or pass the text through. */
export function isJsonFailoverEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return !envOff(env.THINKER_JSON_FAILOVER);
}

/* ── Request hints ── */

export interface RepairHints {
  /** Requested function tools, by name, with their parameter schema. */
  tools: Map<string, Json | undefined>;
  /** The request asked for a JSON answer. */
  wantsJson: boolean;
}

/** Hints from the Chat Completions body actually sent upstream. */
export function repairHintsFromChatBody(body: unknown): RepairHints | undefined {
  if (!isRecord(body)) return undefined;
  const tools = new Map<string, Json | undefined>();
  if (Array.isArray(body.tools)) {
    for (const tool of body.tools) {
      if (!isRecord(tool)) continue;
      const fn = isRecord(tool.function) ? tool.function : tool;
      if (typeof fn.name !== 'string' || fn.name.length === 0) continue;
      tools.set(fn.name, isRecord(fn.parameters) ? fn.parameters : undefined);
    }
  }
  const format = isRecord(body.response_format) ? body.response_format.type : undefined;
  const wantsJson = format === 'json_object' || format === 'json_schema';
  if (tools.size === 0 && !wantsJson) return { tools, wantsJson: false };
  return { tools, wantsJson };
}

/* ── <think> ── */

const THINK_OPEN = '<think>';
const THINK_CLOSE = '</think>';

/**
 * Split a leading `<think>...</think>` block (only at the very start, after
 * whitespace). Null when there is none or it never closes.
 */
export function splitLeadingThink(content: string): { reasoning: string; content: string } | null {
  const start = content.length - content.trimStart().length;
  if (!content.startsWith(THINK_OPEN, start)) return null;
  const close = content.indexOf(THINK_CLOSE, start + THINK_OPEN.length);
  if (close < 0) return null;
  return {
    reasoning: content.slice(start + THINK_OPEN.length, close).trim(),
    content: content.slice(close + THINK_CLOSE.length).trimStart(),
  };
}

/* ── Tool calls written as text ── */

export interface RescuedCall {
  name: string;
  /** Serialized JSON object. */
  arguments: string;
}

/** Markers that open a text tool call; also used by the stream to decide when to buffer. */
export const TOOL_CALL_MARKERS = [
  '<tool_call>',
  '<function=',
  '<function_calls>',
  '<|tool_calls_section_begin|>',
  '<|tool_call_begin|>',
  '<｜tool▁calls▁begin｜>',
  '<｜tool▁call▁begin｜>',
] as const;

export function indexOfToolCallMarker(text: string): number {
  let best = -1;
  for (const marker of TOOL_CALL_MARKERS) {
    const at = text.indexOf(marker);
    if (at >= 0 && (best < 0 || at < best)) best = at;
  }
  return best;
}

/** Length of the longest suffix of `text` that is a proper prefix of a marker. */
export function partialMarkerSuffix(text: string): number {
  let longest = 0;
  for (const marker of TOOL_CALL_MARKERS) {
    const max = Math.min(marker.length - 1, text.length);
    for (let n = max; n > longest; n--) {
      if (marker.startsWith(text.slice(text.length - n))) {
        longest = n;
        break;
      }
    }
  }
  return longest;
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function stripFence(text: string): string {
  const m = /^\s*```[a-zA-Z0-9_-]*\s*\n?([\s\S]*?)\n?\s*```\s*$/.exec(text);
  return m ? m[1]! : text;
}

function argumentsObject(value: unknown): Json | undefined {
  if (isRecord(value)) return value;
  if (typeof value === 'string') {
    const parsed = parseJson(value);
    if (isRecord(parsed)) return parsed;
  }
  if (value === undefined || value === null) return {};
  return undefined;
}

/** `{"name": ..., "arguments"|"parameters"|"input": {...}}` naming a known tool. */
function callFromJson(value: unknown, known: Map<string, Json | undefined>): RescuedCall | null {
  if (!isRecord(value)) return null;
  const fn = isRecord(value.function) ? value.function : value;
  const name = fn.name;
  if (typeof name !== 'string' || !known.has(name)) return null;
  const args = argumentsObject(fn.arguments ?? fn.parameters ?? fn.input);
  if (!args) return null;
  return { name, arguments: JSON.stringify(args) };
}

function coerceParam(raw: string, schema: unknown): unknown {
  const value = raw.trim();
  const type = isRecord(schema) ? schema.type : undefined;
  if (type === 'string') return value;
  const parsed = parseJson(value);
  return parsed === undefined ? value : parsed;
}

function paramsFromXml(body: string, pattern: RegExp, schema: Json | undefined): Json | undefined {
  const props = isRecord(schema?.properties) ? schema.properties : {};
  const out: Json = {};
  let found = false;
  for (const m of body.matchAll(pattern)) {
    found = true;
    out[m[1]!] = coerceParam(m[2]!, props[m[1]!]);
  }
  return found ? out : undefined;
}

function rescueQwen(text: string, known: Map<string, Json | undefined>): RescuedCall[] {
  const calls: RescuedCall[] = [];
  for (const m of text.matchAll(/<tool_call>([\s\S]*?)(?:<\/tool_call>|$)/g)) {
    const inner = m[1]!.trim();
    const call = callFromJson(parseJson(stripFence(inner)), known);
    if (call) {
      calls.push(call);
      continue;
    }
    // Qwen3-Coder: <tool_call><function=name><parameter=k>v</parameter></function></tool_call>
    calls.push(...rescueFunctionEq(inner, known));
  }
  return calls;
}

function rescueFunctionEq(text: string, known: Map<string, Json | undefined>): RescuedCall[] {
  const calls: RescuedCall[] = [];
  for (const m of text.matchAll(/<function=([^>\s]+)>([\s\S]*?)(?:<\/function>|$)/g)) {
    const name = m[1]!.trim();
    if (!known.has(name)) continue;
    const body = m[2]!.trim();
    const parsed = body.length === 0 ? undefined : parseJson(stripFence(body));
    const args =
      (parsed === undefined ? undefined : argumentsObject(parsed)) ??
      paramsFromXml(body, /<parameter=([^>\s]+)>([\s\S]*?)<\/parameter>/g, known.get(name)) ??
      (body.length === 0 ? {} : undefined);
    if (args) calls.push({ name, arguments: JSON.stringify(args) });
  }
  return calls;
}

function rescueKimi(text: string, known: Map<string, Json | undefined>): RescuedCall[] {
  const calls: RescuedCall[] = [];
  const re =
    /<\|tool_call_begin\|>\s*(?:functions\.)?([^\s:<]+)(?::\d+)?\s*<\|tool_call_argument_begin\|>([\s\S]*?)<\|tool_call_end\|>/g;
  for (const m of text.matchAll(re)) {
    const name = m[1]!;
    const args = argumentsObject(parseJson(m[2]!.trim()));
    if (known.has(name) && args) calls.push({ name, arguments: JSON.stringify(args) });
  }
  return calls;
}

function rescueDeepSeek(text: string, known: Map<string, Json | undefined>): RescuedCall[] {
  const calls: RescuedCall[] = [];
  const re =
    /<｜tool▁call▁begin｜>(?:function)?<｜tool▁sep｜>([^\n<]+)\n?([\s\S]*?)<｜tool▁call▁end｜>/g;
  for (const m of text.matchAll(re)) {
    const name = m[1]!.trim();
    const args = argumentsObject(parseJson(stripFence(m[2]!.trim())));
    if (known.has(name) && args) calls.push({ name, arguments: JSON.stringify(args) });
  }
  return calls;
}

function rescueInvoke(text: string, known: Map<string, Json | undefined>): RescuedCall[] {
  const calls: RescuedCall[] = [];
  for (const m of text.matchAll(/<invoke\s+name="([^"]+)"\s*>([\s\S]*?)<\/invoke>/g)) {
    const name = m[1]!;
    if (!known.has(name)) continue;
    const args =
      paramsFromXml(
        m[2]!,
        /<parameter\s+name="([^"]+)"\s*>([\s\S]*?)<\/parameter>/g,
        known.get(name),
      ) ?? {};
    calls.push({ name, arguments: JSON.stringify(args) });
  }
  return calls;
}

/** The whole answer is one JSON call (or an array of them), optionally fenced. */
function rescueBareJson(text: string, known: Map<string, Json | undefined>): RescuedCall[] {
  const parsed = parseJson(stripFence(text.trim()));
  const items = Array.isArray(parsed) ? parsed : [parsed];
  const calls: RescuedCall[] = [];
  for (const item of items) {
    const call = callFromJson(item, known);
    if (!call) return [];
    calls.push(call);
  }
  return calls;
}

/**
 * Tool calls written as text in `content`. Returns the calls and the prose
 * left before the first marker, or null when nothing usable was found (the
 * text is then left as it is).
 */
export function rescueToolCalls(
  content: string,
  known: Map<string, Json | undefined>,
): { calls: RescuedCall[]; text: string } | null {
  if (known.size === 0 || content.trim().length === 0) return null;
  const at = indexOfToolCallMarker(content);
  if (at < 0) {
    const calls = rescueBareJson(content, known);
    return calls.length > 0 ? { calls, text: '' } : null;
  }
  const tail = content.slice(at);
  let calls: RescuedCall[] = [];
  if (tail.startsWith('<tool_call>')) calls = rescueQwen(tail, known);
  else if (tail.startsWith('<function=')) calls = rescueFunctionEq(tail, known);
  else if (tail.startsWith('<function_calls>')) calls = rescueInvoke(tail, known);
  else if (tail.startsWith('<|tool_call')) calls = rescueKimi(tail, known);
  else calls = rescueDeepSeek(tail, known);
  if (calls.length === 0) return null;
  return { calls, text: content.slice(0, at).trimEnd() };
}

let rescuedSeq = 0;
export function rescuedCallId(): string {
  rescuedSeq = (rescuedSeq + 1) % 1_000_000;
  return `call_rescued_${Date.now().toString(36)}${rescuedSeq.toString(36)}`;
}

/* ── Tool-call arguments ── */

function schemaTypes(schema: unknown): string[] {
  if (!isRecord(schema)) return [];
  const t = schema.type;
  if (typeof t === 'string') return [t];
  if (Array.isArray(t)) return t.filter((x): x is string => typeof x === 'string');
  return [];
}

/**
 * Decode arguments encoded twice. Returns the repaired string, or the input
 * unchanged.
 */
export function repairToolArguments(args: string, schema: Json | undefined): string {
  let parsed = parseJson(args);
  let changed = false;
  // The whole object sent as a JSON string of JSON.
  if (typeof parsed === 'string') {
    const inner = parseJson(parsed);
    if (!isRecord(inner)) return args;
    parsed = inner;
    changed = true;
  }
  if (!isRecord(parsed)) return args;
  const props = isRecord(schema?.properties) ? schema.properties : {};
  for (const [key, value] of Object.entries(parsed)) {
    if (typeof value !== 'string') continue;
    const types = schemaTypes(props[key]);
    if (types.length === 0 || types.includes('string')) continue;
    const wantsObject = types.includes('object');
    const wantsArray = types.includes('array');
    if (!wantsObject && !wantsArray) continue;
    const inner = parseJson(value);
    if ((wantsObject && isRecord(inner)) || (wantsArray && Array.isArray(inner))) {
      parsed[key] = inner;
      changed = true;
    }
  }
  return changed ? JSON.stringify(parsed) : args;
}

/* ── JSON answers ── */

/**
 * The JSON inside an answer: as is, inside a code fence, or the longest
 * `{...}`/`[...]` slice that parses. Null when there is none.
 */
export function healJson(content: string): string | null {
  const trimmed = content.trim();
  if (trimmed.length === 0) return null;
  if (parseJson(trimmed) !== undefined && /^[[{]/.test(trimmed)) return trimmed;
  const fenced = stripFence(trimmed).trim();
  if (fenced !== trimmed && /^[[{]/.test(fenced) && parseJson(fenced) !== undefined) return fenced;
  for (const [open, close] of [
    ['{', '}'],
    ['[', ']'],
  ] as const) {
    const first = trimmed.indexOf(open);
    let last = trimmed.lastIndexOf(close);
    while (first >= 0 && last > first) {
      const slice = trimmed.slice(first, last + 1);
      if (parseJson(slice) !== undefined) return slice;
      last = trimmed.lastIndexOf(close, last - 1);
    }
  }
  return null;
}

/* ── Served model identity ── */

const DEFAULT_IDENTITY_PROVIDERS = ['openrouter', 'kilo', 'requesty'];

function identityProviders(env: NodeJS.ProcessEnv): Set<string> | 'all' | null {
  const raw = env.THINKER_SERVED_MODEL_CHECK?.trim();
  if (raw === undefined || raw === '') return new Set(DEFAULT_IDENTITY_PROVIDERS);
  if (envOff(raw)) return null;
  if (raw.toLowerCase() === 'all') return 'all';
  return new Set(
    raw
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
  );
}

/** Whether the served-model check runs for this provider. */
export function servedModelCheckApplies(
  provider: string,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  if (!isCompletionRepairEnabled(env)) return false;
  const set = identityProviders(env);
  if (set === null) return false;
  return set === 'all' || set.has(provider.toLowerCase());
}

function lastSegment(model: string): string {
  const seg = model.toLowerCase().split('/').pop() ?? '';
  return seg.replace(/:.*$/, '').trim();
}

const ROUTER_ALIAS_RE = /(^|[-_.])(auto|router|free)([-_.]|$)/;

function family(model: string): string {
  return /^[a-z]+/.exec(lastSegment(model))?.[0] ?? '';
}

/**
 * True when the served model is plainly another model: a different family
 * and neither name contains the other. Router aliases (`auto`, `free`,
 * `*-router`) on the request side may serve anything and never mismatch.
 */
export function servedModelMismatch(requested: string, served: string | undefined): boolean {
  if (!served) return false;
  const req = lastSegment(requested);
  const got = lastSegment(served);
  if (!req || !got || req === got) return false;
  if (ROUTER_ALIAS_RE.test(req)) return false;
  if (req.includes(got) || got.includes(req)) return false;
  const a = family(requested);
  const b = family(served);
  if (!a || !b) return false;
  return a !== b;
}

/* ── Gateway banners instead of an answer ── */

const BANNER_MAX_CHARS = 600;
const BANNER_PATTERNS: readonly RegExp[] = [
  /^[#*\s]*proxy error\b/i,
  /\binsufficient (credits?|balance|quota|funds)\b/i,
  /\bnot enough (credits?|balance|pollen|quota)\b/i,
  /\b(please )?(top ?up|recharge|add credits to) (your )?(account|balance|credits?|wallet)\b/i,
  /\byou have (run out of|exhausted) (your )?(credits?|quota|free (tier|usage))\b/i,
];

/** A short answer that is only a gateway's billing or proxy banner. */
export function inBandFailure(content: string): string | null {
  const text = content.trim();
  if (text.length === 0 || text.length > BANNER_MAX_CHARS) return null;
  return BANNER_PATTERNS.some((re) => re.test(text)) ? text.slice(0, 200) : null;
}

/* ── Whole body ── */

export type RepairFailure =
  | { kind: 'served_model_mismatch'; message: string }
  | { kind: 'in_band_failure'; message: string }
  | { kind: 'json_missing'; message: string };

export interface BodyRepairResult {
  changed: boolean;
  failure?: RepairFailure;
  /** Short labels of what was repaired, for the log. */
  notes: string[];
}

/**
 * Repair a parsed non-streaming Chat Completions body in place. `requested`
 * and `checkIdentity` drive the served-model check.
 */
export function repairChatCompletionBody(
  body: unknown,
  hints: RepairHints | undefined,
  opts: { requested: string; checkIdentity: boolean; env?: NodeJS.ProcessEnv },
): BodyRepairResult {
  const result: BodyRepairResult = { changed: false, notes: [] };
  if (!isRecord(body) || !Array.isArray(body.choices)) return result;
  if (opts.checkIdentity && typeof body.model === 'string') {
    if (servedModelMismatch(opts.requested, body.model)) {
      result.failure = {
        kind: 'served_model_mismatch',
        message: `Provider served "${body.model}" for requested model "${opts.requested}"`,
      };
      return result;
    }
  }
  const tools = hints?.tools ?? new Map<string, Json | undefined>();
  for (const choice of body.choices) {
    if (!isRecord(choice) || !isRecord(choice.message)) continue;
    const message = choice.message;
    let toolCalls = Array.isArray(message.tool_calls) ? message.tool_calls : [];

    if (typeof message.content === 'string') {
      const think = splitLeadingThink(message.content);
      if (think) {
        if (think.reasoning && typeof message.reasoning_content !== 'string') {
          message.reasoning_content = think.reasoning;
        }
        message.content = think.content;
        result.changed = true;
        result.notes.push('think');
      }
    }

    if (typeof message.content === 'string' && toolCalls.length === 0 && tools.size > 0) {
      const rescued = rescueToolCalls(message.content, tools);
      if (rescued) {
        toolCalls = rescued.calls.map((call) => ({
          id: rescuedCallId(),
          type: 'function',
          function: { name: call.name, arguments: call.arguments },
        }));
        message.tool_calls = toolCalls;
        message.content = rescued.text.length > 0 ? rescued.text : null;
        choice.finish_reason = 'tool_calls';
        result.changed = true;
        result.notes.push(`tool_calls_rescued=${toolCalls.length}`);
      }
    }

    for (const call of toolCalls) {
      if (!isRecord(call) || !isRecord(call.function)) continue;
      const fn = call.function;
      if (typeof fn.arguments !== 'string' || typeof fn.name !== 'string') continue;
      const repaired = repairToolArguments(fn.arguments, tools.get(fn.name));
      if (repaired !== fn.arguments) {
        fn.arguments = repaired;
        result.changed = true;
        result.notes.push('tool_args');
      }
    }

    if (toolCalls.length > 0 || typeof message.content !== 'string') continue;

    const banner = inBandFailure(message.content);
    if (banner) {
      result.failure = {
        kind: 'in_band_failure',
        message: `Provider banner instead of an answer: ${banner}`,
      };
      return result;
    }

    if (
      hints?.wantsJson &&
      choice.finish_reason !== 'length' &&
      message.content.trim().length > 0
    ) {
      const healed = healJson(message.content);
      if (healed === null) {
        if (isJsonFailoverEnabled(opts.env)) {
          result.failure = {
            kind: 'json_missing',
            message: 'JSON was requested and the answer has none',
          };
          return result;
        }
      } else if (healed !== message.content) {
        message.content = healed;
        result.changed = true;
        result.notes.push('json_healed');
      }
    }
  }
  return result;
}

/** Synthetic upstream error for a 200 that was not a real answer. */
export function repairFailureResponse(failure: RepairFailure): Response {
  return new Response(JSON.stringify({ error: { message: failure.message, type: failure.kind } }), {
    status: 502,
    statusText: 'Bad Gateway',
    headers: { 'content-type': 'application/json' },
  });
}
